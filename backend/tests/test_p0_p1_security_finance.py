import os
import sys
import json
import asyncio
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch, MagicMock

# Ensure isolated temporary SQLite DB BEFORE importing any app modules
_BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

if not os.environ.get("DATABASE_URL") or not os.environ["DATABASE_URL"].startswith("sqlite"):
    _TMP_DB_PATH = os.path.join(tempfile.gettempdir(), f"sg4d_p0p1_test_{os.getpid()}.db")
    os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB_PATH.replace(os.sep, '/')}"
else:
    _TMP_DB_PATH = None

from jose import jwt
from sqlalchemy import text

from app.config import settings
from app.database import Base, engine, SessionLocal
from app.main import app
from app.models.user import User, UserRole
from app.models.lottery import LotteryDraw, DrawStatus, TwoDDraw, ThreeDDraw
from app.models.bet import BetSlip, BetItem, BetSlipStatus
from app.models.transaction import Transaction, TransactionType, TransactionStatus
from app.models.ledger import FinancialLedger, LedgerEntryType
from app.models.bonus import WeeklyBonus
from app.models.settings import SystemSetting
from app.models.reconciliation import CashReconciliationSnapshot, OwnerCashMovement
from app.core.security import hash_password, create_access_token
from app.core.timezone_utils import now_mmt, get_tuesday_settlement_dates
from app.core.db_migrator import auto_migrate_sqlite_to_active_db
from app.seeds.seed_admin_data import seed_admin_and_system_data
from app.core.bonus_engine import calculate_and_distribute_weekly_bonus
from app.core.payment_verifier import verify_and_process_deposit
from app.core.twod_service import fetch_live_twod_from_set_official, _parse_set_official_market_date
from app.core.telegram_bot import run_telegram_bot_poller


def asgi_request(method: str, path: str, body: dict = None, headers: dict = None, query: str = ""):
    """Minimal pure-Python ASGI test client (no httpx/TestClient dependency required)."""
    raw_headers = [(b"host", b"testserver")]
    if headers:
        for k, v in headers.items():
            raw_headers.append((k.lower().encode("latin-1"), str(v).encode("latin-1")))
    body_bytes = b""
    if body is not None:
        body_bytes = json.dumps(body).encode("utf-8")
        raw_headers.append((b"content-type", b"application/json"))
        raw_headers.append((b"content-length", str(len(body_bytes)).encode("latin-1")))

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": query.encode("utf-8"),
        "headers": raw_headers,
        "client": ("127.0.0.1", 50000),
        "server": ("testserver", 80),
    }

    sent = []
    req_delivered = False

    async def receive():
        nonlocal req_delivered
        if not req_delivered:
            req_delivered = True
            return {"type": "http.request", "body": body_bytes, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))

    status_code = 500
    resp_body = b""
    for msg in sent:
        if msg["type"] == "http.response.start":
            status_code = msg["status"]
        elif msg["type"] == "http.response.body":
            resp_body += msg.get("body", b"")

    try:
        parsed = json.loads(resp_body.decode("utf-8")) if resp_body else None
    except Exception:
        parsed = resp_body.decode("utf-8", errors="replace")
    return status_code, parsed


def tearDownModule():
    engine.dispose()
    if _TMP_DB_PATH and os.path.exists(_TMP_DB_PATH):
        try:
            os.remove(_TMP_DB_PATH)
        except Exception:
            pass


