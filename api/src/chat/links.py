"""Where an answer leads: the players and the games it names and the page with the same figures.

The app works them out and the model has no say: a game counts only if a tool returned it in this question, a player
only if they are one of the group, and both only if the answer names them as they are called. So no link can be made
up, nor lead to something the chat did not look at. The front turns each one into an address of its own."""
import re
from collections.abc import Iterable, Iterator
from typing import Any, Literal

from pydantic import BaseModel
from pydantic_ai.messages import ModelMessage, ToolCallPart, ToolReturnPart
from sqlalchemy.orm import Session

from ..database import models
from ..utils import seasons

MAX_NAMED = 4  # players and games: the first ones the answer names
MAX_KNOWN = 200  # names looked up in the catalog

# The page that shows what each tool looks at; the ones with no page of their own are not here
PAGES = {
    "ranking": "season", "most_played_games": "season", "players": "players", "recent_activity": "activity",
    "achievements": "achievements", "my_wishlist": "wishlist",
}
# The rankings that `ranking` always gives for the running season, whatever it was asked
RUNNING_ONLY = {"days_played", "best_streak", "current_streak"}


class Link(BaseModel):
    kind: Literal["player", "game", "page"]
    id: str  # the player's id, the game's id or the page's name
    label: str | None = None  # the name of the player or the game; the front names its own pages
    season: int | None = None  # of the page `season`: 0 is all of them


def _texts(value: Any) -> Iterator[str]:
    """Every text inside what a tool returned."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for inner in value.values():
            yield from _texts(inner)
    elif isinstance(value, (list, tuple)):
        for inner in value:
            yield from _texts(inner)


def _named(answer: str, links: Iterable[Link]) -> list[Link]:
    """The ones the answer names, in the order it does. The longest names go first, so "Hades II" is not also "Hades"."""
    found = []
    rest = answer
    for link in sorted(links, key=lambda link: -len(link.label)):
        match = re.search(rf"(?<!\w){re.escape(link.label)}(?!\w)", rest)
        if match:
            found.append((match.start(), link))
            rest = re.sub(rf"(?<!\w){re.escape(link.label)}(?!\w)", lambda m: "\0" * len(m.group()), rest)
    return [link for _, link in sorted(found, key=lambda pair: pair[0])]


def _unique(rows: Iterable[tuple[Any, str]], kind: str) -> list[Link]:
    """A link per name; a name that two of them share says nothing about which one it is, so it gets none."""
    by_name: dict[str, list] = {}
    for row_id, name in rows:
        by_name.setdefault(name, []).append(row_id)
    return [Link(kind=kind, id=str(ids[0]), label=name) for name, ids in by_name.items() if name and len(ids) == 1]


def _page(calls: list[ToolCallPart]) -> Link | None:
    """The page of the last tool that has one."""
    for call in reversed(calls):
        page = PAGES.get(call.tool_name)
        if page is None:
            continue
        if page != "season":
            return Link(kind="page", id=page)
        args = call.args_as_dict()
        asked = None if args.get("metric") in RUNNING_ONLY else args.get("season")
        return Link(kind="page", id=page, season=seasons.or_current(int(asked) if asked is not None else None))
    return None


def links_of(db: Session, answer: str, messages: list[ModelMessage]) -> list[Link]:
    """The links of an answer, from the messages of its question (`result.new_messages()`)."""
    parts = [part for message in messages for part in message.parts]
    returned = {part.tool_call_id: part for part in parts if isinstance(part, ToolReturnPart)}
    calls = [part for part in parts if isinstance(part, ToolCallPart) and part.tool_call_id in returned]  # not the ones refused
    known = {text for part in returned.values() for text in _texts(part.content) if text in answer}
    games = db.query(models.Game.id, models.Game.name).filter(models.Game.name.in_(sorted(known)[:MAX_KNOWN])).all() if known else []
    players = db.query(models.User.id, models.User.name).filter(models.not_god()).all()
    # the comparison of the database ignores the case and the accents: the name has to be the one a tool returned
    named = _named(answer, _unique(players, "player") + _unique([g for g in games if g.name in known], "game"))
    page = _page(calls)
    return named[:MAX_NAMED] + ([page] if page else [])
