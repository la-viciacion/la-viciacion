"""The change of season, from the last evening of a year to the 6th of January (MariaDB required, see api_support.py):
what a timer that crosses midnight earns, the rankings and the lost streaks around New Year, and the days in which the
players can still correct the sessions of the season that has just ended."""
import asyncio
import datetime
from datetime import timedelta
from unittest import mock

from sqlalchemy import text

from src.database import database
from src.utils import actions, messages, my_utils
from tests import clock
from tests.api_support import ApiTestCase

OLD = clock.YEAR
NEW = OLD + 1


def moment(year: int, month: int, day: int, hour: int = 12, minute: int = 0, second: int = 0) -> datetime.datetime:
    return datetime.datetime(year, month, day, hour, minute, second)


class NewYearTestCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.addCleanup(setattr, clock, "_offset", clock._offset)
        self.sent = []

        async def send_message(message, silent=False, **kwargs):
            if not silent:
                self.sent.append(message)

        patcher = mock.patch.object(my_utils, "send_message", new=send_message)
        patcher.start()
        self.addCleanup(patcher.stop)
        with self.engine.begin() as conn:
            conn.execute(text("UPDATE achievements SET valid_from_season = 2023, special = 0, secret = 0"))
        self.ana, self.bea = self.user("ana"), self.user("bea")
        for game_id in ("celeste", "hades"):
            self.game(game_id)

    def travel(self, when: datetime.datetime):
        clock._offset += when - clock.now()

    def start(self) -> int:
        body = {"user_id": self.ana, "game_id": "celeste", "platform": "pc"}
        return self.api("POST", "/timers/start", as_user="ana", json=body).json()["id"]

    def stop(self, timer_id: int):
        self.background["after_session_change"].reset_mock()
        self.assertEqual(self.api("POST", f"/timers/stop/{timer_id}?user_id={self.ana}", as_user="ana").status_code, 200)

    def follow_up(self):
        call = self.background["after_session_change"].call_args
        self.real_actions["after_session_change"](*call.args, **call.kwargs)

    def awarded(self) -> set:
        return {tuple(row) for row in self.rows(
            "SELECT a.`key`, ua.season FROM users_achievements ua JOIN achievements a ON a.id = ua.achievement_id "
            "WHERE ua.user_id = :u", u=self.ana)}


class StopAfterMidnightTests(NewYearTestCase):
    def test_it_earns_what_it_completes_in_the_season_it_started_in(self):
        for back in range(1, 7):  # six days in a row before the 31st
            self.session(self.ana, "celeste", moment(OLD, 12, 31) - timedelta(days=back), 60)
        self.travel(moment(OLD, 12, 31, 20))
        timer = self.start()
        self.travel(moment(NEW, 1, 1, 0, 30))
        self.stop(timer)
        self.follow_up()
        got = self.awarded()
        self.assertIn(("STREAK_7_DAYS", OLD), got)
        self.assertIn(("PLAYED_4_HOURS_SESSION", OLD), got)
        self.assertNotIn(("PLAYED_4_HOURS_SESSION", NEW), got)

    def test_a_timer_opened_by_mistake_is_judged_in_the_season_it_started_in(self):
        self.travel(moment(OLD, 12, 31, 23, 58))
        timer = self.start()
        self.travel(moment(NEW, 1, 1, 0, 1))
        self.stop(timer)
        self.follow_up()
        self.assertIn(("PLAYED_LESS_5_MIN_SESSION", OLD), self.awarded())

    def test_the_rankings_are_compared_within_the_season_of_the_snapshot(self):
        self.session(self.bea, "hades", moment(OLD, 5, 1), 60)
        self.session(self.ana, "celeste", moment(OLD, 5, 2), 30)
        self.travel(moment(OLD, 12, 31, 22))
        timer = self.start()
        self.travel(moment(OLD, 12, 31, 23, 59, 50))
        self.stop(timer)
        self.travel(moment(NEW, 1, 1, 0, 0, 5))
        self.follow_up()
        ranking = [m for m in self.sent if "Ana" in m and "Bea" in m]
        self.assertEqual(len(ranking), 1, self.sent)
        self.assertIn("02h", ranking[0])  # the hours of the year that ended, not the empty new one


