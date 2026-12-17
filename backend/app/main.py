import os
import threading
from datetime import datetime
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from apscheduler.schedulers.background import BackgroundScheduler
import pytz

from app.config import settings
from app.database import Base, engine, SessionLocal
from app.core.security import get_current_admin
from app.models.user import User
from app.models.lottery import LotteryDraw, TwoDDraw, ThreeDDraw
from app.models.bet import BetSlip, BetItem, BetEditLog
from app.models.settings import SystemSetting
from app.models.transaction import Transaction
from app.models.ledger import FinancialLedger
from app.models.mini_game import MiniGameBet, MiniGameDailyStatement
from app.models.reconciliation import CashReconciliationSnapshot, OwnerCashMovement
from app.seeds.seed_data import seed_database
from app.seeds.seed_admin_data import seed_admin_and_system_data
from app.core.archiver import archive_old_records, archive_and_prune_minigames
from app.core.bonus_engine import run_tuesday_weekly_settlement
from app.core.notifications import send_cutoff_reminder_job
from app.core.singapore_pools_scraper import poll_singapore_pools_job
from app.core.timezone_utils import now_mmt, format_mmt
from app.core.telegram_bot import start_telegram_bot_background, check_and_notify_pending_withdrawals_job

# Import API Routers
from app.api.auth import router as auth_router
from app.api.bets import router as bets_router
from app.api.payments import router as payments_router
from app.api.lottery import router as lottery_router
from app.api.admin import router as admin_router
from app.api.notifications import router as notifications_router
from app.api.minigames import router as minigames_router
from app.api.reconciliation import router as reconciliation_router

scheduler = BackgroundScheduler(timezone=pytz.timezone(settings.TIMEZONE_MMT))

