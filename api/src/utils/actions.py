import asyncio
import datetime
import json
import threading
import time

from sqlalchemy.orm import Session

from ..config import Config
from ..crud import challenges as challenges_crud
from ..crud import early_access, games, rankings, time_entries, users, wishlist
from ..crud.achievements import Achievements, Played
from ..database import models
from . import challenge_notices, challenges, my_utils as utils
from . import igdb_sync, push, rawg_sync
from ..utils import seasons, streaks, user_settings
from .logger import LogManager
from .redaction import redact_rawg_key

log_manager = LogManager()
logger = log_manager.get_logger()

config = Config()
achievements = Achievements()


##############################
##### ACHIEVEMENT CHECKS #####
##############################
# Nothing about rankings, totals or streaks is stored: they are computed from the
# sessions whenever they are needed (crud/rankings.py). What is stored is only what
# cannot be derived: the achievements a player has unlocked.


async def check_user(
    db: Session,
    user: models.User,
    silent: bool = False,
    checks: Achievements | None = None,
):
    """Check every achievement of one user against their sessions and library. `checks` is the set
    of checks to run (default: the running season's, storing and announcing what it finds)."""
    checks = checks or achievements
    played_days = time_entries.get_played_days(db, user.id, season=checks.season)
    await checks.user_played_total_days(db, user, played_days, silent=silent)
    await checks.user_played_hours_game(db, user, silent=silent)
    await checks.user_played_total_time(db, user, silent=silent)
    await checks.user_session_time(db, user, silent=silent)
    await checks.user_played_total_games(db, user, silent=silent)
    await checks.user_completed_total_games(db, user, silent=silent)
    await checks.user_streak(db, user, played_days, silent=silent)
    await checks.user_played_day_time(db, user, silent)
    await checks.user_played_hours_game_day(db, user, silent=silent)
    await checks.user_played_games_per_day(db, user, silent=silent)
    await checks.happy_new_year(db, user, silent)
    await checks.early_riser(db, user, silent)
    await checks.nocturnal(db, user, silent)
    await checks.completed_in_a_day(db, user, silent)
    await checks.prodigal_son(db, user, played_days, silent)
    await checks.work_week(db, user, silent)
    await checks.saved_by_the_bell(db, user, silent)
    await checks.release_day(db, user, silent)


async def check_user_lifetime(
    db: Session,
    user: models.User,
    silent: bool = False,
    collected: list | None = None,
    undecided: set | None = None,
):
    """The achievements with no season limit (their key ends in _LIFETIME): worked out over the history from the
    season each begins to count from. With `collected` (a list) it only notes what the user deserves, and in
    `undecided` the keys that could not be told (the weather service was down). It costs nothing while none of
    them is switched on and valid."""
    base = achievements if collected is None else Achievements(silent=True, collected=collected, undecided=undecided)
    for view in base.lifetime_views(db):
        days = time_entries.get_played_days(db, user.id, season=seasons.ALL, since=view.since)
        await view.user_played_total_days(db, user, days, silent=silent)
        await view.user_played_hours_game(db, user, silent=silent)
        await view.user_played_total_time(db, user, silent=silent)
        await view.user_played_total_games(db, user, silent=silent)
        await view.user_completed_total_games(db, user, silent=silent)
        await view.external_days(db, user, silent=silent)
        await view.weather(db, user, silent=silent)
        await view.archaeologist(db, user, silent=silent)
        await view.birth_year_game(db, user, silent=silent)
        await view.rescued_games(db, user, silent=silent)
        await view.challenges_met(db, user, silent=silent)


async def check_users(
    db: Session,
    silent: bool = False,
    only_active_users: bool = True,
    user_ids: list[int] | None = None,
    season_list: list[int] | None = None,
):
    """Check the achievements of every user (or of `user_ids`), in the running season or in the ones of `season_list`.

    Event-driven: it runs after a timer stops or a session or library entry changes (routers/timers.py,
    routers/manage/, the import). Teamwork is not checked here: only a timer that starts can make it
    true (after_timer_start).
    """
    start_time = time.time()
    users_db = users.get_users(db, only_active_users)
    if user_ids is not None:
        users_db = [u for u in users_db if u.id in user_ids]
    failures: list[str] = []
    try:
        for user in users_db:
            # one user's failure must not skip the checks of the rest
            try:
                for season in season_list or [None]:
                    await check_user(db, user, silent=silent, checks=Achievements(season=season))
                await check_user_lifetime(db, user, silent=silent)
            except Exception as e:
                db.rollback()
                logger.error(f"Error checking achievements of {user.username}: {e}", exc_info=True)
                failures.append(user.username)
        elapsed_time = time.time() - start_time
        if elapsed_time > 30:
            await utils.send_message_to_admins(
                db, "❗Ejecución lenta❗\nLa última comprobación ha durado más de 30 segundos"
            )
        logger.info("Elapsed time: " + str(elapsed_time))
        if failures:
            await utils.send_message_to_admins(
                db, "Error checking achievements of: " + ", ".join(failures)
            )
    except Exception as e:
        logger.error("Error checking achievements: " + str(e), exc_info=True)
        await utils.send_message_to_admins(db, "Error checking achievements: " + str(e))


