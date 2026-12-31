import warnings

import telegram
from routes.basic_routes import BasicRoutes
from routes.my_routes import MyRoutes
from routes.ranking_routes import RankingRoutes
from telegram import BotCommand, BotCommandScopeChat, Update
from telegram.error import NetworkError
from telegram.warnings import PTBUserWarning
from telegram.ext import (
    Application,
    ApplicationBuilder,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    PollAnswerHandler,
    TypeHandler,
    filters,
)
from utils.config import Config
from utils.my_utils import utils
from utils.updates import PerUserUpdateProcessor
from utils.logger import LogManager

log_manager = LogManager()
logger = log_manager.get_logger()
import sentry_sdk

##########
## INIT ##
##########

config = Config()
my_routes = MyRoutes()
basic_routes = BasicRoutes()
ranking_routes = RankingRoutes()


if config.SENTRY_URL is not None and config.SENTRY_URL != "":
    sentry_sdk.init(
        dsn=config.SENTRY_URL,
        # a sample is enough for a small private app; errors are always reported
        traces_sample_rate=0.1,
        ignore_errors=[telegram.error.NetworkError],
        # profiled while a sampled trace runs; the rate is drawn once per process. The per-transaction option of
        # Sentry 2 (`profiles_sample_rate`) is gone in 3, whose init refuses an option it does not know
        profile_session_sample_rate=0.1,
        profile_lifecycle="trace",
        environment=config.ENVIRONMENT,
        # a checkout build has no release: Sentry would group its errors under a made-up version
        release=None if config.APP_VERSION == "dev" else config.APP_VERSION,
    )



