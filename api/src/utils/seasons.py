"""The one place that knows what a season is.

A season is a calendar year. It is never stored on its own: the database
derives it from the date of each row (users_games.season from started_date,
game_timers.season from start_time, users_achievements.season from date) so it
cannot drift from that date. The running season is the year of today's date on
the server (see the TZ variable of the deployment).
"""
import datetime

# Passed where a season is expected, asks for every season at once (the profile's "Total").
# There is no year 0, so it can never be a real season.
ALL = 0

# The first days of January in which the players can still correct the sessions of the season that has just ended: a timer
# forgotten on New Year's Eve, a session across midnight. Only the sessions: its games cannot be completed any more. The same days as
# the recap of the season (crud.recap.WINDOW_DAYS); the front mirrors it (lib/seasons.js).
GRACE_DAYS = 5


def current() -> int:
    """The running season."""
    return datetime.date.today().year


def or_current(season: int | None) -> int:
    """`season` if given, else the running one (for optional query params)."""
    return current() if season is None else season


def is_open(season: int, today: datetime.date | None = None) -> bool:
    """May the players still change the sessions of this season? The running one always, and the one before it until 5 January (GRACE_DAYS)."""
    today = today or datetime.date.today()
    return season == today.year or (season == today.year - 1 and today.month == 1 and today.day <= GRACE_DAYS)


def of(day: datetime.date | datetime.datetime) -> int:
    """Season a date belongs to."""
    return day.year