# Serializes the checks that follow a session: two people stopping timers at once must
# not run the same checks concurrently (duplicate achievements/notifications).
_check_lock = threading.Lock()


def after_session_change(
    user_id: int | None = None,
    silent: bool = False,
    ranking_before: dict | None = None,
    stopped: tuple | None = None,
    recalculate: list[int] | None = None,
    since: datetime.date | None = None,
    new_game_id: str | None = None,
):
    """Background-task entrypoint for routers/timers.py and the admin panel.

    Deliberately a plain `def`: Starlette runs it in a worker thread. The checks are a
    long chain of blocking DB/OpenAI calls wrapped in async functions, so running them
    on the event loop would freeze every other request until they finished. It gets its
    own DB session (the request-scoped one is already closed by the time a
    BackgroundTask runs) and its own event loop.

    `ranking_before` is the snapshot taken before the change (see ranking_snapshot); when
    given and not silent, the ranking changes it caused are announced. `stopped` is (game_id, start,
    duration in seconds) of the timer that has just been stopped: what only a real timer can earn
    ("Lo he abierto sin querer") is judged from it, never from the sessions in the database. Its season is the one it
    started in: a timer that ran into the new year is checked in the season that ended, where its hours count, as well as in
    the running one.

    `recalculate` is the seasons of a session that was added, edited or deleted: instead of only adding what
    the user has earned, their achievements of those seasons are worked out again, so what the session
    earned and no longer holds is revoked (see crud/achievements_recalc.py). What it adds is announced unless
    `silent` (an admin's changes are silent); a revocation never is. `since` is the first day the session touches: only
    what is dated then or later is announced, the rest the recalculation finds is stored in silence (today by default).
    `new_game_id` is set when a session added by hand is the first time the player plays that game this season: the
    group hears about it first, as when a timer starts (`after_timer_start`), dated `since`.
    """
    from ..database.database import SessionLocal

    async def _run():
        db = SessionLocal()
        try:
            if new_game_id is not None:
                user = users.get_user_by_id(db, user_id)
                game = games.get_game_by_id(db, new_game_id)
                if user is not None and game is not None:
                    await users.announce_new_game(db, user, game, since or datetime.date.today(), silent=False)
            if recalculate:
                from ..crud import achievements_recalc  # imports this module too

                await achievements_recalc.recalculate_user(db, user_id, recalculate, notify=not silent, since=since)
            else:
                played_in = None if stopped is None else sorted({seasons.of(stopped[1]), seasons.current()})
                await check_users(db, silent=silent, user_ids=None if user_id is None else [user_id], season_list=played_in)
            if stopped is not None:
                user = users.get_user_by_id(db, user_id)
                if user is not None:
                    await Achievements(season=seasons.of(stopped[1])).opened_by_mistake(db, user, *stopped, silent=silent)
            if ranking_before is not None:
                await announce_ranking_changes(db, ranking_before, silent)
            if not silent:
                await announce_challenge_totals(db)
        finally:
            db.close()

    with _check_lock:
        try:
            asyncio.run(_run())
        except Exception as e:
            logger.error("Error checking after a session change: " + str(e), exc_info=True)


