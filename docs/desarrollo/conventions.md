# Conventions, best practices and recipes

## General

- Code, comments, commit messages and docs in **English**; UI text and user-facing API errors in **Spanish**.
- Comments say *why* (a non-obvious rule, a constraint, a trade-off), not what the code does. Docstrings at the top of a module are welcome when the module encodes a concept (see `seasons.py`, `scheduler.py`).
- Prefer small pure functions for logic so it is testable without DB, clocks or network.
- No dead code, no commented-out code, no TODOs without a home in [roadmap.md](roadmap.md).
- Handle errors at the boundaries (routers, integrations); do not swallow exceptions silently. Log with the module logger (`LogManager().get_logger()`), never `print`. Inside an `except`, `logger.error(..., exc_info=True)`: Sentry turns every `logger.error` into an event, and without the traceback it is only a message that cannot be debugged (nor deduplicated against the same exception when it is re-raised). Log a failure once, where it is handled: re-raising after logging, as the CRUD does, is fine because the same exception is not reported twice. Never `exc_info` an exception whose text can hold a key (`redact_rawg_key`).
- A page of the user guide (`docs/guia-usuario/`) that changes behaviour the chat explains also changes its topic in `api/src/chat/help.py` (each topic names its source page); the chat answers from that summary, not from the guide.
- Secrets never in code, logs, responses or commits. Never return password hashes, tokens or encrypted settings to clients.

## API (Python)