@asynccontextmanager
async def lifespan(app: FastAPI):
    import logging
    from sqlalchemy import text
    startup_logger = logging.getLogger("startup")

    default_secret = "sg4d-myanmar-electric-purple-super-secret-key-2026"
    if settings.SECRET_KEY == default_secret:
        startup_logger.critical(
            "SECURITY WARNING: SECRET_KEY is using the hardcoded default fallback! "
            "Set a strong SECRET_KEY environment variable in production."
        )
        if os.getenv("REQUIRE_STRONG_SECRET") == "1":
            raise RuntimeError("SECRET_KEY must be overridden when REQUIRE_STRONG_SECRET=1")
    # Startup: 1. Ensure all tables are created cleanly with SQLAlchemy ORM (works across SQLite and PostgreSQL)
    try:
        Base.metadata.create_all(bind=engine)
    except Exception as create_ex:
        print(f"Base.metadata.create_all notice: {create_ex}")

    # 2. Schema compatibility & isolated autocommit DDL auto-migrations
    # CRITICAL: Each DDL statement executes under AUTOCOMMIT so a harmless notice or already-existing column
    # NEVER aborts/poisons a PostgreSQL transaction (prevents InFailedSqlTransaction rollback cascade!).
    # Legacy timestamp-shift and unguarded settings-overwrite migrations are intentionally omitted so
    # existing MMT timestamps and Admin settings are strictly preserved across restarts.
    try:
        is_pg = (engine.dialect.name == "postgresql")
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as ac_conn:
            if is_pg:
                pg_ddls = [
                    "CREATE TABLE IF NOT EXISTS system_migrations (name VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",
                    "INSERT INTO system_migrations (name) VALUES ('fix_mmt_timestamps_v1') ON CONFLICT (name) DO NOTHING",
                    "INSERT INTO system_migrations (name) VALUES ('fix_twod_20261112_draw_v1') ON CONFLICT (name) DO NOTHING",
                    "ALTER TABLE bet_items ADD COLUMN IF NOT EXISTS edit_logs_json TEXT DEFAULT '[]'",
                    "ALTER TABLE bet_slips ADD COLUMN IF NOT EXISTS game_type VARCHAR(10) DEFAULT '4D'",
                    "ALTER TABLE bet_items ADD COLUMN IF NOT EXISTS game_type VARCHAR(10) DEFAULT '4D'",
                    "ALTER TABLE bet_slips DROP CONSTRAINT IF EXISTS bet_slips_draw_id_fkey",
                    "CREATE INDEX IF NOT EXISTS ix_bet_slips_game_draw_status ON bet_slips (game_type, draw_id, status)",
                    """CREATE TABLE IF NOT EXISTS mini_game_bets (
                        id SERIAL PRIMARY KEY,
                        user_id INTEGER NOT NULL REFERENCES users(id),
                        game_type VARCHAR(30) NOT NULL,
                        stake_amount FLOAT NOT NULL,
                        payout_multiplier FLOAT DEFAULT 0.0,
                        payout_amount FLOAT DEFAULT 0.0,
                        is_win BOOLEAN DEFAULT FALSE,
                        player_choice VARCHAR(50),
                        result_data JSON,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        date_str VARCHAR(10),
                        is_archived BOOLEAN DEFAULT FALSE
                    )""",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT FALSE",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS date_str VARCHAR(10)",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS result_data JSON",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS player_choice VARCHAR(50)",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS payout_multiplier FLOAT DEFAULT 0.0",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS payout_amount FLOAT DEFAULT 0.0",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS is_win BOOLEAN DEFAULT FALSE",
                    "ALTER TABLE mini_game_bets ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
                    "CREATE INDEX IF NOT EXISTS ix_mini_game_bets_user_id ON mini_game_bets (user_id)",
                    "CREATE INDEX IF NOT EXISTS ix_mini_game_bets_game_type ON mini_game_bets (game_type)",
                    "CREATE INDEX IF NOT EXISTS ix_mini_game_bets_date_str ON mini_game_bets (date_str)",
                    "CREATE INDEX IF NOT EXISTS ix_mini_game_bets_is_archived ON mini_game_bets (is_archived)",
                    """CREATE TABLE IF NOT EXISTS mini_game_daily_statements (
                        id SERIAL PRIMARY KEY,
                        date_str VARCHAR(10) NOT NULL,
                        game_type VARCHAR(50) NOT NULL,
                        bets_count INTEGER DEFAULT 0,
                        stake_amount FLOAT DEFAULT 0.0,
                        payout_amount FLOAT DEFAULT 0.0,
                        net_profit FLOAT DEFAULT 0.0,
                        actual_rtp FLOAT DEFAULT 0.0,
                        created_at TIMESTAMP,
                        updated_at TIMESTAMP
                    )""",
                    "CREATE INDEX IF NOT EXISTS ix_mini_game_daily_date ON mini_game_daily_statements (date_str)",
                    "CREATE INDEX IF NOT EXISTS ix_mini_game_daily_game ON mini_game_daily_statements (game_type)",
                    "ALTER TYPE transactiontype ADD VALUE IF NOT EXISTS 'WIN_PAYOUT'",
                    "ALTER TYPE transactiontype ADD VALUE IF NOT EXISTS 'REFUND'",
                    "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_weekly_bonus_user_week ON weekly_bonuses (user_id, week_start_date, week_end_date)",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_deposit_txid ON transactions (transaction_id) WHERE tx_type = 'DEPOSIT' AND status IN ('AUTO_APPROVED', 'COMPLETED', 'MANUAL_REVIEW')",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_deposit_slip_hash ON transactions (slip_hash) WHERE tx_type = 'DEPOSIT' AND slip_hash IS NOT NULL AND status IN ('AUTO_APPROVED', 'COMPLETED', 'MANUAL_REVIEW')",
                    "ALTER TABLE transactions ALTER COLUMN gateway TYPE VARCHAR(50)",
                    "ALTER TABLE transactions ALTER COLUMN receiver_id TYPE VARCHAR(150)",
                    "ALTER TABLE transaction_archives ALTER COLUMN gateway TYPE VARCHAR(50)",
                    "ALTER TABLE transaction_archives ALTER COLUMN receiver_id TYPE VARCHAR(150)",
                    "ALTER TABLE lottery_draws ALTER COLUMN draw_time_mmt TYPE VARCHAR(100)",
                    "ALTER TABLE lottery_draws ALTER COLUMN draw_number TYPE VARCHAR(100)",
                    "ALTER TABLE lottery_draws ALTER COLUMN draw_date TYPE VARCHAR(100)",
                    "ALTER TABLE twod_draws ALTER COLUMN draw_time_mmt TYPE VARCHAR(100)",
                    "ALTER TABLE twod_draws ALTER COLUMN cutoff_time_mmt TYPE VARCHAR(100)",
                    "ALTER TABLE threed_draws ALTER COLUMN draw_time_mmt TYPE VARCHAR(100)",
                    "ALTER TABLE threed_draws ALTER COLUMN cutoff_time_mmt TYPE VARCHAR(100)",
                    "ALTER TABLE financial_ledger ALTER COLUMN reference_type TYPE VARCHAR(100)",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_twod_draws_date_session ON twod_draws (draw_date, session)",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_threed_draws_date ON threed_draws (draw_date)",
                    "ALTER TABLE twod_draws ADD COLUMN IF NOT EXISTS winners_json TEXT DEFAULT '[]'",
                    "ALTER TABLE threed_draws ADD COLUMN IF NOT EXISTS winners_json TEXT DEFAULT '[]'",
                    """CREATE TABLE IF NOT EXISTS cash_reconciliation_snapshots (
                        id SERIAL PRIMARY KEY,
                        period_type VARCHAR(20) NOT NULL DEFAULT 'DAILY',
                        period_start_mmt TIMESTAMP,
                        reconciled_at_mmt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        opening_kpay FLOAT NOT NULL DEFAULT 0.0,
                        deposits_kpay FLOAT NOT NULL DEFAULT 0.0,
                        withdrawals_kpay FLOAT NOT NULL DEFAULT 0.0,
                        owner_in_kpay FLOAT NOT NULL DEFAULT 0.0,
                        owner_out_kpay FLOAT NOT NULL DEFAULT 0.0,
                        expected_kpay FLOAT NOT NULL DEFAULT 0.0,
                        actual_kpay FLOAT NOT NULL DEFAULT 0.0,
                        variance_kpay FLOAT NOT NULL DEFAULT 0.0,
                        kpay_screenshot_b64 TEXT,
                        opening_wave FLOAT NOT NULL DEFAULT 0.0,
                        deposits_wave FLOAT NOT NULL DEFAULT 0.0,
                        withdrawals_wave FLOAT NOT NULL DEFAULT 0.0,
                        owner_in_wave FLOAT NOT NULL DEFAULT 0.0,
                        owner_out_wave FLOAT NOT NULL DEFAULT 0.0,
                        expected_wave FLOAT NOT NULL DEFAULT 0.0,
                        actual_wave FLOAT NOT NULL DEFAULT 0.0,
                        variance_wave FLOAT NOT NULL DEFAULT 0.0,
                        wave_screenshot_b64 TEXT,
                        opening_bank FLOAT NOT NULL DEFAULT 0.0,
                        deposits_bank FLOAT NOT NULL DEFAULT 0.0,
                        withdrawals_bank FLOAT NOT NULL DEFAULT 0.0,
                        owner_in_bank FLOAT NOT NULL DEFAULT 0.0,
                        owner_out_bank FLOAT NOT NULL DEFAULT 0.0,
                        expected_bank FLOAT NOT NULL DEFAULT 0.0,
                        actual_bank FLOAT NOT NULL DEFAULT 0.0,
                        variance_bank FLOAT NOT NULL DEFAULT 0.0,
                        bank_screenshot_b64 TEXT,
                        expected_total FLOAT NOT NULL DEFAULT 0.0,
                        actual_total FLOAT NOT NULL DEFAULT 0.0,
                        variance_total FLOAT NOT NULL DEFAULT 0.0,
                        customer_wallet_total FLOAT NOT NULL DEFAULT 0.0,
                        net_free_cash FLOAT NOT NULL DEFAULT 0.0,
                        admin_adjust_net FLOAT NOT NULL DEFAULT 0.0,
                        pending_deposits_count INTEGER NOT NULL DEFAULT 0,
                        pending_deposits_amount FLOAT NOT NULL DEFAULT 0.0,
                        pending_withdrawals_count INTEGER NOT NULL DEFAULT 0,
                        pending_withdrawals_amount FLOAT NOT NULL DEFAULT 0.0,
                        opex_total FLOAT NOT NULL DEFAULT 0.0,
                        status VARCHAR(20) NOT NULL DEFAULT 'BALANCED',
                        notes TEXT,
                        created_by VARCHAR(100) NOT NULL DEFAULT 'Admin',
                        is_active_baseline BOOLEAN NOT NULL DEFAULT TRUE
                    )""",
                    "CREATE INDEX IF NOT EXISTS ix_cash_recon_reconciled_at ON cash_reconciliation_snapshots (reconciled_at_mmt)",
                    "CREATE INDEX IF NOT EXISTS ix_cash_recon_active_baseline ON cash_reconciliation_snapshots (is_active_baseline)",
                    """CREATE TABLE IF NOT EXISTS owner_cash_movements (
                        id SERIAL PRIMARY KEY,
                        movement_type VARCHAR(30) NOT NULL,
                        category VARCHAR(40),
                        gateway VARCHAR(20) NOT NULL,
                        amount FLOAT NOT NULL,
                        notes TEXT,
                        created_by VARCHAR(100) NOT NULL DEFAULT 'Admin',
                        created_at_mmt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        is_archived BOOLEAN NOT NULL DEFAULT FALSE
                    )""",
                    "CREATE INDEX IF NOT EXISTS ix_owner_cash_mov_created_at ON owner_cash_movements (created_at_mmt)",
                    "CREATE INDEX IF NOT EXISTS ix_owner_cash_mov_archived ON owner_cash_movements (is_archived)",
                    "ALTER TABLE owner_cash_movements ADD COLUMN IF NOT EXISTS category VARCHAR(40)",
                    "CREATE INDEX IF NOT EXISTS ix_owner_cash_mov_category ON owner_cash_movements (category)",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS opex_total FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS opening_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS deposits_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS withdrawals_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS owner_in_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS owner_out_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS expected_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS actual_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS variance_bank FLOAT NOT NULL DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN IF NOT EXISTS bank_screenshot_b64 TEXT",
                ]
                settings_cols_pg = [
                    ("agent_tier1_turnover", "FLOAT DEFAULT 0.0"),
                    ("agent_tier1_commission", "FLOAT DEFAULT 20.0"),
                    ("agent_tier2_turnover", "FLOAT DEFAULT 1000000.0"),
                    ("agent_tier2_commission", "FLOAT DEFAULT 23.0"),
                    ("agent_tier3_turnover", "FLOAT DEFAULT 5000000.0"),
                    ("agent_tier3_commission", "FLOAT DEFAULT 26.0"),
                    ("agent_tier4_turnover", "FLOAT DEFAULT 10000000.0"),
                    ("agent_tier4_commission", "FLOAT DEFAULT 30.0"),
                    ("telegram_finance_group_id", "VARCHAR(100) DEFAULT ''"),
                    ("auto_approve_max_amount", "FLOAT DEFAULT 50000.0"),
                    ("is_withdraw_hours_enabled", "BOOLEAN DEFAULT FALSE"),
                    ("is_2d_enabled", "BOOLEAN DEFAULT TRUE"),
                    ("twod_payout_multiplier", "FLOAT DEFAULT 80.0"),
                    ("twod_commission_rate", "FLOAT DEFAULT 0.0"),
                    ("twod_min_bet", "FLOAT DEFAULT 100.0"),
                    ("twod_max_bet", "FLOAT DEFAULT 50000.0"),
                    ("twod_max_risk_per_number", "FLOAT DEFAULT 100000.0"),
                    ("twod_morning_cutoff", "VARCHAR(20) DEFAULT '11:30 AM'"),
                    ("twod_evening_cutoff", "VARCHAR(20) DEFAULT '04:00 PM'"),
                    ("is_3d_enabled", "BOOLEAN DEFAULT TRUE"),
                    ("threed_straight_payout", "FLOAT DEFAULT 700.0"),
                    ("threed_tote_payout", "FLOAT DEFAULT 10.0"),
                    ("threed_commission_rate", "FLOAT DEFAULT 15.0"),
                    ("threed_min_bet", "FLOAT DEFAULT 100.0"),
                    ("threed_max_bet", "FLOAT DEFAULT 50000.0"),
                    ("threed_max_risk_per_number", "FLOAT DEFAULT 200000.0"),
                    ("threed_draw_cutoff", "VARCHAR(20) DEFAULT '02:30 PM'"),
                    ("is_mini_games_enabled", "BOOLEAN DEFAULT TRUE"),
                    ("minigames_rtp_rate", "FLOAT DEFAULT 95.0"),
                    ("minigames_min_bet", "FLOAT DEFAULT 50.0"),
                    ("minigames_max_bet", "FLOAT DEFAULT 50000.0"),
                ]
                for col_name, col_type in settings_cols_pg:
                    pg_ddls.append(f"ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS {col_name} {col_type}")

                for ddl in pg_ddls:
                    try:
                        ac_conn.execute(text(ddl))
                    except Exception as ddl_ex:
                        print(f"Autocommit DDL note ({ddl[:45]}...): {ddl_ex}")

                # Safely synchronize PostgreSQL primary key sequences
                for seq_tbl in ["lottery_draws", "twod_draws", "threed_draws", "bet_slips", "bet_items", "users", "transactions", "financial_ledger", "mini_game_bets", "mini_game_daily_statements", "cash_reconciliation_snapshots", "owner_cash_movements"]:
                    try:
                        ac_conn.execute(text(f"SELECT setval(pg_get_serial_sequence('{seq_tbl}', 'id'), coalesce(max(id), 1), true) FROM {seq_tbl}"))
                    except Exception:
                        pass
            else:
                sqlite_ddls = [
                    "CREATE TABLE IF NOT EXISTS system_migrations (name VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",
                    "ALTER TABLE bet_items ADD COLUMN edit_logs_json TEXT DEFAULT '[]'",
                    "ALTER TABLE bet_slips ADD COLUMN game_type VARCHAR(10) DEFAULT '4D'",
                    "ALTER TABLE bet_items ADD COLUMN game_type VARCHAR(10) DEFAULT '4D'",
                    "CREATE INDEX IF NOT EXISTS ix_bet_slips_game_draw_status ON bet_slips (game_type, draw_id, status)",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_twod_draws_date_session ON twod_draws (draw_date, session)",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_threed_draws_date ON threed_draws (draw_date)",
                    "ALTER TABLE twod_draws ADD COLUMN IF NOT EXISTS winners_json TEXT DEFAULT '[]'",
                    "ALTER TABLE threed_draws ADD COLUMN IF NOT EXISTS winners_json TEXT DEFAULT '[]'",
                    """CREATE TABLE IF NOT EXISTS cash_reconciliation_snapshots (
                        id SERIAL PRIMARY KEY,
                        period_type VARCHAR(20) NOT NULL DEFAULT 'DAILY',
                        period_start_mmt TIMESTAMP,
                        reconciled_at_mmt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        opening_kpay FLOAT NOT NULL DEFAULT 0.0,
                        deposits_kpay FLOAT NOT NULL DEFAULT 0.0,
                        withdrawals_kpay FLOAT NOT NULL DEFAULT 0.0,
                        owner_in_kpay FLOAT NOT NULL DEFAULT 0.0,
                        owner_out_kpay FLOAT NOT NULL DEFAULT 0.0,
                        expected_kpay FLOAT NOT NULL DEFAULT 0.0,
                        actual_kpay FLOAT NOT NULL DEFAULT 0.0,
                        variance_kpay FLOAT NOT NULL DEFAULT 0.0,
                        kpay_screenshot_b64 TEXT,
                        opening_wave FLOAT NOT NULL DEFAULT 0.0,
                        deposits_wave FLOAT NOT NULL DEFAULT 0.0,
                        withdrawals_wave FLOAT NOT NULL DEFAULT 0.0,
                        owner_in_wave FLOAT NOT NULL DEFAULT 0.0,
                        owner_out_wave FLOAT NOT NULL DEFAULT 0.0,
                        expected_wave FLOAT NOT NULL DEFAULT 0.0,
                        actual_wave FLOAT NOT NULL DEFAULT 0.0,
                        variance_wave FLOAT NOT NULL DEFAULT 0.0,
                        wave_screenshot_b64 TEXT,
                        opening_bank FLOAT NOT NULL DEFAULT 0.0,
                        deposits_bank FLOAT NOT NULL DEFAULT 0.0,
                        withdrawals_bank FLOAT NOT NULL DEFAULT 0.0,
                        owner_in_bank FLOAT NOT NULL DEFAULT 0.0,
                        owner_out_bank FLOAT NOT NULL DEFAULT 0.0,
                        expected_bank FLOAT NOT NULL DEFAULT 0.0,
                        actual_bank FLOAT NOT NULL DEFAULT 0.0,
                        variance_bank FLOAT NOT NULL DEFAULT 0.0,
                        bank_screenshot_b64 TEXT,
                        expected_total FLOAT NOT NULL DEFAULT 0.0,
                        actual_total FLOAT NOT NULL DEFAULT 0.0,
                        variance_total FLOAT NOT NULL DEFAULT 0.0,
                        customer_wallet_total FLOAT NOT NULL DEFAULT 0.0,
                        net_free_cash FLOAT NOT NULL DEFAULT 0.0,
                        admin_adjust_net FLOAT NOT NULL DEFAULT 0.0,
                        pending_deposits_count INTEGER NOT NULL DEFAULT 0,
                        pending_deposits_amount FLOAT NOT NULL DEFAULT 0.0,
                        pending_withdrawals_count INTEGER NOT NULL DEFAULT 0,
                        pending_withdrawals_amount FLOAT NOT NULL DEFAULT 0.0,
                        opex_total FLOAT NOT NULL DEFAULT 0.0,
                        status VARCHAR(20) NOT NULL DEFAULT 'BALANCED',
                        notes TEXT,
                        created_by VARCHAR(100) NOT NULL DEFAULT 'Admin',
                        is_active_baseline BOOLEAN NOT NULL DEFAULT TRUE
                    )""",
                    "CREATE INDEX IF NOT EXISTS ix_cash_recon_reconciled_at ON cash_reconciliation_snapshots (reconciled_at_mmt)",
                    "CREATE INDEX IF NOT EXISTS ix_cash_recon_active_baseline ON cash_reconciliation_snapshots (is_active_baseline)",
                    """CREATE TABLE IF NOT EXISTS owner_cash_movements (
                        id SERIAL PRIMARY KEY,
                        movement_type VARCHAR(30) NOT NULL,
                        category VARCHAR(40),
                        gateway VARCHAR(20) NOT NULL,
                        amount FLOAT NOT NULL,
                        notes TEXT,
                        created_by VARCHAR(100) NOT NULL DEFAULT 'Admin',
                        created_at_mmt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        is_archived BOOLEAN NOT NULL DEFAULT FALSE
                    )""",
                    "CREATE INDEX IF NOT EXISTS ix_owner_cash_mov_created_at ON owner_cash_movements (created_at_mmt)",
                    "CREATE INDEX IF NOT EXISTS ix_owner_cash_mov_archived ON owner_cash_movements (is_archived)",
                    "ALTER TABLE owner_cash_movements ADD COLUMN category VARCHAR(40)",
                    "CREATE INDEX IF NOT EXISTS ix_owner_cash_mov_category ON owner_cash_movements (category)",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN opex_total FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN opening_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN deposits_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN withdrawals_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN owner_in_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN owner_out_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN expected_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN actual_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN variance_bank FLOAT DEFAULT 0.0",
                    "ALTER TABLE cash_reconciliation_snapshots ADD COLUMN bank_screenshot_b64 TEXT",
                    "ALTER TABLE twod_draws ADD COLUMN winners_json TEXT DEFAULT '[]'",
                    "ALTER TABLE threed_draws ADD COLUMN winners_json TEXT DEFAULT '[]'",
                    "ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 0",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_weekly_bonus_user_week ON weekly_bonuses (user_id, week_start_date, week_end_date)",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_deposit_txid ON transactions (transaction_id) WHERE tx_type = 'DEPOSIT' AND status IN ('AUTO_APPROVED', 'COMPLETED', 'MANUAL_REVIEW')",
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_deposit_slip_hash ON transactions (slip_hash) WHERE tx_type = 'DEPOSIT' AND slip_hash IS NOT NULL AND status IN ('AUTO_APPROVED', 'COMPLETED', 'MANUAL_REVIEW')",
                ]
                for ddl in sqlite_ddls:
                    try:
                        ac_conn.execute(text(ddl))
                    except Exception:
                        pass
    except Exception as ddl_ex:
        print(f"Lifespan schema update notice: {ddl_ex}")

    # Auto-migration from SQLite is disabled on normal startup to prevent overwriting production DB.
    # Run manually via CLI or /admin/system/sync-sqlite-to-postgres with force=True when needed.
    # (P0-1 guard)

    try:
        seed_database()
    except Exception as seed_ex:
        print(f"seed_database warning: {seed_ex}")

    try:
        seed_admin_and_system_data()
    except Exception as e:
        print(f"seed_admin_and_system_data warning: {e}")
    
    # Singleton advisory lock for background scheduler + Telegram poller (prevents multi-worker duplication).
    # During rolling/zero-downtime deploys, the new container may start while the old container still holds
    # lock 84729001. A background watcher retries every 15s so the new container promotes itself automatically
    # as soon as the old container exits, preventing scheduler blackout.
    stop_event = threading.Event()
    lock_mutex = threading.Lock()
    bg_state = {"advisory_conn": None, "scheduler_started": False}

    def try_acquire_bg_lock() -> bool:
        if engine.dialect.name != "postgresql":
            return True
        conn = None
        try:
            conn = engine.connect().execution_options(isolation_level="AUTOCOMMIT")
            acquired = bool(conn.execute(text("SELECT pg_try_advisory_lock(84729001)")).scalar())
            if acquired:
                with lock_mutex:
                    bg_state["advisory_conn"] = conn
                return True
            conn.close()
            return False
        except Exception as lock_ex:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
            startup_logger.warning(f"Advisory lock check notice: {lock_ex}")
            return False

    def advisory_lock_keepalive_job():
        if engine.dialect.name != "postgresql" or stop_event.is_set():
            return
        with lock_mutex:
            conn = bg_state.get("advisory_conn")
            if conn is not None:
                try:
                    conn.execute(text("SELECT 1"))
                    return
                except Exception as ping_ex:
                    startup_logger.warning(f"Advisory lock connection dropped, re-acquiring: {ping_ex}")
                    try:
                        conn.close()
                    except Exception:
                        pass
                    bg_state["advisory_conn"] = None

            new_conn = None
            try:
                new_conn = engine.connect().execution_options(isolation_level="AUTOCOMMIT")
                if bool(new_conn.execute(text("SELECT pg_try_advisory_lock(84729001)")).scalar()):
                    bg_state["advisory_conn"] = new_conn
                    startup_logger.info("Re-acquired background scheduler advisory lock 84729001.")
                else:
                    new_conn.close()
            except Exception as re_ex:
                if new_conn is not None:
                    try:
                        new_conn.close()
                    except Exception:
                        pass
                startup_logger.warning(f"Advisory lock keepalive re-acquire failed: {re_ex}")

    def start_background_services():
        with lock_mutex:
            if bg_state["scheduler_started"] or stop_event.is_set():
                return

            # 1. Schedule automated archiving job every night at 02:00 AM MMT
            scheduler.add_job(
                archive_old_records,
                "cron",
                hour=2,
                minute=0,
                id="nightly_archiving_job",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
                misfire_grace_time=3600,
            )

            # 1b. Schedule Mini-Games Weekly Archiving (older than 7 days) and 6-Month Purge
            scheduler.add_job(
                archive_and_prune_minigames,
                "cron",
                day_of_week="sun",
                hour=3,
                minute=0,
                id="weekly_minigames_archiving_job",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
                misfire_grace_time=3600,
            )

            # 2. Unified Tuesday 11:00 AM MMT Weekly Settlement (10% Player Bonus + Weekly Agent Commissions)
            scheduler.add_job(
                run_tuesday_weekly_settlement,
                "cron",
                day_of_week="tue",
                hour=11,
                minute=0,
                id="tuesday_weekly_settlement_pipeline",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
                misfire_grace_time=3600,
            )

            # 3. Schedule Draw Cutoff Reminder at 03:30 PM MMT on Draw Days (Wed, Sat, Sun)
            scheduler.add_job(
                send_cutoff_reminder_job,
                "cron",
                day_of_week="wed,sat,sun",
                hour=15,
                minute=30,
                id="draw_cutoff_reminder_job",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 4. Schedule Singapore Pools Official Results Polling:
            # Runs every 60 seconds on Wed, Sat, Sun between 5:55 PM MMT and 8:30 PM MMT
            scheduler.add_job(
                poll_singapore_pools_job,
                "cron",
                day_of_week="wed,sat,sun",
                hour="17,18,19,20",
                minute="*",
                id="singapore_pools_draw_polling_job",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 5. Heartbeat check every 10 minutes for any delayed or unclosed draws
            scheduler.add_job(
                poll_singapore_pools_job,
                "interval",
                minutes=10,
                id="singapore_pools_background_heartbeat",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 6. Check and notify pending withdrawal reviews immediately on startup, then every 3 minutes
            scheduler.add_job(
                check_and_notify_pending_withdrawals_job,
                "interval",
                minutes=3,
                next_run_time=datetime.now(pytz.timezone(settings.TIMEZONE_MMT)),
                id="pending_withdrawals_telegram_reminder_job",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 7. Thai 2D Live Results Polling & Settlement (Weekdays only, non-overlapping)
            from app.core.twod_service import poll_and_settle_2d_job
            try:
                poll_and_settle_2d_job()
            except Exception as e:
                print(f"Startup 2D settlement notice: {e}")

            scheduler.add_job(
                poll_and_settle_2d_job,
                "cron",
                day_of_week="mon-fri",
                hour="12",
                minute="1,2,3,4,5,6,7,8,9,10",
                id="thai_2d_morning_settlement_cron",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            scheduler.add_job(
                poll_and_settle_2d_job,
                "cron",
                day_of_week="mon-fri",
                hour="16",
                minute="30,31,32,33,34,35,36,37,38,39,40,45",
                id="thai_2d_evening_settlement_cron",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            scheduler.add_job(
                poll_and_settle_2d_job,
                "interval",
                minutes=5,
                id="thai_2d_background_heartbeat",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 8. Thai 3D Live Results Polling & Settlement (1st & 16th of each month, non-overlapping windows)
            from app.core.threed_service import poll_and_settle_3d_job
            try:
                poll_and_settle_3d_job()
            except Exception as e:
                print(f"Startup 3D settlement notice: {e}")

            # Fast-polling every minute during rush window 15:28 - 15:40 MMT on 1st & 16th
            scheduler.add_job(
                poll_and_settle_3d_job,
                "cron",
                day="1,16",
                hour=15,
                minute="28-40",
                id="thai_3d_fast_settlement_cron",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # Secondary polling every 2 minutes AFTER rush window (15:42-15:58 & 16:00-17:30 MMT)
            scheduler.add_job(
                poll_and_settle_3d_job,
                "cron",
                day="1,16",
                hour=15,
                minute="42-58/2",
                id="thai_3d_post_rush_cron",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            scheduler.add_job(
                poll_and_settle_3d_job,
                "cron",
                day="1,16",
                hour="16,17",
                minute="*/2",
                id="thai_3d_settlement_cron",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # General heartbeat every 15 minutes to catch any delayed or rescheduled GLO draws
            scheduler.add_job(
                poll_and_settle_3d_job,
                "interval",
                minutes=15,
                id="thai_3d_background_heartbeat",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 9. Auto-Close Expired 3D & 2D Draws and Advance Next Upcoming Draws
            def auto_close_and_advance_draws_job():
                db = SessionLocal()
                try:
                    from app.api.admin import ensure_threed_draws_exist, ensure_twod_draws_exist
                    ensure_threed_draws_exist(db)
                    ensure_twod_draws_exist(db)
                except Exception as e:
                    print(f"auto_close_and_advance_draws_job notice: {e}")
                finally:
                    db.close()

            try:
                auto_close_and_advance_draws_job()
            except Exception as e:
                print(f"Startup draw cutoff notice: {e}")

            scheduler.add_job(
                auto_close_and_advance_draws_job,
                "interval",
                minutes=5,
                id="auto_close_and_advance_draws_interval",
                replace_existing=True,
                max_instances=1,
                coalesce=True,
            )

            # 10. Idempotent startup catch-up for Tuesday 11:00 AM MMT Weekly Settlement (if Render slept past 11:00 AM Tue)
            try:
                curr_mmt_dt = now_mmt()
                if curr_mmt_dt.weekday() == 1 and curr_mmt_dt.hour >= 11:
                    from app.core.timezone_utils import get_tuesday_settlement_dates
                    from app.models.bonus import WeeklyBonus
                    from app.models.user import AgentCommissionLog
                    pm_str, ps_str, st_str = get_tuesday_settlement_dates(curr_mmt_dt)
                    catchup_db = SessionLocal()
                    try:
                        bonus_done = catchup_db.query(WeeklyBonus).filter(
                            WeeklyBonus.week_start_date == pm_str,
                            WeeklyBonus.week_end_date == ps_str,
                            WeeklyBonus.is_credited == True
                        ).first() is not None
                        comm_done = catchup_db.query(AgentCommissionLog).filter(
                            AgentCommissionLog.settlement_batch.in_([f"SETTLE-{st_str}", f"WITHHELD-{st_str}"])
                        ).first() is not None
                        if not bonus_done or not comm_done:
                            run_tuesday_weekly_settlement(db=catchup_db)
                    finally:
                        catchup_db.close()
            except Exception as catchup_ex:
                startup_logger.warning(f"Tuesday weekly settlement catch-up notice: {catchup_ex}")

            # Keep PostgreSQL advisory lock connection alive across Supabase idle timeouts
            if engine.dialect.name == "postgresql":
                scheduler.add_job(
                    advisory_lock_keepalive_job,
                    "interval",
                    minutes=4,
                    id="pg_advisory_lock_keepalive",
                    replace_existing=True,
                    max_instances=1,
                    coalesce=True,
                )

            if not scheduler.running:
                scheduler.start()
            bg_state["scheduler_started"] = True
            print("APScheduler started: Active schedules:")
            print("  - Nightly 02:00 AM MMT 3-month Data Archiving")
            print("  - Every Tuesday 11:00 AM MMT Weekly Bonus & Agent Commission Settlement")
            print("  - Wed/Sat/Sun 03:30 PM MMT 4:30 PM Cutoff Reminders")
            print("  - Wed/Sat/Sun 06:00 PM MMT Singapore Pools Results Polling")
            print("  - Recurring 3-min Telegram Pending Withdrawal Reminders")

            # Start Telegram Bot Background Listener for Sign Up / Forgot Password OTP
            start_telegram_bot_background()
            print(f"Telegram Bot poller initialized for @{settings.TELEGRAM_BOT_USERNAME}")

    def bg_lock_watcher():
        while not stop_event.is_set():
            if stop_event.wait(15.0):
                break
            if try_acquire_bg_lock():
                startup_logger.info("Acquired background scheduler lock 84729001 after retry; starting APScheduler & catch-up.")
                start_background_services()
                break

    if try_acquire_bg_lock():
        start_background_services()
    else:
        startup_logger.info("Another worker holds background scheduler lock; retry watcher will re-attempt every 15s.")
        watcher_thread = threading.Thread(target=bg_lock_watcher, name="bg-scheduler-lock-watcher", daemon=True)
        watcher_thread.start()
    
    yield
    
    # Shutdown
    stop_event.set()
    with lock_mutex:
        if bg_state["scheduler_started"] and scheduler.running:
            scheduler.shutdown(wait=False)
            bg_state["scheduler_started"] = False
            print("APScheduler cleanly shut down.")
        if bg_state["advisory_conn"] is not None:
            try:
                bg_state["advisory_conn"].execute(text("SELECT pg_advisory_unlock(84729001)"))
            except Exception:
                pass
            finally:
                try:
                    bg_state["advisory_conn"].close()
                except Exception:
                    pass
                bg_state["advisory_conn"] = None

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="Singapore 4D Lottery Agent Platform in Myanmar (MMT UTC+6:30) with 30% Agent Commission & 10% Weekly Bonus",
    lifespan=lifespan
)

# CORS Middleware (Frontend & Mobile App support)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static directory setup
static_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
uploads_dir = os.path.join(static_dir, "uploads")
qr_dir = os.path.join(static_dir, "qr")
releases_dir = os.path.join(static_dir, "releases")
os.makedirs(uploads_dir, exist_ok=True)
os.makedirs(qr_dir, exist_ok=True)
os.makedirs(releases_dir, exist_ok=True)

from fastapi.responses import FileResponse, RedirectResponse, Response

app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.get("/download/apk")
@app.get("/app.apk")
def download_app_apk():
    for apk_path in [
        os.path.join(static_dir, "SG4DMyanmar.apk"),
        os.path.join(releases_dir, "SG4D_Myanmar.apk"),
        os.path.join(releases_dir, "SG4D_Myanmar_V1.0.1.apk"),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "SG4DMyanmar.apk"))
    ]:
        if os.path.exists(apk_path):
            return FileResponse(apk_path, media_type="application/vnd.android.package-archive", filename="SG4D_Myanmar.apk")
    return {"status": "error", "message": "APK is being compiled or not found"}


@app.get("/api/system/db-status")
def get_db_status(admin_user: User = Depends(get_current_admin)):
    from app.database import engine
    from sqlalchemy import text
    info = {"status": "ok"}
    try:
        with engine.connect() as conn:
            conn.execute(text("SET statement_timeout = '5s'"))
            # 1. Active activity
            try:
                act = conn.execute(text("""
                    SELECT pid, usename, state, wait_event_type, wait_event, query 
                    FROM pg_stat_activity 
                    WHERE pid != pg_backend_pid() AND state != 'idle'
                """)).fetchall()
                info["active_processes"] = [
                    {"pid": r[0], "user": r[1], "state": r[2], "wait_type": r[3], "wait_event": r[4], "query": r[5][:100]}
                    for r in act
                ]
            except Exception as e:
                info["active_processes_err"] = str(e)
                
            # 2. Blocked locks
            try:
                locks = conn.execute(text("""
                    SELECT pid, mode, granted FROM pg_locks WHERE pid != pg_backend_pid()
                """)).fetchall()
                info["locks"] = [{"pid": r[0], "mode": r[1], "granted": r[2]} for r in locks]
            except Exception as e:
                info["locks_err"] = str(e)
                
            # 3. User count
            try:
                info["user_count"] = conn.execute(text("SELECT count(*) FROM users")).scalar()
            except Exception as e:
                info["user_count_err"] = str(e)
                
            # 4. Bet count
            try:
                info["bet_count"] = conn.execute(text("SELECT count(*) FROM bet_slips")).scalar()
            except Exception as e:
                info["bet_count_err"] = str(e)
    except Exception as e:
        info["error"] = str(e)
    return info


@app.post("/api/system/clear-locks")
def clear_db_locks(admin_user: User = Depends(get_current_admin)):
    from app.database import engine
    from sqlalchemy import text
    res = []
    try:
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            pids = conn.execute(text("""
                SELECT pid FROM pg_stat_activity 
                WHERE pid != pg_backend_pid() AND datname = current_database()
            """)).fetchall()
            for (p,) in pids:
                try:
                    conn.execute(text(f"SELECT pg_cancel_backend({p})"))
                    res.append(f"Cancelled {p}")
                except Exception as ex:
                    res.append(f"Failed {p}: {ex}")
    except Exception as e:
        return {"error": str(e), "results": res}
    return {"results": res}


# Serve React frontend dist assets directly on FastAPI
frontend_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "dist"))
frontend_assets = os.path.join(frontend_dist, "assets")
frontend_index = os.path.join(frontend_dist, "index.html")

if os.path.exists(frontend_assets):
    app.mount("/assets", StaticFiles(directory=frontend_assets), name="frontend_assets")

@app.get("/logo.png")
def serve_logo():
    for p in [
        os.path.join(frontend_dist, "logo.png"),
        os.path.join(static_dir, "logo.png")
    ]:
        if os.path.exists(p):
            return FileResponse(p, media_type="image/png")
    return {"status": "error", "message": "logo not found"}

@app.get("/favicon.ico")
def serve_favicon():
    for p in [
        os.path.join(frontend_dist, "favicon.ico"),
        os.path.join(frontend_dist, "logo.png"),
        os.path.join(static_dir, "logo.png")
    ]:
        if os.path.exists(p):
            return FileResponse(p, media_type="image/png")
    return {"status": "error", "message": "favicon not found"}

# Legacy view route (Access to original dashboard HTML)
@app.get("/backend/legacy")
def serve_legacy_admin():
    legacy_file = os.path.join(static_dir, "admin_dashboard_backup.html")
    if os.path.exists(legacy_file):
        return FileResponse(legacy_file)
    return FileResponse(os.path.join(static_dir, "admin_dashboard.html"))

# Head route handlers for uptime monitors (UptimeRobot, BetterUptime, Render health check)
@app.head("/")
@app.head("/api/health")
@app.head("/backend")
def uptime_head_check():
    return Response(
        status_code=200,
        headers={"Content-Type": "application/json", "X-Health-Status": "healthy"}
    )

# Backend Admin Web UI Routes (Directly serves the Admin Backend Portal)
@app.api_route("/", methods=["GET", "HEAD"])
@app.api_route("/backend", methods=["GET", "HEAD"])
@app.api_route("/backend/dashboard", methods=["GET", "HEAD"])
@app.api_route("/backend/login", methods=["GET", "HEAD"])
@app.api_route("/backend/{full_path:path}", methods=["GET", "HEAD"])
def serve_backend_admin(full_path: str = ""):
    headers = {
        "Cache-Control": "no-cache, no-store, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0"
    }
    if os.path.exists(frontend_index):
        return FileResponse(frontend_index, headers=headers)
    return FileResponse(os.path.join(static_dir, "admin_dashboard.html"), headers=headers)

@app.api_route("/admin", methods=["GET", "HEAD"])
@app.api_route("/admin/{full_path:path}", methods=["GET", "HEAD"])
def serve_admin(full_path: str = ""):
    headers = {
        "Cache-Control": "no-cache, no-store, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0"
    }
    if os.path.exists(frontend_index):
        return FileResponse(frontend_index, headers=headers)
    return FileResponse(os.path.join(static_dir, "admin_dashboard.html"), headers=headers)



# Include API Routers
app.include_router(auth_router, prefix="/api")
app.include_router(bets_router, prefix="/api")
app.include_router(payments_router, prefix="/api")
app.include_router(lottery_router, prefix="/api")
app.include_router(admin_router, prefix="/api")
app.include_router(notifications_router, prefix="/api")
app.include_router(minigames_router, prefix="/api")
app.include_router(reconciliation_router, prefix="/api")

@app.api_route("/api/health", methods=["GET", "HEAD"])
def health_check():
    current_time = now_mmt()
    return {
        "status": "online",
        "system": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "server_time_mmt": format_mmt(current_time),
        "timezone": settings.TIMEZONE_MMT,
        "utc_offset": "+06:30",
        "agent_commission_rate": "30%",
        "weekly_bonus_rate": "10% (Settled every Tuesday 11:00 AM MMT)",
        "draw_cutoff": "04:30 PM MMT (Wed, Sat, Sun)",
        "betting_limits": f"{settings.MIN_BET_AMOUNT} - {settings.MAX_BET_AMOUNT:,} MMK",
        "gateway_hours": "08:00 AM - 08:00 PM MMT"
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