def after_timer_start(user_id: int, start_time: datetime.datetime, new_game_id: str | None = None):
    """Background-task entrypoint for a timer that has just started.

    Only what a running timer can unlock is checked here (the rest needs a finished
    session and is checked when it stops): the time of day and the date it started at
    (early riser, nocturnal, new year, the game's release day, and the achievements about the world outside the app) and teamwork and "all together", which count the
    timers running right now. `new_game_id` is set when it is the
    first time the user plays that game this season: the group hears about it here, so the
    request that started the timer does not wait for the notification.
    """
    from ..database.database import SessionLocal

    async def _run():
        db = SessionLocal()
        try:
            user = users.get_user_by_id(db, user_id)
            if user is not None:
                timer = time_entries.get_active_game_timer_by_user(db, user_id)
                game_id = timer.game_id if timer is not None else None
                await send_timer_notice(db, timer)
                if new_game_id is not None:
                    game = games.get_game_by_id(db, new_game_id)
                    if game is not None:
                        await users.announce_new_game(db, user, game, start_time.date(), silent=False)
                await achievements.timer_started(db, user, start_time, game_id)
                await achievements.user_played_total_games(db, user)
                started = [Played(game_id, start_time)] if game_id is not None else []
                for view in achievements.lifetime_views(db):
                    await view.user_played_total_games(db, user)
                    # the world outside the app: the day, the sky, the weather and the age of the game at this very start
                    await view.external_days(db, user, played=started)
                    await view.weather(db, user, played=started)
                    await view.archaeologist(db, user, played=started)
                    await view.birth_year_game(db, user, played=started)
                if game_id is not None:
                    await achievements.all_together(db, game_id, silent=False)
            await achievements.teamwork(db, silent=False)
        finally:
            db.close()

    with _check_lock:
        try:
            asyncio.run(_run())
        except Exception as e:
            logger.error("Error checking after a timer start: " + str(e), exc_info=True)


def after_timer_stop(user_id: int, game_id: str, duration_seconds: int | None):
    """Background-task entrypoint for a timer that has just stopped: unpins its notification on the
    user's devices. Apart from after_session_change (which is slow and serialized) so it arrives at once."""
    from ..database.database import SessionLocal

    async def _run():
        with SessionLocal() as db:
            game = games.get_game_by_id(db, game_id)
            await push.notify_timer_stopped(user_id, game.name if game else "", duration_seconds)

    try:
        asyncio.run(_run())
    except Exception as e:
        logger.error("Error unpinning the timer notification: " + str(e), exc_info=True)


def after_easter_egg(user_id: int, egg: str, ach):
    """Background-task entrypoint for an easter egg the front reported: unlocks its achievement and announces it. The
    outcome is logged, so it can be told who found which egg and whether it gave them the achievement."""
    from ..database.database import SessionLocal

    async def _run():
        db = SessionLocal()
        try:
            user = users.get_user_by_id(db, user_id)
            if user is not None:
                unlocked = await achievements.easter_egg(db, user, ach)
                logger.info(f"Easter egg '{egg}' by {user.username}: " + ("achievement unlocked" if unlocked else "no achievement, they already have it"))
        finally:
            db.close()

    with _check_lock:
        try:
            asyncio.run(_run())
        except Exception as e:
            logger.error("Error unlocking an easter egg achievement: " + str(e), exc_info=True)


def after_completion(entry_id: int, silent: bool = False):
    """Background-task entrypoint for a completed library entry: average time, achievements and the
    group announcement. Best effort: the completion itself is already saved."""
    from ..database.database import SessionLocal

    async def _run():
        db = SessionLocal()
        try:
            entry = db.get(models.UserGame, entry_id)
            if entry is not None:
                await users.after_completion(db, entry, silent)
        finally:
            db.close()

    with _check_lock:
        try:
            asyncio.run(_run())
        except Exception as e:
            logger.error("Error in post-completion tasks: " + str(e), exc_info=True)


async def announce_lost_streaks(db: Session, today: datetime.date | None = None, silent: bool = False):
    """Daily: announce the streaks of more than 10 days that were lost. It is the one thing nothing
    else can trigger: a streak is lost on a day nobody plays.

    It is counted over the whole history, like the one of "Total": with the days of the running season alone, the
    streaks that end around New Year would never be announced."""
    today = today or datetime.date.today()
    for user in users.get_users(db):
        lost = streaks.lost_streak(time_entries.get_played_days(db, user.id, season=seasons.ALL), today)
        if lost is not None:
            msg = utils.escape_markdown(user.name) + " acaba de perder la racha de " + str(lost) + " días."
            logger.info(msg)
            await utils.send_message(msg, silent)


####################
##### RANKINGS #####
####################
# Announcements compare the ranking before and after a change: nothing is remembered
# between runs, so there is no stored position that could go out of date.


def push_has_devices(user_id: int) -> bool:
    """Does the user have a device subscribed to push notifications?"""
    from ..database.database import SessionLocal

    if not push.is_ready():
        return False
    with SessionLocal() as db:
        return db.query(models.PushSubscription.id).filter_by(user_id=user_id).first() is not None