class P0P1SecurityFinanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            for ddl in [
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_weekly_bonus_user_week ON weekly_bonuses (user_id, week_start_date, week_end_date)",
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_deposit_txid ON transactions (transaction_id) WHERE tx_type = 'DEPOSIT' AND status IN ('AUTO_APPROVED', 'COMPLETED', 'MANUAL_REVIEW')",
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_deposit_slip_hash ON transactions (slip_hash) WHERE tx_type = 'DEPOSIT' AND slip_hash IS NOT NULL AND status IN ('AUTO_APPROVED', 'COMPLETED', 'MANUAL_REVIEW')",
            ]:
                try:
                    conn.execute(text(ddl))
                except Exception:
                    pass

    def setUp(self):
        self.db = SessionLocal()
        # Clear tables in child-to-parent order for isolated test cases
        for tbl in [
            "agent_commission_logs", "agent_level_logs", "bet_edit_logs",
            "bet_items", "bet_slips", "weekly_bonuses", "transactions",
            "financial_ledger", "daily_ledger_summaries", "notifications",
            "cash_reconciliation_snapshots", "owner_cash_movements",
            "lottery_draws", "twod_draws", "threed_draws", "system_settings", "users"
        ]:
            try:
                self.db.execute(text(f"DELETE FROM {tbl}"))
            except Exception:
                self.db.rollback()
        self.db.commit()

        self.admin = User(
            username="chiefadmin",
            nickname="Chief",
            phone="09900000001",
            full_name="Chief Admin",
            hashed_password=hash_password("StrongPass1!"),
            role=UserRole.ADMIN,
            balance=0.0,
            is_active=True,
            is_suspended=False,
        )
        self.agent = User(
            username="agent1",
            nickname="Agent One",
            phone="09700000002",
            full_name="Agent One",
            hashed_password=hash_password("AgentPass1!"),
            role=UserRole.AGENT,
            agent_code="AGT1001",
            balance=25000.0,
            is_active=True,
            is_suspended=False,
        )
        self.player = User(
            username="player1",
            nickname="Player One",
            phone="09800000003",
            full_name="Player One",
            hashed_password=hash_password("PlayerPass1!"),
            role=UserRole.USER,
            balance=100000.0,
            is_active=True,
            is_suspended=False,
        )
        self.cs = User(
            username="cs1_test",
            nickname="CS One",
            phone="09790009999",
            full_name="CS One",
            hashed_password=hash_password("CsPass1!"),
            role=UserRole.CUSTOMER_SERVICE,
            balance=0.0,
            is_active=True,
            is_suspended=False,
        )
        self.db.add_all([self.admin, self.agent, self.player, self.cs])
        self.db.add(SystemSetting(
            kpay_phone="09111222333",
            kpay_name="Prod KPay",
            wave_phone="09444555666",
            wave_name="Prod Wave",
            twod_max_risk_per_number=5000.0,
            threed_max_risk_per_number=5000.0,
            max_amount_per_number=5000.0,
        ))
        self.db.commit()
        for u in (self.admin, self.agent, self.player, self.cs):
            self.db.refresh(u)

        self.admin_token = create_access_token(self.admin.id, token_version=self.admin.token_version)
        self.player_token = create_access_token(self.player.id, token_version=self.player.token_version)

    def tearDown(self):
        self.db.close()

    def test_p0_1_auto_migrator_refuses_implicit_run(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("ALLOW_SQLITE_AUTO_MIGRATE", None)
            res = auto_migrate_sqlite_to_active_db(engine, force=False)
            self.assertFalse(res["success"])
            self.assertIn("Auto-migration skipped", res["errors"][0])
            # Existing users remain untouched
            self.assertEqual(self.db.query(User).count(), 4)

    def test_p0_2_seeder_does_not_overwrite_existing_staff_or_settings(self):
        existing_staff = User(
            username="mglikko",
            nickname="CustomAdminNick",
            phone="09790000016",
            full_name="Custom Admin",
            hashed_password=hash_password("admin123"),
            role=UserRole.USER,  # Demoted manually
            is_suspended=True,   # Suspended manually
            is_active=True,
        )
        self.db.add(existing_staff)
        self.db.commit()

        seed_admin_and_system_data()
        self.db.expire_all()

        reloaded_staff = self.db.query(User).filter(User.username == "mglikko").first()
        self.assertEqual(reloaded_staff.role, UserRole.USER)
        self.assertTrue(reloaded_staff.is_suspended)
        self.assertEqual(reloaded_staff.nickname, "CustomAdminNick")

        setting = self.db.query(SystemSetting).first()
        self.assertEqual(setting.kpay_phone, "09111222333")
        self.assertEqual(setting.wave_name, "Prod Wave")

    def test_p0_3_p0_4_void_3d_refund_idempotent_and_uses_refund_type(self):
        draw = ThreeDDraw(draw_date="2026-12-16", status="CLOSED")
        self.db.add(draw)
        self.db.flush()

        slip = BetSlip(
            slip_code="SLIP-3D-TEST-001",
            game_type="3D",
            user_id=self.player.id,
            draw_id=draw.id,
            total_stake=2000.0,
            status=BetSlipStatus.PENDING,
        )
        self.db.add(slip)
        self.db.flush()
        self.db.add(BetItem(
            slip_id=slip.id,
            game_type="3D",
            number="123",
            bet_type="STRAIGHT",
            big_amount=2000.0,
            item_stake=2000.0,
        ))
        self.db.commit()

        hdrs = {"Authorization": f"Bearer {self.admin_token}"}
        code1, body1 = asgi_request("POST", f"/api/admin/3d/bets/{slip.id}/void-and-refund", headers=hdrs)
        self.assertEqual(code1, 200, body1)
        self.assertEqual(body1["refund_amount"], 2000.0)

        # Second call must fail cleanly and NOT double-refund
        code2, _ = asgi_request("POST", f"/api/admin/3d/bets/{slip.id}/void-and-refund", headers=hdrs)
        self.assertEqual(code2, 400)

        self.db.expire_all()
        p = self.db.query(User).filter(User.id == self.player.id).first()
        self.assertEqual(p.balance, 102000.0)

        tx = self.db.query(Transaction).filter(Transaction.transaction_id == "REFUND-SLIP-3D-TEST-001").first()
        self.assertEqual(tx.tx_type, TransactionType.REFUND)
        fl = self.db.query(FinancialLedger).filter(FinancialLedger.reference_id == "SLIP-3D-TEST-001").first()
        self.assertEqual(fl.entry_type, LedgerEntryType.REFUND)

    def test_p0_3_weekly_bonus_prevents_double_credit(self):
        curr = now_mmt()
        prev_mon_str, prev_sun_str, _ = get_tuesday_settlement_dates(curr)
        mon_dt = datetime.strptime(prev_mon_str, "%Y-%m-%d")
        for idx, offset in enumerate((2, 5, 6)):
            d_str = (mon_dt + timedelta(days=offset)).strftime("%Y-%m-%d")
            d = LotteryDraw(draw_number=f"549{idx}/26", draw_date=d_str, status=DrawStatus.SETTLED)
            self.db.add(d)
            self.db.flush()
            self.db.add(BetSlip(
                slip_code=f"SLIP-WB-{idx}",
                game_type="4D",
                user_id=self.player.id,
                draw_id=d.id,
                total_stake=10000.0,
                status=BetSlipStatus.LOST,
            ))
        self.db.commit()

        res1 = calculate_and_distribute_weekly_bonus(db=self.db)
        self.assertEqual(res1["status"], "success")
        self.assertEqual(res1["total_bonus_distributed"], 3000.0)

        res2 = calculate_and_distribute_weekly_bonus(db=self.db)
        self.assertEqual(res2["status"], "already_processed")
        self.assertEqual(self.db.query(WeeklyBonus).count(), 1)

    def test_p1_1_jwt_revocation_on_password_change_and_suspend(self):
        # 1. Malformed non-int sub returns 401
        bad_tok = jwt.encode(
            {"exp": datetime.now(timezone.utc) + timedelta(hours=1), "sub": "not-an-int", "tv": 0},
            settings.SECRET_KEY,
            algorithm=settings.ALGORITHM,
        )
        code, _ = asgi_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {bad_tok}"})
        self.assertEqual(code, 401)

        # 2. Password change revokes old token
        code_ok, _ = asgi_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {self.player_token}"})
        self.assertEqual(code_ok, 200)

        code_chg, _ = asgi_request(
            "POST",
            "/api/auth/change-password",
            body={"current_password": "PlayerPass1!", "new_password": "NewPlayerPass1!"},
            headers={"Authorization": f"Bearer {self.player_token}"},
        )
        self.assertEqual(code_chg, 200)

        code_revoked, _ = asgi_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {self.player_token}"})
        self.assertEqual(code_revoked, 401)

        # 3. Re-login issues fresh token with incremented tv; suspending invalidates it
        code_login, login_body = asgi_request(
            "POST",
            "/api/auth/login",
            body={"identifier": self.player.phone, "password": "NewPlayerPass1!"},
        )
        self.assertEqual(code_login, 200)
        fresh_tok = login_body["access_token"]

        code_susp, _ = asgi_request(
            "POST",
            f"/api/admin/members/app-users/{self.player.id}/toggle-status",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertEqual(code_susp, 200)

        code_after_susp, _ = asgi_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {fresh_tok}"})
        self.assertEqual(code_after_susp, 401)

    def test_p1_2_login_rate_limit_and_otp_role_restriction(self):
        # Staff / Agent / Admin OTP password reset must be rejected with 403
        for u in (self.admin, self.agent, self.cs):
            c_otp, _ = asgi_request(
                "POST",
                "/api/auth/telegram/request-otp",
                body={"phone": u.phone, "purpose": "reset_password"},
            )
            self.assertEqual(c_otp, 403)

        # Login brute-force triggers 429 after 10 failures
        for _ in range(10):
            c_fail, _ = asgi_request(
                "POST",
                "/api/auth/login",
                body={"identifier": "rate_limit_user", "password": "WrongPassword!"},
            )
            self.assertEqual(c_fail, 401)
        c_blocked, _ = asgi_request(
            "POST",
            "/api/auth/login",
            body={"identifier": "rate_limit_user", "password": "WrongPassword!"},
        )
        self.assertEqual(c_blocked, 429)

    def test_p1_4_duplicate_deposit_db_unique_guard(self):
        ts_str = now_mmt().strftime("%Y-%m-%d %H:%M:%S")
        res1 = verify_and_process_deposit(
            db=self.db,
            user=self.player,
            gateway="kpay",
            transaction_id="20261215999001",
            receiver_id="09111222333",
            amount=10000.0,
            raw_timestamp=ts_str,
        )
        self.assertEqual(res1["status"], TransactionStatus.MANUAL_REVIEW)

        res2 = verify_and_process_deposit(
            db=self.db,
            user=self.player,
            gateway="kpay",
            transaction_id="20261215999001",
            receiver_id="09111222333",
            amount=10000.0,
            raw_timestamp=ts_str,
        )
        self.assertFalse(res2["success"])
        self.assertEqual(res2["status"], TransactionStatus.REJECTED)

    def test_p1_5_edit_2d_3d_bet_number_guards(self):
        d4 = LotteryDraw(draw_number="5499/26", draw_date="2026-12-20", status=DrawStatus.OPEN)
        d3 = ThreeDDraw(draw_date="2026-12-16", status="OPEN", closed_numbers_json=json.dumps(["999"]))
        self.db.add_all([d4, d3])
        self.db.flush()

        s4 = BetSlip(slip_code="SLIP-4D-1", game_type="4D", user_id=self.player.id, draw_id=d4.id, total_stake=100.0)
        s3 = BetSlip(slip_code="SLIP-3D-1", game_type="3D", user_id=self.player.id, draw_id=d3.id, total_stake=600.0)
        self.db.add_all([s4, s3])
        self.db.flush()

        bi4 = BetItem(slip_id=s4.id, game_type="4D", number="1234", bet_type="ordinary", big_amount=100.0, item_stake=100.0)
        bi3_r = BetItem(
            slip_id=s3.id,
            game_type="3D",
            number="123",
            bet_type="R",
            big_amount=100.0,
            combination_count=6,
            combinations_json=json.dumps(["123", "132", "213", "231", "312", "321"]),
            item_stake=600.0,
        )
        self.db.add_all([bi4, bi3_r])
        self.db.commit()

        hdrs = {"Authorization": f"Bearer {self.admin_token}"}
        # Cross-game guard: 4D item cannot be edited via 2D endpoint
        c_cross, _ = asgi_request("PUT", f"/api/admin/2d/bets/{bi4.id}/edit-number", body={"new_number": "12"}, headers=hdrs)
        self.assertEqual(c_cross, 404)

        # 3D R item cannot change permutation count (6 -> 3)
        c_perm, _ = asgi_request("PUT", f"/api/admin/3d/bets/{bi3_r.id}/edit-number", body={"new_number": "112"}, headers=hdrs)
        self.assertEqual(c_perm, 400)

        # 3D R item valid 6-way edit works
        c_ok, _ = asgi_request("PUT", f"/api/admin/3d/bets/{bi3_r.id}/edit-number", body={"new_number": "456"}, headers=hdrs)
        self.assertEqual(c_ok, 200)

    def test_p1_6_reconciliation_and_pnl_math(self):
        hdrs = {"Authorization": f"Bearer {self.admin_token}"}
        # Seed a pending staging transaction before baseline reset
        staging_tx = Transaction(
            user_id=self.player.id,
            tx_type=TransactionType.DEPOSIT,
            gateway="kpay",
            transaction_id="STAGING-PEND-1",
            receiver_id="09111222333",
            amount=5000.0,
            tx_timestamp_mmt=now_mmt(),
            submission_timestamp_mmt=now_mmt(),
            status=TransactionStatus.MANUAL_REVIEW,
        )
        self.db.add(staging_tx)
        self.db.commit()

        # Opening baseline with reset_staging=True
        c_open, b_open = asgi_request(
            "POST",
            "/api/admin/reconciliation/opening",
            body={"actual_kpay": 100000.0, "actual_wave": 50000.0, "actual_bank": 200000.0, "reset_staging": True, "send_telegram": False},
            headers=hdrs,
        )
        self.assertEqual(c_open, 200, b_open)
        # customer_wallet_total must include player (100,000) + agent (25,000) = 125,000
        self.assertEqual(b_open["snapshot"]["customer_wallet_total"], 125000.0)
        self.assertEqual(b_open["snapshot"]["pending_deposits_count"], 0)

        # Log cash_bank EXPENSE_OUT and verify expected_bank decreases
        c_mv, _ = asgi_request(
            "POST",
            "/api/admin/reconciliation/movements",
            body={"movement_type": "EXPENSE_OUT", "category": "SERVER_TECH", "gateway": "cash_bank", "amount": 10000.0, "notes": "Cloud"},
            headers=hdrs,
        )
        self.assertEqual(c_mv, 200)

        c_live, b_live = asgi_request("GET", "/api/admin/reconciliation/live", headers=hdrs)
        self.assertEqual(c_live, 200)
        self.assertEqual(b_live["live"]["owner_out_bank"], 10000.0)
        self.assertEqual(b_live["live"]["expected_bank"], 190000.0)
        self.assertEqual(b_live["live"]["expected_total"], 340000.0)

        # Financial overview subtracts OPEX & reports/financial excludes VOID slips
        d3 = ThreeDDraw(draw_date="2026-12-16", status="OPEN")
        self.db.add(d3)
        self.db.flush()
        self.db.add(BetSlip(slip_code="SLIP-OK", game_type="3D", user_id=self.player.id, draw_id=d3.id, total_stake=5000.0, status=BetSlipStatus.PENDING))
        self.db.add(BetSlip(slip_code="SLIP-VOID", game_type="3D", user_id=self.player.id, draw_id=d3.id, total_stake=9000.0, status=BetSlipStatus.VOID))
        self.db.commit()

        c_ov, b_ov = asgi_request("GET", "/api/admin/financial-overview", headers=hdrs)
        self.assertEqual(c_ov, 200)
        self.assertEqual(b_ov["total_bets_all_time"], 5000.0)
        self.assertEqual(b_ov["total_opex_all_time"], 10000.0)
        self.assertEqual(b_ov["total_net_profit"], -5000.0)

        c_rep, b_rep = asgi_request("GET", "/api/admin/reports/financial", headers=hdrs)
        self.assertEqual(c_rep, 200)
        self.assertEqual(b_rep["sub_total"]["four_d_bet"], 5000.0)

    def test_p1_7_p1_8_set_date_guard_and_empty_telegram_token(self):
        yesterday = (now_mmt().date() - timedelta(days=1)).strftime("%d %b %Y")
        stale_html = f"<html><body>As of {yesterday}<table><tr><td>SET</td><td>1,400.12</td><td>+1</td><td>+0.1%</td><td>45,003.00</td></tr></table></body></html>"
        mock_resp = MagicMock(status_code=200, text=stale_html)
        with patch("app.core.twod_service.requests.get", return_value=mock_resp):
            self.assertIsNone(fetch_live_twod_from_set_official(require_today=True))
            self.assertIsNotNone(fetch_live_twod_from_set_official(require_today=False))

        self.assertIsNotNone(_parse_set_official_market_date(f"Last Update {yesterday}"))

        # Empty TELEGRAM_BOT_TOKEN exits run_telegram_bot_poller cleanly without network calls
        with patch.object(settings, "TELEGRAM_BOT_TOKEN", ""):
            with patch("app.core.telegram_bot.requests.get") as mock_tg:
                run_telegram_bot_poller()
                mock_tg.assert_not_called()


if __name__ == "__main__":
    unittest.main()