class LostStreakTests(NewYearTestCase):
    def test_the_ones_that_end_around_new_year_are_announced_the_day_they_are_lost(self):
        for last in (moment(OLD, 12, 30), moment(OLD, 12, 31), moment(NEW, 1, 1)):
            with self.subTest(last=last.date()):
                with self.engine.begin() as conn:
                    conn.execute(text("DELETE FROM game_timers"))
                for back in range(20):
                    self.session(self.ana, "celeste", last - timedelta(days=back), 60)
                told = {}
                for days_later in range(1, 5):
                    self.sent.clear()
                    with database.SessionLocal() as db:
                        asyncio.run(actions.announce_lost_streaks(db, last.date() + timedelta(days=days_later)))
                    told[days_later] = [m for m in self.sent if "racha de 20 días" in m]
                self.assertEqual([len(told[n]) for n in range(1, 5)], [0, 1, 0, 0])


class GraceTests(NewYearTestCase):
    def setUp(self):
        super().setUp()
        self.old_session = self.session(self.ana, "celeste", moment(OLD, 12, 31, 20), 60)
        self.entry = self.library_entry(self.ana, "celeste", datetime.date(OLD, 12, 31))

    def across_midnight(self):
        return self.api("POST", "/timers/manual", as_user="ana", json={
            "game_id": "celeste", "platform": "pc",
            "start_time": f"{OLD}-12-31T23:00:00", "end_time": f"{NEW}-01-01T00:30:00"})

    def edit(self, **body):
        return self.api("PATCH", f"/timers/{self.old_session}", as_user="ana", json=body)

    def complete(self, **body):
        return self.api("PATCH", f"/users/ana/library/{self.entry}/completion", as_user="ana", json={"completed": True, **body})

    def test_the_sessions_can_be_corrected_until_the_5th(self):
        self.travel(moment(NEW, 1, 5, 23))
        self.assertEqual(self.edit(end_time=f"{OLD}-12-31T20:30:00").status_code, 200)
        self.assertEqual(self.across_midnight().status_code, 201)
        # it is a played day of both years: the achievements of both are worked out again
        self.assertEqual(self.background["after_session_change"].call_args.kwargs["recalculate"], [OLD, NEW])
        self.assertEqual(self.api("DELETE", f"/timers/{self.old_session}", as_user="ana").status_code, 200)

    def test_from_the_6th_they_are_frozen(self):
        self.travel(moment(NEW, 1, 6, 0, 1))
        self.assertEqual(self.edit(end_time=f"{OLD}-12-31T20:30:00").status_code, 400)
        self.assertEqual(self.across_midnight().status_code, 400)
        self.assertEqual(self.api("DELETE", f"/timers/{self.old_session}", as_user="ana").status_code, 400)
        self.assertEqual(self.complete().json()["detail"], messages.COMPLETE_ONLY_CURRENT_SEASON)

    def test_an_older_season_stays_frozen_in_those_days(self):
        older = self.session(self.ana, "hades", moment(OLD - 1, 12, 31), 60)
        self.travel(moment(NEW, 1, 2))
        self.assertEqual(self.api("DELETE", f"/timers/{older}", as_user="ana").status_code, 400)

    def test_the_start_of_a_timer_that_crossed_midnight_can_be_moved(self):
        self.travel(moment(OLD, 12, 31, 23, 30))
        timer = self.start()
        self.travel(moment(NEW, 1, 1, 0, 30))
        response = self.api("PATCH", f"/timers/{timer}/start", as_user="ana", json={"start_time": f"{OLD}-12-31T23:00:00"})
        self.assertEqual(response.status_code, 200, response.text)

    def test_its_games_can_no_longer_be_completed_nor_their_completion_changed(self):
        done = self.library_entry(self.ana, "hades", datetime.date(OLD, 12, 1), completed=1, completed_date=datetime.date(OLD, 12, 20))
        self.travel(moment(NEW, 1, 2))
        items = {i["id"]: i for i in self.api("GET", "/users/ana/library", as_user="ana").json()["items"]}
        for entry in (self.entry, done):
            self.assertEqual((items[entry]["can_complete"], items[entry]["complete_blocked"], items[entry]["can_abandon"]),
                             (False, "closed_season", False))
        response = self.complete(completed_date=f"{OLD}-12-31")
        self.assertEqual((response.status_code, response.json()["detail"]), (409, messages.COMPLETE_ONLY_CURRENT_SEASON))
        for body in ({"completed": False}, {"completed": True, "completed_date": f"{OLD}-12-31"}):
            response = self.api("PATCH", f"/users/ana/library/{done}/completion", as_user="ana", json=body)
            self.assertEqual((response.status_code, response.json()["detail"]), (409, messages.COMPLETION_SEASON_CLOSED))