def ranking_snapshot(db: Session) -> dict:
    """Order of the players (by hours, only those who have played) and of the games (by hours) right now, and the season
    they are of."""
    season = seasons.current()
    return {
        "season": season,
        "players": [row["user_id"] for row in rankings.user_hours_players(db, is_active=True, season=season) if row["played_time"]],
        "games": [row["game_id"] for row in time_entries.games_played_time(db, season, is_active=True)],
    }


def position_change(previous: int, current: int) -> tuple[int, str]:
    """(places climbed, arrow text) of an item that was at `previous` and is now at `current`."""
    climbed = previous - current
    if climbed > 0:
        return climbed, f"↑{climbed}"
    if climbed < 0:
        return climbed, f"↓{-climbed}"
    return 0, "="


def decorate_name(name: str, climbed: int) -> str:
    """Bold and emoji for a name according to how far it moved."""
    name = utils.escape_markdown(name)
    if climbed != 0:
        name = "*" + name + "*"
    if climbed > 1:
        return "🔥 " + name
    if climbed == 1:
        return "⬆️ " + name
    if climbed < -1:
        return "🔻 " + name
    if climbed == -1:
        return "⬇️ " + name
    return name


def _previous_positions(before_ids: list) -> dict:
    return {item: position for position, item in enumerate(before_ids, start=1)}


def ranking_line(position: int, previous: int | None, name: str, seconds: int) -> str:
    """A line of a ranking: who, how long and how they moved. Without a `previous` position they have just entered it:
    it is said so, because "=" would claim that they were already there while everybody below them falls."""
    if previous is None:
        name, arrow = f"🆕 *{utils.escape_markdown(name)}*", "nuevo"
    else:
        climbed, arrow = position_change(previous, position)
        name = decorate_name(name, climbed)
    return f"{position}. {name}: {utils.format_duration(seconds)} ({arrow})\n"


def players_ranking_message(before_ids: list, players: list[dict]) -> str | None:
    """Message for the players ranking, or None if nobody entered it or moved. Who has not played yet is not in it: an
    order among players with no hours means nothing."""
    players = [p for p in players if p["played_time"]]
    previous = _previous_positions(before_ids)
    if all(previous.get(p["user_id"]) == position for position, p in enumerate(players, start=1)):
        return None
    msg = "📣 Actualización del ránking de horas 📣\n"
    for position, player in enumerate(players, start=1):
        msg += ranking_line(position, previous.get(player["user_id"]), str(player["name"]), player["played_time"])
    return msg


def games_ranking_message(before_ids: list, games_now: list[dict]) -> str | None:
    """Message for the top 10 of games, or None if the top 10 did not change."""
    top = games_now[:10]
    if [g["game_id"] for g in top] == before_ids[:10]:
        return None
    previous = _previous_positions(before_ids)
    msg = "📣 Actualización del ránking de juegos 📣\n"
    for position, game in enumerate(top, start=1):
        msg += ranking_line(position, previous.get(game["game_id"]), str(game["name"]), game["played_time"])
    # a game that was in the top 10 and is now 11th has fallen out of it
    if len(games_now) > 10 and previous.get(games_now[10]["game_id"], 11) < 11:
        dropped = games_now[10]
        msg += "----------\n"
        msg += f"11. {dropped['name']}: {utils.format_duration(dropped['played_time'])} (💀)\n"
    return msg


async def announce_ranking_changes(db: Session, before: dict, silent: bool):
    """Announce how the players and games rankings moved since `before` (a ranking_snapshot), in the season it was taken in:
    if the year changed in between, comparing it with the new season would announce empty rankings."""
    if silent:
        return
    season = before["season"]
    try:
        message = games_ranking_message(before["games"], time_entries.games_played_time(db, season, is_active=True))
        if message:
            logger.info(message)
            await utils.send_message(message, silent, ai_use="ranking_games")
        message = players_ranking_message(before["players"], rankings.user_hours_players(db, is_active=True, season=season))
        if message:
            logger.info(message)
            await utils.send_message(message, silent, ai_use="ranking_players")
    except Exception as e:
        logger.error("Error announcing ranking changes: " + str(e), exc_info=True)


##################
##### OTHERS #####
##################


