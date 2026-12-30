import datetime
import unittest

from src.utils import seasons


class OpenSeasonTests(unittest.TestCase):
    def test_the_running_season_is_always_open(self):
        for day in (datetime.date(2026, 1, 1), datetime.date(2026, 6, 17), datetime.date(2026, 12, 31)):
            self.assertTrue(seasons.is_open(2026, day))

    def test_the_one_before_stays_open_until_the_5th_of_january(self):
        self.assertTrue(seasons.is_open(2026, datetime.date(2027, 1, 1)))
        self.assertTrue(seasons.is_open(2026, datetime.date(2027, 1, 5)))
        self.assertFalse(seasons.is_open(2026, datetime.date(2027, 1, 6)))
        self.assertFalse(seasons.is_open(2026, datetime.date(2027, 2, 1)))

    def test_no_other_season_is_open(self):
        self.assertFalse(seasons.is_open(2025, datetime.date(2027, 1, 2)))
        self.assertFalse(seasons.is_open(2028, datetime.date(2027, 1, 2)))
