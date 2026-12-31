import ast
import unittest
from pathlib import Path

from sentry_sdk.consts import DEFAULT_OPTIONS

SOURCE = Path(__file__).resolve().parents[1] / "src" / "main.py"


class SentryOptionsTests(unittest.TestCase):
    """The tests run with no DSN, so Sentry is never started in them, and its init raises on an option it does not know:
    an upgrade that drops one would only show as a service that does not start in production."""

    def test_the_installed_sentry_knows_every_option_it_is_started_with(self):
        calls = [node for node in ast.walk(ast.parse(SOURCE.read_text(encoding="utf-8")))
                 if isinstance(node, ast.Call) and ast.unparse(node.func) == "sentry_sdk.init"]
        self.assertEqual(len(calls), 1)
        self.assertEqual({option.arg for option in calls[0].keywords} - set(DEFAULT_OPTIONS), set())