async def check_forgotten_timer(db: Session, user: models.User, crossed_between: tuple[datetime.datetime, datetime.datetime] | None = None):
    """Remind a user about a timer running for too long (the scheduler calls this hourly, and each
    timer is reminded about once: in the run whose stretch of time holds the moment it crossed the line).
    `crossed_between` is that stretch, [first, last): the scheduler gives it from the slots it covers, so a run that
    is late or a restart neither repeats a reminder nor skips one; without it, the last hour up to now.

    "Too long" is the user's own setting, or the default when they never set it. The notice goes
    only through the channels they left on (both off: no notice).
    """
    telegram_on, push_on = user_settings.forgotten_timer_channels(db, user.id)
    if not ((telegram_on and user.telegram_id is not None) or (push_on and push_has_devices(user.id))):
        return
    hours = user_settings.forgotten_timer_hours(db, user.id)
    if crossed_between is None:
        now = datetime.datetime.now()
        crossed_between = (now - datetime.timedelta(hours=1), now)
    forgotten_timer = time_entries.get_forgotten_game_timers(
        db, user_id=user.id, hours=hours, crossed_between=crossed_between
    )
    if forgotten_timer:
        logger.info(f"{user.name} has an active timer for more than {hours} hours")
        msg = (
            "Hola, "
            + user.name
            + f". Tienes un timer activo desde hace más de {hours} {'hora' if hours == 1 else 'horas'}."
            + " Si es correcto, sigue disfrutando. Si te has olvidado de pararlo,"
            + " párala y edita la sesión con el tiempo correcto."
        )
        await utils.send_message_to_user(
            user.telegram_id, msg, user_id=user.id, telegram_on=telegram_on, push_on=push_on, in_inbox=False
        )


def _game_text(name: str, slug: str | None) -> str:
    """A game in a notice: a link to its page (`Game.page_url`), or in bold when it has none."""
    return utils.game_link(name, slug) if slug else "*" + utils.escape_markdown(name) + "*"


def wishlist_release_message(releases: list[tuple[str, list[str], str | None]]) -> str:
    """The notice for a player whose wished games come out today: (game, other players who want it) for each.
    One block per game; the first line of the first one is what a push shows as its title."""
    blocks = []
    for game_name, others, slug in releases:
        block = f"¡Hoy sale {_game_text(game_name, slug)}! Estaba en tu lista de deseados."
        if others:
            verb = "lo espera" if len(others) == 1 else "lo esperan"
            block += f"\nTambién {verb} {utils.escape_markdown(utils.join_names(others))}."
        blocks.append(block)
    return "\n\n".join(blocks)


async def check_wishlist(db: Session, today: datetime.date) -> str:
    """Daily: refresh the release date of the games somebody is waiting for (they slip), then tell each player
    which of the games they wished come out today, through the channels each one left on (both off: no notice).
    Nothing is remembered: a game comes out on one day only."""
    try:
        wished = wishlist.to_refresh(db, today)
        # the games in early access go in too: the launch day that ends it slips like any other (IGDB only: RAWG dates an early access by its start)
        extra = [g for g in early_access.to_refresh(db, today) if g.id not in {w.id for w in wished}]
        changed, unanswered = await asyncio.to_thread(igdb_sync.refresh_release_dates, db, wished + extra)
        # IGDB first; RAWG for the wished games IGDB does not know or could not be asked about (and that have a RAWG id)
        changed += await asyncio.to_thread(rawg_sync.refresh_release_dates, db, [g for g in unanswered if g.rawg_id and g not in extra])
    except Exception as e:  # the dates it has are the ones the notices go by: RAWG failing must not cost the day's notices
        db.rollback()
        logger.error(f"Release dates not refreshed: {redact_rawg_key(e)}", exc_info=True)
        changed = []
    per_user: dict[int, tuple[models.User, list]] = {}
    for user, game, others in wishlist.releases_on(db, today):
        per_user.setdefault(user.id, (user, []))[1].append((game.name, [w["name"] for w in others], game.page_url))
    told = 0
    for user, releases in per_user.values():
        telegram_on, push_on = user_settings.wishlist_release_channels(db, user.id)
        if not ((telegram_on and user.telegram_id is not None) or (push_on and push_has_devices(user.id))):
            continue
        await utils.send_message_to_user(
            user.telegram_id, wishlist_release_message(releases), user_id=user.id, telegram_on=telegram_on, push_on=push_on
        )
        told += 1
    # after the notices, which go by the wishes: a played game that has launched is no longer a wish
    dropped = wishlist.drop_played(db, today, launched_before_today=True)
    db.commit()
    return f"{len(changed)} dates changed, {told} users told, {dropped} played wishes dropped"


