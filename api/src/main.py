import logging
from contextlib import asynccontextmanager

import sentry_sdk

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import Config
from .database.database import SessionLocal
from .crud import users as users_crud
from .crud.achievements import Achievements
from .utils import push as push_utils
from .utils import achievement_images, ai_cost, scheduler
from .routers import activity, basic, challenges, chat, games, group, guide, manage, notifications, push, server, statistics, timers, user_ai, users, utils
from .utils.logger import LogManager
from .utils.metrics import MetricsMiddleware
from .utils.request_log import RequestLogMiddleware

log_manager = LogManager()
logger = log_manager.get_logger()


config = Config()


if config.SENTRY_URL is not None and config.SENTRY_URL != "":
    sentry_sdk.init(
        dsn=config.SENTRY_URL,
        # a sample is enough for a small private app; errors are always reported
        traces_sample_rate=0.1,
        # profiled while a sampled trace runs; the rate is drawn once per process. The per-transaction option of
        # Sentry 2 (`profiles_sample_rate`) is gone in 3, whose init refuses an option it does not know
        profile_session_sample_rate=0.1,
        profile_lifecycle="trace",
        environment=config.ENVIRONMENT,
        # a checkout build has no release: Sentry would group its errors under a made-up version
        release=None if config.APP_VERSION == "dev" else config.APP_VERSION,
    )


class EndpointFilter(logging.Filter):
    """
    Filter to exclude specific endpoints from logging.
    """

    def __init__(self, excluded_paths: list):
        super().__init__()
        self.excluded_paths = excluded_paths

    def filter(self, record: logging.LogRecord) -> bool:
        return not any(path in record.getMessage() for path in self.excluded_paths)


# Exclude specific paths from logging configuration
API_PREFIX = "/api/v1"
excluded_paths = ["/keepalive"]
full_excluded_paths = [f"{API_PREFIX}{path}" for path in excluded_paths]
uvicorn_logger = logging.getLogger("uvicorn.access")
uvicorn_logger.addFilter(EndpointFilter(excluded_paths))

with SessionLocal() as db:
    users_crud.ensure_god_user(db)
    push_utils.ensure_vapid_keys(db)  # the routers' `push` module has the same name
    Achievements().populate_achievements(db)
    try:
        logger.info(f"Achievement images from disk: {achievement_images.load_into_database(db)}")
    except Exception as e:  # a picture must never keep the API from starting
        db.rollback()
        logger.error(f"Error loading the achievement images: {e}", exc_info=True)

@asynccontextmanager
async def lifespan(_: FastAPI):
    scheduler.start()
    ai_cost.start_updates()
    yield
    ai_cost.stop_updates()


# Swagger/ReDoc/openapi.json list every endpoint: only served when API_DOCS_ENABLED=true
docs = config.API_DOCS_ENABLED
app = FastAPI(
    title="LaViciacion API",
    version=config.APP_VERSION,
    lifespan=lifespan,
    docs_url=f"{API_PREFIX}/docs" if docs else None,
    redoc_url=f"{API_PREFIX}/redoc" if docs else None,
    openapi_url=f"{API_PREFIX}/openapi.json" if docs else None,
    swagger_ui_oauth2_redirect_url=f"{API_PREFIX}/docs/oauth2-redirect",
)

# A new incompatible version (/api/v2) is one more router with its own prefix, built the same way
api_v1 = APIRouter(prefix=API_PREFIX)
for router in (basic, users, games, statistics, timers, activity, group, challenges, chat, guide, user_ai, manage, notifications, push, server, utils):
    api_v1.include_router(router.router)
app.include_router(api_v1)


app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.add_middleware(RequestLogMiddleware, excluded_paths=full_excluded_paths)
# added last, so it is the outermost: it counts every request and serves /metrics before anything else sees it
app.add_middleware(MetricsMiddleware)
