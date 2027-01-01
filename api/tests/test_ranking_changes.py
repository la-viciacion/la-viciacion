import unittest

from src.utils import actions


def player(user_id, name, seconds):
    return {"user_id": user_id, "name": name, "played_time": seconds}


def game(game_id, name, seconds):
    return {"game_id": game_id, "name": name, "played_time": seconds}


class PositionTests(unittest.TestCase):
    def test_climbing_falling_and_staying(self):
        self.assertEqual(actions.position_change(3, 1), (2, "↑2"))
        self.assertEqual(actions.position_change(1, 2), (-1, "↓1"))
        self.assertEqual(actions.position_change(2, 2), (0, "="))

    def test_decorations(self):
        self.assertEqual(actions.decorate_name("Ana", 0), "Ana")
        self.assertEqual(actions.decorate_name("Ana", 1), "⬆️ *Ana*")
        self.assertEqual(actions.decorate_name("Ana", 3), "🔥 *Ana*")
        self.assertEqual(actions.decorate_name("Ana", -1), "⬇️ *Ana*")
        self.assertEqual(actions.decorate_name("Ana", -2), "🔻 *Ana*")

    def test_a_line_says_how_it_moved_or_that_it_is_new(self):
        self.assertEqual(actions.ranking_line(1, 3, "Ana", 3600), "1. 🔥 *Ana*: 01h00m (↑2)\n")
        self.assertEqual(actions.ranking_line(1, 1, "Ana", 3600), "1. Ana: 01h00m (=)\n")
        self.assertEqual(actions.ranking_line(1, None, "Ana", 3600), "1. 🆕 *Ana*: 01h00m (nuevo)\n")

    def test_the_name_of_a_new_one_is_escaped(self):
        self.assertIn("🆕 *a\\_b*", actions.ranking_line(1, None, "a_b", 3600))


class PlayersMessageTests(unittest.TestCase):
    def test_no_message_when_the_order_is_the_same(self):
        self.assertIsNone(actions.players_ranking_message([1, 2], [player(1, "Ana", 100), player(2, "Bob", 50)]))

    def test_overtaking_is_announced_with_arrows(self):
        message = actions.players_ranking_message([1, 2], [player(2, "Bob", 4000), player(1, "Ana", 3600)])
        self.assertIn("1. ⬆️ *Bob*", message)
        self.assertIn("(↑1)", message)
        self.assertIn("2. ⬇️ *Ana*", message)
        self.assertIn("(↓1)", message)

    def test_a_player_without_hours_is_neither_a_change_nor_listed(self):
        eva = player(3, "Eva", 0)
        self.assertIsNone(actions.players_ranking_message([1, 2], [player(1, "Ana", 100), player(2, "Bob", 50), eva]))
        message = actions.players_ranking_message([1, 2], [player(2, "Bob", 4000), player(1, "Ana", 3600), eva])
        self.assertNotIn("Eva", message)

    def test_the_first_hours_of_a_player_are_new_and_push_down_who_is_below(self):
        players = [player(1, "Ana", 9000), player(3, "Eva", 7200), player(2, "Bob", 3600), player(4, "Leo", 0)]
        message = actions.players_ranking_message([1, 2], players)
        self.assertEqual(
            message.splitlines()[1:],
            ["1. Ana: 02h30m (=)", "2. 🆕 *Eva*: 02h00m (nuevo)", "3. ⬇️ *Bob*: 01h00m (↓1)"],
        )

    def test_the_first_hours_are_announced_even_in_the_last_place(self):
        message = actions.players_ranking_message([1], [player(1, "Ana", 7200), player(2, "Bob", 3600)])
        self.assertIn("2. 🆕 *Bob*: 01h00m (nuevo)", message)

    def test_who_loses_all_their_hours_leaves_and_the_ones_below_climb(self):
        message = actions.players_ranking_message([1, 2], [player(2, "Bob", 3600), player(1, "Ana", 0)])
        self.assertEqual(message.splitlines()[1:], ["1. ⬆️ *Bob*: 01h00m (↑1)"])

    def test_no_message_when_the_last_one_leaves_or_nobody_is_left(self):
        self.assertIsNone(actions.players_ranking_message([1, 2], [player(1, "Ana", 3600), player(2, "Bob", 0)]))
        self.assertIsNone(actions.players_ranking_message([1], [player(1, "Ana", 0)]))


class GamesMessageTests(unittest.TestCase):
    def games(self, order):
        return [game(g, f"G{g}", 1000 - i) for i, g in enumerate(order)]

    def test_no_message_when_the_top_10_is_the_same(self):
        order = list(range(1, 13))
        self.assertIsNone(actions.games_ranking_message(order, self.games(order)))

    def test_change_below_the_top_10_is_not_announced(self):
        before = list(range(1, 13))
        after = list(range(1, 11)) + [12, 11]
        self.assertIsNone(actions.games_ranking_message(before, self.games(after)))

    def test_new_entry_in_the_top_10_and_the_game_that_falls_out(self):
        before = list(range(1, 12))  # 1..11
        after = [11] + list(range(1, 11))  # 11 jumps to the top, 10 becomes 11th
        message = actions.games_ranking_message(before, self.games(after))
        self.assertIn("1. 🔥 *G11*", message)
        self.assertIn("(↑10)", message)
        self.assertIn("----------\n11. G10", message)
        self.assertIn("(💀)", message)

    def test_a_game_that_was_not_ranked_before_is_marked_as_new(self):
        before = list(range(1, 11))
        after = [99] + list(range(1, 10))
        message = actions.games_ranking_message(before, self.games(after))
        self.assertIn("1. 🆕 *G99*", message)
        self.assertIn("(nuevo)", message)
        self.assertIn("2. ⬇️ *G1*", message)


if __name__ == "__main__":
    unittest.main()