def _wishlist_header(when: str, count: int) -> str:
    """The first line of a group notice about the wished games (a push shows it as its title): when, and how many."""
    return f"📅 *{when} {'sale 1 juego' if count == 1 else f'salen {count} juegos'}*"


def _wishlist_names(waiting: list[str]) -> str:
    return utils.escape_markdown(utils.join_names(waiting))


def _wishlist_day_message(when: str, releases: list[tuple[str, list[str], str | None]]) -> str:
    """A header and one line per game: the game and, in brackets, who waits for it."""
    lines = [f"{_game_text(game_name, slug)} ({_wishlist_names(waiting)})" for game_name, waiting, slug in releases]
    return _wishlist_header(when, len(lines)) + "\n\n" + "\n".join(lines)


def wishlist_eve_message(releases: list[tuple[str, list[str], str | None]]) -> str:
    """The notice for the group the day before: (game, players who wait for it) for each game coming out tomorrow."""
    return _wishlist_day_message("Mañana", releases)


def wishlist_day_message(releases: list[tuple[str, list[str], str | None]]) -> str:
    """The notice for the group the day a game comes out: (game, players who wait for it) for each one coming out today."""
    return _wishlist_day_message("Hoy", releases)


async def announce_wishlist_eve(db: Session, tomorrow: datetime.date) -> str:
    """The day before a game comes out, tell the group which wished games do (one message for all of them).
    The AI may rewrite it (`wishlist_release`). Nothing is remembered: a game comes out on one day only."""
    releases = [(game.name, waiting, game.page_url) for game, waiting in wishlist.wished_releases_between(db, tomorrow, tomorrow)]
    if releases:
        await utils.send_message(wishlist_eve_message(releases), False, ai_use="wishlist_release")
    return f"{len(releases)} games"


async def announce_wishlist_day(db: Session, today: datetime.date) -> str:
    """The day a game comes out, tell the group which wished games do (one message for all of them).
    The AI may rewrite it (`wishlist_day`). Nothing is remembered: a game comes out on one day only."""
    releases = [(game.name, waiting, game.page_url) for game, waiting in wishlist.wished_releases_between(db, today, today)]
    if releases:
        await utils.send_message(wishlist_day_message(releases), False, ai_use="wishlist_day")
    return f"{len(releases)} games"


WEEKDAY_NAMES = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")


def wishlist_week_message(releases: list[tuple[str, datetime.date, list[str], str | None]]) -> str:
    """The notice for the group once a week: (game, day it comes out, players who wait for it, slug) for each game
    coming out in the days that follow. A header with how many (it is also what a push shows as its title) and one
    line per game, by date: the weekday and day, the game and, in brackets, who waits for it."""
    lines = [
        f"{WEEKDAY_NAMES[day.weekday()].capitalize()} {day.day}: {_game_text(game_name, slug)} ({_wishlist_names(waiting)})"
        for game_name, day, waiting, slug in releases
    ]
    return _wishlist_header("Esta semana", len(lines)) + "\n\n" + "\n".join(lines)


async def announce_ai_unpriced(db: Session, now: datetime.datetime | None = None) -> str:
    """Tells the admins, in private, that the group's key made calls of a model whose price the list does not have: they count as nothing, so
    neither the caps nor the wallet can limit them."""
    from . import ai_budget

    found = ai_budget.unpriced(db, now)
    models_used = ", ".join(utils.escape_markdown(m) for m in found["models"])
    await utils.send_message_to_admins(
        db,
        f"⚠️ *IA*: {found['calls']} llamadas de este mes de la clave del grupo ({models_used}) no tienen precio "
        "conocido: no cuentan en los topes ni en el monedero y no se pueden limitar. Se arregla con la siguiente actualización de la lista de precios "
        "o cambiando de modelo.",
    )
    return f"warned about {found['calls']} unpriced calls"


async def announce_wishlist_week(db: Session, today: datetime.date) -> str:
    """Once a week, tell the group which wished games come out in the next 7 days, from tomorrow (one message for all
    of them). The AI may rewrite it (`wishlist_week`). Nothing is remembered: a game comes out on one day only."""
    first = today + datetime.timedelta(days=1)
    found = wishlist.wished_releases_between(db, first, first + datetime.timedelta(days=6))
    releases = [(game.name, game.release_date, waiting, game.page_url) for game, waiting in found]
    if releases:
        await utils.send_message(wishlist_week_message(releases), False, ai_use="wishlist_week")
    return f"{len(releases)} games"