async def on_error(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Any failure ends in a short message for the user instead of silence."""
    if update is None and isinstance(context.error, NetworkError):
        # the library reports a failed poll of Telegram here, with no update, and retries by itself: a dropped
        # connection (httpx.ReadError and the like) is routine for long polling, so one line and not a traceback
        logger.warning(f"Polling Telegram failed, retrying: {context.error}")
        return
    logger.error("Unhandled error", exc_info=context.error)
    if not isinstance(update, Update):
        return
    text = "Ahora mismo no puedo consultar los datos. Inténtalo de nuevo en unos minutos."
    try:
        if update.callback_query:
            await update.callback_query.answer()
            await update.callback_query.edit_message_text(text)
        elif update.effective_message:
            await update.effective_message.reply_text(text)
    except Exception as e:
        logger.error(f"Could not tell the user about the error: {e}", exc_info=True)


async def post_init(application: Application):
    commands = [
        BotCommand("/start", "Iniciar el chat"),
        BotCommand("/menu", "Menú principal"),
    ]
    await application.bot.set_my_commands(commands)
    # /activate is listed only in the app's group (the gate also refuses it anywhere else)
    try:
        await application.bot.set_my_commands(
            commands + [BotCommand("/activate", "Vincular tu cuenta de la app")],
            scope=BotCommandScopeChat(chat_id=int(config.TELEGRAM_GROUP_ID)),
        )
    except Exception as e:  # e.g. the bot is not in the group yet
        logger.warning(f"Could not list /activate in the group: {e}")


# The menu is per user and not per message on purpose (per_message=True cannot mix the /menu command with buttons),
# so the library's reminder about it, printed at every start, says nothing new.
warnings.filterwarnings("ignore", message=r".*per_message=False.*", category=PTBUserWarning)


def main() -> None:
    app = (
        ApplicationBuilder()
        .token(config.TELEGRAM_TOKEN)
        .post_init(post_init)
        .concurrent_updates(PerUserUpdateProcessor())
        
        .build()
    )
    app.add_error_handler(on_error)
    conv_handler = ConversationHandler(
        entry_points=[
            CommandHandler("menu", basic_routes.menu),
        ],
        states={
            utils.MAIN_MENU: [
                CallbackQueryHandler(my_routes.my_data, pattern="^" + "my_data" + "$"),
                CallbackQueryHandler(
                    ranking_routes.rankings, pattern="^" + "rankings" + "$"
                ),
                CallbackQueryHandler(
                    my_routes.recommendations, pattern="^" + "recommendations" + "$"
                ),
                CallbackQueryHandler(basic_routes.end, pattern="^" + "cancel" + "$"),
            ],
            utils.MY_ROUTES: [
                CallbackQueryHandler(
                    my_routes.my_games, pattern="^" + "my_games" + "$"
                ),
                CallbackQueryHandler(
                    my_routes.my_completed_games,
                    pattern="^" + "my_completed_games" + "$",
                ),
                CallbackQueryHandler(
                    my_routes.my_achievements, pattern="^" + "my_achievements" + "$"
                ),
                CallbackQueryHandler(
                    my_routes.my_top_games, pattern="^" + "my_top_games" + "$"
                ),
                CallbackQueryHandler(
                    my_routes.my_streak, pattern="^" + "my_streak" + "$"
                ),
                CallbackQueryHandler(basic_routes.back, pattern="^" + "back" + "$"),
                CallbackQueryHandler(basic_routes.end, pattern="^" + "cancel" + "$"),
            ],
            utils.RANKING_ROUTES: [
                CallbackQueryHandler(
                    ranking_routes.user_achievements,
                    pattern="^" + "user_achievements" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.user_completed_games,
                    pattern="^" + "user_completed_games" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.user_days,
                    pattern="^" + "user_days" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.user_hours,
                    pattern="^" + "user_hours" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.user_played_games,
                    pattern="^" + "user_played_games" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.user_ratio, pattern="^" + "user_ratio" + "$"
                ),
                CallbackQueryHandler(
                    ranking_routes.user_best_streak,
                    pattern="^" + "user_best_streak" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.games_most_played,
                    pattern="^" + "games_most_played" + "$",
                ),
                CallbackQueryHandler(
                    ranking_routes.user_debt, pattern="^" + "user_debt" + "$"
                ),
                CallbackQueryHandler(
                    ranking_routes.user_debt_total, pattern="^" + "user_debt_total" + "$"
                ),
                CallbackQueryHandler(
                    ranking_routes.user_current_streak,
                    pattern="^" + "user_current_streak" + "$",
                ),
                CallbackQueryHandler(basic_routes.back, pattern="^" + "back" + "$"),
                CallbackQueryHandler(basic_routes.end, pattern="^" + "cancel" + "$"),
            ],
        },
        fallbacks=[CommandHandler("menu", basic_routes.menu)],
        per_user=True,
    )
    # a poll answer carries no chat, so the gate would stop it: it is taken before the gate (group -2). Only the polls
    # this bot sent reach it, and the API keeps an answer only for a poll it launched
    app.add_handler(PollAnswerHandler(utils.poll_answer), group=-2)
    # an option somebody added to a poll is a service message of the group that the gate would drop (anybody may add one,
    # linked or not), so it is taken here and checks the chat itself
    app.add_handler(MessageHandler(filters.StatusUpdate.POLL_OPTION_ADDED, utils.poll_option_added), group=-2)
    # group -1 runs before everything else; the gate stops what is not the app's group or users
    app.add_handler(TypeHandler(Update, utils.gate), group=-1)
    app.add_handler(conv_handler)
    # after the conversation, in the same group: it only gets the buttons the conversation did not take
    app.add_handler(CallbackQueryHandler(basic_routes.expired))
    app.add_handler(CommandHandler("activate", utils.activate))
    app.add_handler(CommandHandler("start", utils.start))
    # not blocking: the AI can take a while to write it, and the bot keeps answering everybody else meanwhile
    app.add_handler(MessageHandler(filters.StatusUpdate.NEW_CHAT_MEMBERS, utils.welcome, block=False))
    # asked for by name: the answers of the group's polls are not in the default set of a process that restricted it before
    app.run_polling(allowed_updates=[Update.MESSAGE, Update.CALLBACK_QUERY, Update.POLL_ANSWER])


if __name__ == "__main__":
    main()