- Follow the layering `router → crud/utils → models`.
- Use Pydantic schemas (`database/schemas.py`) for request bodies and `response_model`; validate at the schema/route level, enforce invariants in the business layer too (the API is the last line of defence, the front's checks are UX).
- Endpoints must return JSON-friendly data: convert SQLAlchemy `Row`s to dicts (`row._mapping`, see `plain()` in `routers/statistics.py`); a `Row` in a response is a 500.
- Never return `str(e)` in a 500: log the error and answer with `messages.INTERNAL_ERROR`. Validate uploads by content (`utils/images.py`).
- Authorization on every route (see AGENTS.md rule 3). Check ownership with `auth.ensure_self_or_admin`. Admin-only routers use `dependencies=[Depends(auth.require_admin)]`.
- Use `get_db` dependencies; commit explicitly; on `IntegrityError` roll back and translate to a 4xx with a Spanish message from `messages.py`.
- Dates: server-local naive datetimes (`TZ` set); use `seasons.current()` / `seasons.of()`; never compute a season by hand and never write `season`.
- Use SQLAlchemy 2 style queries; parametrize everything, never format user input into SQL. Raw SQL is acceptable only in migrations (with bound params for values).
- Pin new dependencies in `requirements.txt` with `==`. Keep `api` and `bot` requirements independent.
- Blocking or long work (IGDB or RAWG sync, mass achievement checks) goes to `BackgroundTasks`/scheduler, not inline in a request.
- The scheduler is single-process: keep jobs idempotent and recorded in `job_runs`.

## Front (JavaScript)

- Vanilla ES modules, `type: module`, ESLint rules in `eslint.config.js` (`eqeqeq`, `prefer-const`, `no-var`, unused vars error, `_` prefix to ignore args).
- An explanation of what a card or a section is for goes in the "i" beside its title, not in a paragraph under it: `sectionTitle(title, id, info)` (`ui/profile-summary.js`) for a section, `cardTitle(title, info)` (`ui/info-tip.js`) for a card, `infoTip(text)` for a field. It opens on a tap (a native `<details>`, so it works with the keyboard and on touch) and takes no room until wanted. What the player must see to act (a warning, a status that changes, the cost of the button they are about to press) stays visible.
- Markup only via `html` tagged template + `mount(el, html`...`)`. Interpolated values are escaped; to embed already-safe markup use `raw()` (and `mount`/`append`) from `html.js`, never string concatenation into `innerHTML`.
- All HTTP through `js/lib/api.js` (`api(path, options)`); it adds the token and handles 401. Do not call `fetch` directly for the API.
- Keep pure logic in `js/lib/` or a pure module of the page (e.g. `home/sessions.js`) and unit test it in `front/tests/` with `node:test`.
- One stylesheet per area in `css/`; reuse existing classes/variables from `base.css` before adding new ones. Mobile first (it is a PWA).
- Accessibility: real `<button>`/`<label>`, keyboard reachable modals (`ui/modal.js`), toasts via `ui/toast.js`.

## Bot

Read-only (except `/activate`, see architecture), generic endpoints only. Texts live in `bot/src/utils/messages.py`. Handle the API being down or the token expiring (`Config.request` already retries on 401). Any new write capability is a design decision, not an implementation detail.

## Database and migrations

- **All rules live in [migrations.md](migrations.md) and are mandatory.** In short: every schema change ships with a migration, applied migrations are immutable, history is linear, migrations are idempotent and abort on inconsistent data, and they are verified on an empty DB and on the previous revision with data.
- Keep the emergency `admin` and the VAPID keys seeding logic in code, not in migrations.

## Tests

- API: `unittest`, files `api/tests/test_*.py`, importing `src.*` (run from `api/`). Mock time by passing `now` explicitly; mock `requests`/Telegram/the AI providers, never call real services.
- Front: `node --test`, files `front/tests/*.test.js`; a page or a UI component is tested against jsdom in `front/tests/*.dom.test.js` with the helpers of `tests/dom.js` (see [development.md](development.md#tests-and-lint)).
- A bug fix comes with a test that fails without it whenever the logic is testable.

## Recipes

### Add an API endpoint

1. Schema in `database/schemas.py` (request/response).
2. DB access in `crud/<area>.py`, rules in `utils/` if cross-entity.
3. Route in `routers/<area>.py` with auth dependency, `response_model`, status code, Spanish error messages from `utils/messages.py`.
4. If the router is new: add `include_router` in `main.py`.
5. Tests for the pure part; update `docs/desarrollo/features.md`/`docs/desarrollo/architecture.md` if the behaviour is a documented rule.
6. Use it from the front via `api()` (and from the bot only if it is read-only).

### Add or change a column / table

1. Edit `database/models.py`.
2. Create the migration following [migrations.md](migrations.md) (`alembic revision -m "..." --rev-id NNN_name`, defensive style of 008/009) and complete its verification checklist.
3. Update schemas/crud/routers that expose it.
4. Verify on a clean DB and on a DB at the previous revision with data (checklist in migrations.md).
5. If it is a derived value, make it a `Computed` column like `season` rather than storing it.

### Add an admin panel section

Backend in the module of its area under `routers/manage/` (already admin-only and audited: decorate with the package's one `router`; a new area is a new module listed in `manage/__init__.py`). Front: the panel is a sidebar of sections (`front/js/pages/admin/nav.js`: Inicio, Catálogo, Jugadores, Comunidad, Notificaciones, IA, Sistema; a tab that is folded into another is listed in `MOVED` so its old address still lands somewhere), each with one or more tabs; the address of a tab is `#/admin/<id>`. A table section is only a declarative entry in `entities.js` (columns, fields, filters, row actions), rendered by the generic controller in `index.js`; anything else is a *custom* entry (`custom: '<module>'`) whose module in the same folder exports `render(panel, { entity, admin })` (`home.js`, `announce.js`, `settings.js`). Add its id to a section's `tabs` in `nav.js`. Reuse `components.js`, `form.js`, `dialogs.js`; styles in `css/admin.css`. On a phone (up to 860px) there are no sidebar and no tabs: the home page lists every tab and each one is a screen (both are drawn, `admin.css` shows one), and every row of a table is a card. A column says its part in it with `card`: `'title'` (the first column if none says so), `'full'` (a line of its own) or `'image'`. A read-only table of figures in a custom page uses `figuresTable` (`components.js`), which gives the same cards.

### Add a page to the front

Create `js/pages/<name>/index.js` following the page contract (`active`, `render`, `dispose`), register the prefix in `ROUTES` in `js/main.js`, add the navbar item in `ui/layout.js`, and a stylesheet linked from `index.html` if needed. Pages are loaded on demand (`import()`); a module that the first screen imports statically (from `js/main.js`, the home page, the shell) must also be listed as a `<link rel="modulepreload">` in `index.html`, or `tests/preload.test.js` fails and says which.

### Add a scheduled job

Write the async job in `utils/scheduler.py`, expose a pure slot function and add it to `tick()` with a grace window; results are recorded in `job_runs` by `_run`. Add unit tests for the slot/due logic. Configurable schedule values go in `app_settings` (`utils/settings.py`: define key, default and `coerce` validation; then the panel form).

### Add a runtime setting

Define it in `utils/settings.py` (key, default, coercion/validation, secret or not), expose it via `GET/PUT /manage/settings`, add the field in a card of `front/js/pages/admin/settings.js` (the settings entries in `entities.js`: `sends`, `channels`, `ai`, `mail` and `backup`, list the cards they show in `sections`), and cover `coerce` with a test. Secrets must be encrypted and write-only from the panel. Keep the text in sight to one short line: the explanation, and any name of a `.env` variable, goes behind the "i" (`cardTitle`, the `more` of `check`, or `missing` for what is not set up).

### Add an environment variable

Read it in `api/src/config.py` (or `bot/src/utils/config.py`), add a placeholder to `.env.template` with a comment, mention it in `docs/desarrollo/configuration.md` if operators must know, and never give it a real default that is a secret.

### Add a notification / announcement

Event-driven: hook it in `utils/actions.py` where the event happens, respecting the notifications switches in `app_settings` (general, admin-alerts) and the `silent` flag used by manual edits. Texts in Spanish.

### Write the changelog entry

The players' changelog (`#/changelog`) is `front/js/lib/changelog.js`, written by hand; it is not the GitHub release notes. Before a release, add or extend the newest entry with what a player notices (a feature, an improvement, a fix) and leave out everything else: the admin panel, keys and secrets, how achievements are unlocked, easter eggs, infrastructure, refactors and dependency bumps. Small releases share one entry (move its `version` and `date`: it shows only the number of the newest release). `front/tests/changelog.test.js` catches the obvious forbidden words, but the judgement is yours.

### Add a dependency

Pin the exact version, justify it in the commit message, and check it supports Python 3.14 (api and bot) or Node 24 LTS. Prefer the standard library. Rebuild the image to verify.

## Definition of done

- Tests pass (`api` unittest, `front` `npm test`), front lint clean.
- Stack builds and starts (`docker compose up -d --build`); if a migration is involved, its full checklist in [migrations.md](migrations.md) is done.
- Docs updated (`docs/`, `.env.template`) when behaviour, config or architecture changed.
- No secrets, dumps or generated files committed.
