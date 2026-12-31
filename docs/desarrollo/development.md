# Development

## Prerequisites

- Docker + Docker Compose (the reference way to run everything)
- Python 3.14 (API and bot) and Node 24 LTS (front; CI runs 24, `engines` asks for 24.15+ because of jsdom) if you run services outside Docker
- A `.env` at the repo root: `cp .env.template .env` and fill it in. API and bot fall back to this file when not in Docker (`find_dotenv`); real environment variables always win.

When running the API outside Docker, `MARIADB_HOST` must point to a reachable DB (e.g. `127.0.0.1` with the compose DB published on `127.0.0.1:3307`; adapt the port in the URL/host as needed) instead of the container name `laviciacion-db`.

## Run the stack

**On Windows set `DB_DATA=laviciacion_db_data` in your `.env`** (line commented in `.env.template`) before the first `up`: the database then lives in a Docker named volume. With the default `./db/data` bind mount, MariaDB 12+ cannot rebuild tables on Docker Desktop and migration 012 fails (`errno: 194 "Tablespace is missing for a table"`). Backups then go through `mariadb-dump`, not by copying `db/data`. See [deployment.md](deployment.md#database-storage-linux-vs-windows).


```bash
docker compose up -d --build           # everything, building the images from the Dockerfiles (production pulls the published ones instead)
docker compose up -d --build laviciacion-api   # rebuild one service
docker compose logs -f laviciacion-api
docker compose down                    # keeps db/data
```

**Development stack (`*-dev` names):** `docker-compose.dev.yml` is an override of the main file that builds from the checkout and names images and containers `laviciacion-<service>-dev` (the database keeps the `mariadb` image, container `laviciacion-db-dev`; with the `monitoring` profile on, `laviciacion-node-exporter-dev` and `laviciacion-prometheus-dev` use the stock images: a container name is global to the host, so dev and prod can run their monitoring side by side only because of those names). Always use it together with the main file:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.dev.yml logs -f laviciacion-api
docker compose -f docker-compose.yml -f docker-compose.dev.yml down
```

It is an alternative to the main stack, not a second one next to it: same project, same service names (so `.env` hostnames such as `laviciacion-db` keep working), same ports (`FRONT_HOST_PORT`...) and the same database volume, so switching between the two recreates the containers and keeps the data. To avoid retyping the two files, set `COMPOSE_FILE=docker-compose.yml;docker-compose.dev.yml` in your shell (`:` instead of `;` on Linux/macOS); then plain `docker compose up -d --build` is the dev stack.

- Front: http://localhost:3000 (API proxied at `/api/`)
- API: http://127.0.0.1:5000 (interactive docs at `/api/v1/docs` only with `API_DOCS_ENABLED=true` in `.env`)
- DB: `127.0.0.1:3307`
- The API container runs `alembic upgrade head` on every start (`api/entrypoint.sh`).
- Logs are written to `api/logs/` and `bot/logs/` (gitignored), one file a day, 90 days kept. Every API line written while serving a request is prefixed `[request-id user ip]` (`utils/request_context.py`; the login check fills the user). Business events (timer started/stopped/cancelled, manual sessions, library entries, notices sent with their text) log `key=value` pairs so they can be grepped by user or game.

## Tests and lint

```bash
# API (unittest; from api/, needs env vars from the root .env)
cd api
python -m venv venv                        # once; venv/ is gitignored
venv/Scripts/python.exe -m pip install -r requirements.txt   # Linux/macOS: venv/bin/python
venv/Scripts/python.exe -m unittest discover -s tests -t .

# Python lint of the API and the bot (from the root; ruff.toml says what it checks, CI pins the version)
ruff check .

# Front (from front/)
cd front
npm install
npm test          # node --test on tests/
npm run lint      # ESLint
npm run dev       # static server on :3000 (API must be reachable at /api)
```

Run the API tests with the venv, not the global Python: `test_migrations.py` needs `alembic` and the other pinned dependencies. The bot has unit tests (`cd bot && python -m unittest discover -s tests -t .`, no API, no Telegram, no network): the access gate and `/activate`, the text of every statistic and ranking, that every keyboard button has a handler in the state where it is shown (and every handler a button), the API client (login, retry with a fresh token) and where the Telegram settings come from (the environment) and the error handler. `tests/support.py` sets the environment the bot reads at import and gives fake Telegram updates. API tests cover pure logic (`scheduler`, `settings`, `my_utils`), the static integrity of the Alembic history, and queries against an in-memory SQLite database (`tests/sqlite_db.py`, which registers `YEAR()` for the generated `season` columns); anything MariaDB-specific still needs a real database. Tests whose file is named `test_mariadb_*.py` run on a **real MariaDB** and skip themselves without one. To run them locally start a throwaway server and point `TEST_MARIADB_URL` at it (each test class creates and drops its own `lavi_test_*` database; never use a server with real data):

```bash
docker run -d --name lavi-test-db -e MARIADB_ROOT_PASSWORD=testpw -p 127.0.0.1:3399:3306 mariadb:12.3.3
TEST_MARIADB_URL=mysql+pymysql://root:testpw@127.0.0.1:3399 venv/Scripts/python.exe -m unittest discover -s tests -t . -p "test_mariadb_*.py"
docker rm -f lavi-test-db
```

**Fast local runs: `api/run_tests.py`.** `unittest discover` runs everything in one process, one test after another, and the full suite (about 1,500 tests, 650 of them on MariaDB) takes 11 to 20 minutes on a laptop. The runner starts one process per test module (the slow ones, by test class: every class has a database of its own) and runs them side by side, the slowest first, so the run lasts about as long as the slowest class:

```bash
cd api
venv/Scripts/python.exe run_tests.py --no-db                  # no MariaDB: ~30 s
venv/Scripts/python.exe run_tests.py --db --skip-migrations   # everything but the migration chain: ~80 s
venv/Scripts/python.exe run_tests.py --db                     # everything, as CI does: ~4 min (it was 11-20)
venv/Scripts/python.exe run_tests.py --no-db achievements     # only the modules whose name has "achievements"
```

`--db` starts (or reuses) a MariaDB container made for tests, `lavi-test-db` on port 3399, with its data in memory and without waiting for the disk (`--tmpfs`, `flush_log_at_trx_commit=0`, no doublewrite or binary log): fine for a database that is thrown away and never for real data. Without `--db` it uses `TEST_MARIADB_URL` if it is set. `docker rm -f lavi-test-db` removes it. The times of each job are kept in `api/.test_timings.json` (not in git) to start the slowest first; `-j N` sets how many run at once (default: the CPUs, at most 8). What still takes four minutes is `test_mariadb_migration_chain`: it runs the alembic command about 150 times, a second and a half each, so **`--skip-migrations` is fine while no migration or model has changed**. CI keeps running `unittest discover` on everything, and a PR is only merged with it green, so the local run is for finding mistakes early, not the gate. Running each module in its own process also finds the tests that only pass after another one has imported something (the crud and utils modules import each other, see the first line of most test modules).

**The clock of the tests is pinned** (`api/tests/clock.py`): when the suite starts, `date.today()` and `datetime.now()` in `src` and in the tests answer a fixed Wednesday at noon (2026-06-17) that keeps ticking, and the MariaDB test connections get the same moment for `CURRENT_TIMESTAMP`. A fixture like `ago(hours=5)` therefore never crosses midnight and the running season never changes under a test, whatever the hour or the day CI runs. Inside a test just use `datetime.now()`/`date.today()` or `from tests.clock import ago`; at module level (which runs at import, before the clock is pinned) use `clock.PIN`, `clock.YEAR` or `clock.today` (`tests/test_clock.py` fails a module that reads the clock there). A token minted for PyJWT must use `clock.real_now()`, because the library checks expiry on the real clock. `TEST_NOW=2026-12-31T12:00:00` runs the suite on another day of 2026.

Use the version `docker-compose.yml` pins. The HTTP-level tests (`test_mariadb_api_*.py`) make real requests to the routers on a migrated database: `tests/api_support.py` mounts them as `main.py` does, points `get_db` at the test database (migrated once per run, emptied before each test), builds users, games and tokens the way the application does (`self.user("ana")`, `self.api("GET", "/users/ana", as_user="ana")`) and replaces what the application does after answering (`actions.after_*`, announcements) with recorders in `self.background`. RAWG and HowLongToBeat are faked in every test, and a test that reaches the network fails: the developer's `.env` (which `Config` reads) may hold a real RAWG key. A new route or business rule gets its test there, written as the request a client makes. The work the application does on its own (achievements and announcements, Telegram delivery, the scheduler, the RAWG sync, Web Push) is tested the same way in `test_mariadb_background_*.py`, `test_mariadb_scheduler.py`, `test_mariadb_rawg_sync.py` and `test_mariadb_push_delivery.py`: the real functions run against the database, Telegram is `FakeBot`, push and RAWG are recorders or fakes, and the clock is an argument (`scheduler.tick(now)`), so nothing waits and nothing leaves the process. The bot is tested against the real API in `test_mariadb_bot_contract.py`: its handlers run with their HTTP calls answered by the API under test, as the emergency administrator, so renaming a field the bot reads (`game_name`, `played_time`, `current_streak`...) fails there and not in the group chat. An `async def` test needs `unittest.IsolatedAsyncioTestCase` too: `ApiTestCase` fails an async test in a plain `TestCase`, which would otherwise pass without running. To see what a change leaves untested, run the suite under `coverage` (`coverage run --source=src -m unittest discover -s tests -t .` then `coverage report -m`; install it with `pip install coverage`, it is not a project dependency).

CI runs them on every PR against exactly that version (it reads the tag from the compose file) with `REQUIRE_MARIADB_TESTS=1`, so a missing server there fails instead of skipping, and weekly against `lts` and `latest` as an early warning. Front tests (`node --test`) cover `js/lib` (formatting, the API client with a stubbed `fetch` and `localStorage`, the platform catalogue, the push flow with a stubbed browser and fake timers, and the pure rules) and the pure rules of the pages. Rendering and event wiring are tested against [jsdom](https://github.com/jsdom/jsdom), the only front dependency besides ESLint (a dev dependency, not a build step): files `front/tests/*.dom.test.js` use `tests/dom.js`, which installs a document, a `localStorage` and a `fetch` that answers from a table of routes and fails on any request nobody expected (`installDom`, `installApi`, `settle`). Most pages have a DOM test (about forty `*.dom.test.js` files: the home, the game picker, challenges, the admin panel, the profile, the calendar and more); `ls front/tests` shows what is covered, and a page without one is listed in the [roadmap](roadmap.md). jsdom needs Node 22.22.2+ or 24.15+ (`engines` in `package.json`; CI and the docs use Node 24 LTS). Prefer extracting pure functions when the logic is separable, and a DOM test when it is the wiring. `api/tests/test_front_api_paths.py` reads the front's source and checks that every `api(...)` call it makes has a route behind it, with that method, so a renamed route fails a test instead of a browser.

## Database and migrations

**Read [migrations.md](migrations.md) first; it is mandatory for any schema change.** Day to day:

```bash
cd api
alembic current
alembic upgrade head
alembic revision -m "short description" --rev-id 010_short_name   # then write it by hand
```

Run these inside the API container (`docker compose exec laviciacion-api alembic ...`) or locally with the env set, always against a throwaway database, never against real data. The `api/alembic/` folder shadows the `alembic` package when `api/` is on `sys.path`; `tests/test_migrations.py` works around it, keep it in mind for ad-hoc scripts.

To inspect data: connect any MySQL client to `127.0.0.1:3307` with `MARIADB_USER`/`MARIADB_PASSWORD`.

## Documentation site

`docs/` is the source of a MkDocs site (Material theme, `mkdocs.yml` at the root) published to GitHub Pages by `.github/workflows/docs.yml`: a PR that touches `docs/` builds it with `--strict` (a broken link fails), `main` also deploys it. The site only publishes the player guide (Spanish); `docs/configuracion/` and `docs/desarrollo/` (English) stay in the repository and are excluded from the build (`exclude_docs` in `mkdocs.yml`).

```bash
pip install -r requirements-docs.txt   # in a venv
mkdocs serve                           # http://127.0.0.1:8000, reloads on save
mkdocs build --strict                  # the same check CI runs; the output (site/) is gitignored
```

The screenshots in `docs/assets/screens/` are taken from a throwaway demo stack, never from real data (the repository is public): `docs-demo/` holds its compose override (another project name, ports 3100/5100/3407, its own volume) and the scripts. Everything it creates is invented (real game titles with generated covers, made-up players).

```bash
python docs-demo/demo.py up           # writes docs-demo/.env (random secrets, gitignored), builds and starts it
python docs-demo/demo.py seed         # players, games, ~1,500 sessions, completions, ratings, challenges
python docs-demo/screenshots.py       # retakes every picture (needs playwright and pillow: pip install playwright pillow; uses the installed Edge or Chrome, nothing is downloaded)
python docs-demo/demo.py down         # stops it and deletes its database
```

Run them with a Python that has Pillow (the API's venv does). A change to the UI is a reason to rerun `screenshots.py` (all of it, or only some: `python docs-demo/screenshots.py home menu`). Without installing anything: `uv run --with playwright --with pillow python docs-demo/screenshots.py`.

## Debugging tips

- `API_LOG_LEVEL=DEBUG` / `BOT_LOG_LEVEL=DEBUG` in `.env`, then recreate the container.
- Every request is logged with method, path, status and duration (except `/keepalive`).
- Sentry is disabled when `SENTRY_URL_API` / `SENTRY_URL_BOT` are empty. Errors and exceptions are always sent (the bot skips `telegram.error.NetworkError`, which includes timeouts); traces are sampled at 10 %, and one process in ten also profiles the traces it samples. Its `release` is the image's `APP_VERSION` (the `vX.Y.Z` tag), left unset in a build from a checkout (`dev`).
- The scheduler ticks every 30 s; to test a job, call the pure slot functions or `scheduler.tick(now)` with a chosen `now` rather than waiting.
- Front changes are served with `Cache-Control: no-cache`, so a reload is enough; the service worker caches nothing.
- If `Environment variable 'X' not found` appears on start, add `X` to `.env` (and to `.env.template`).