async def announce_challenge_launch(db: Session, challenge_id: int, notice_title: str | None = None) -> str:
    """Tell the group a challenge has been launched (the admin chose to). `notice_title` is what the notice calls it, only
    there: it names the game or the theme after it ("Juego del fin de semana: Grand Theft Auto VI")."""
    challenge = db.get(models.Challenge, challenge_id)
    if challenge is None:
        return "gone"
    game = db.get(models.Game, challenge.game_id) if challenge.game_id else None
    params = json.loads(challenge.params)
    subject = game.name if game else (challenges.themed_label(params) if challenge.kind == "themed" else None)
    message = challenge_notices.launch_message(
        challenge_notices.launch_headline(challenge.title, notice_title, subject), challenges.TEMPLATES[challenge.kind].what(challenge), challenges.period_text(challenge),
        utils.app_game_link(game.name, game.id) if game else None,
        bool(params.get("versus")), challenge.participation == challenges.OPT_IN,
        f"{utils.config.PUBLIC_URL}/#/challenges" if utils.config.PUBLIC_URL else None,
    )
    await utils.send_message(message, False)
    return "sent"


def _in_background(label: str, work):
    """Run `work(db)` (a coroutine function) for a follow-up of a request: its own session, and an error is only logged."""
    from ..database.database import SessionLocal

    async def _run():
        with SessionLocal() as db:
            return await work(db)

    try:
        asyncio.run(_run())
    except Exception as e:
        logger.error(f"Error in the notice of {label}: {e}", exc_info=True)


def after_duel_launch(challenge_id: int):
    """Background-task entrypoint: the challenged player hears about the duel."""
    _in_background("a duel", lambda db: challenge_notices.duel_launched(db, challenge_id))


def after_duel_decline(challenge_id: int):
    """Background-task entrypoint: the challenger hears the duel was turned down."""
    _in_background("a declined duel", lambda db: challenge_notices.duel_declined(db, challenge_id))


def after_proposal_made(proposal_id: int):
    """Background-task entrypoint: the admins find the proposal in their inbox."""
    _in_background("a proposal", lambda db: challenge_notices.proposal_made(db, proposal_id))


def after_proposal_decided(proposal_id: int):
    """Background-task entrypoint: the proposer hears how it was answered."""
    _in_background("a decided proposal", lambda db: challenge_notices.proposal_decided(db, proposal_id))


async def announce_challenge_totals(db: Session, today: datetime.date | None = None) -> int:
    """Tell the group which running challenges have just reached their total. Said once per challenge: the moment is
    recorded (`total_notified_at`) before the next check can say it again."""
    sent = 0
    for challenge, progress in challenges_crud.reached_totals(db, today or datetime.date.today()):
        challenge.total_notified_at = datetime.datetime.now()
        db.commit()
        template = challenges.TEMPLATES[challenge.kind]
        title = utils.escape_markdown(challenge.title)
        await utils.send_message(f"🏆 *¡Reto cumplido!*\n*{title}*\n{template.reached(challenge, progress)}", False)
        sent += 1
    return sent


def after_challenge_launch(challenge_id: int, notice_title: str | None = None):
    """Background-task entrypoint for a challenge that has just been launched."""
    from ..database.database import SessionLocal

    async def _run():
        with SessionLocal() as db:
            await announce_challenge_launch(db, challenge_id, notice_title)

    try:
        asyncio.run(_run())
    except Exception as e:
        logger.error("Error announcing a challenge: " + str(e), exc_info=True)


async def send_timer_notice(db: Session, timer: models.GameTimer | None):
    """Show or refresh the pinned push notification of one running timer."""
    if timer is None:
        return
    game = games.get_game_by_id(db, timer.game_id)
    await push.notify_timer(timer.user_id, game.name if game else "", timer.start_time)


def timer_notice_due(slot: datetime.datetime, start_time: datetime.datetime, every_minutes: int) -> bool:
    """Is the notification of a timer started at `start_time` due for the minute `slot`?

    It is, once per `every_minutes` of play (never at minute 0: it was shown when the timer started).
    Whole minutes between the minute of the start and the minute of the slot, so it does not depend
    on the second the scheduler happens to run at and nothing has to be remembered between runs.
    """
    played = int((slot - start_time.replace(second=0, microsecond=0)).total_seconds() // 60)
    return played >= every_minutes and played % every_minutes == 0


async def refresh_timer_notices(db: Session, slot: datetime.datetime) -> str:
    """Refresh the pinned notification of the running timers that are due at `slot`, each one
    at its user's own interval (user_settings.timer_notice_minutes). Called every minute by the scheduler."""
    if not push.is_ready():
        return ""
    due = [
        timer
        for timer in time_entries.get_running_game_timers(db)
        if timer_notice_due(slot, timer.start_time, user_settings.timer_notice_minutes(db, timer.user_id))
    ]
    for timer in due:
        await send_timer_notice(db, timer)
    return f"{len(due)} timers"


def signed_difference(difference: int, render=str) -> str:
    """"+3", "-2" or "=" for the change of a figure since the week before."""
    if difference == 0:
        return "="
    return ("+" if difference > 0 else "-") + render(abs(difference))


async def weekly_resume(
    db: Session, user: models.User, weeks_ago: int = 0, silent: bool = False
):
    """Send the user their summary of a week: the current one, or `weeks_ago` weeks before (the scheduler sends the last one)."""
    try:
        logger.info("Check weekly resume for " + user.name + "...")
        resume = {}
        # Last week
        user_weekly_resume = time_entries.get_weekly_resume(
            db, user, weeks_ago=weeks_ago
        )
        weekly_hours = user_weekly_resume[0][0]
        weekly_sessions = str(user_weekly_resume[0][1])
        weekly_games = str(user_weekly_resume[0][2])
        weekly_achievements = achievements.get_weekly_achievements(
            db, user, weeks_ago=weeks_ago
        )
        weekly_achievements = str(weekly_achievements[0][0])
        # Before last week
        user_last_weekly_resume = time_entries.get_weekly_resume(
            db, user, weeks_ago=weeks_ago + 1
        )
        last_weekly_hours = user_last_weekly_resume[0][0]
        last_weekly_sessions = str(user_last_weekly_resume[0][1])
        last_weekly_games = str(user_last_weekly_resume[0][2])
        last_weekly_achievements = achievements.get_weekly_achievements(
            db, user, weeks_ago=weeks_ago + 1
        )
        last_weekly_achievements = str(last_weekly_achievements[0][0])
        logger.info("Weekly resume hours:")
        logger.info("This week: " + str(weekly_hours))
        logger.info("Last week: " + str(last_weekly_hours))
        if weekly_hours is None:
            weekly_hours = 0
        if last_weekly_hours is None:
            last_weekly_hours = 0
        hours_diff = int(weekly_hours) - int(last_weekly_hours)
        logger.info("Weekly resume sessions:")
        logger.info("This week: " + str(weekly_sessions))
        logger.info("Last week: " + str(last_weekly_sessions))
        sessions_diff = int(weekly_sessions) - int(last_weekly_sessions)
        sessions_diff = signed_difference(sessions_diff)
        logger.info("Weekly resume games:")
        logger.info("This week: " + str(weekly_games))
        logger.info("Last week: " + str(last_weekly_games))
        games_diff = int(weekly_games) - int(last_weekly_games)
        games_diff = signed_difference(games_diff)
        logger.info("Weekly resume achievements:")
        logger.info("This week: " + str(weekly_achievements))
        logger.info("Last week: " + str(last_weekly_achievements))
        achievements_diff = int(weekly_achievements) - int(last_weekly_achievements)
        achievements_diff = signed_difference(achievements_diff)
        msg = (
            "🤖 *Aquí está tu resumen semanal* 🤖\n"
            + "Horas: "
            + utils.format_duration(weekly_hours)
            + " ("
            + signed_difference(hours_diff, utils.format_duration)
            + ")\n"
            + "Sesiones: "
            + weekly_sessions
            + " ("
            + str(sessions_diff)
            + ") \n"
            + "Juegos: "
            + weekly_games
            + " ("
            + str(games_diff)
            + ") \n"
            + "Logros: "
            + weekly_achievements
            + " ("
            + str(achievements_diff)
            + ") \n"
        )

        # logger.debug(msg)
        if not silent:
            await utils.send_message_to_user(user.telegram_id, msg, user_id=user.id)
        resume["hours"] = weekly_hours
        resume["sessions"] = weekly_sessions
        resume["games"] = weekly_games
        resume["achievements"] = weekly_achievements
        return resume
    except Exception as e:
        logger.error("Error sending weekly resume to user " + user.name + ": " + str(e), exc_info=True)
