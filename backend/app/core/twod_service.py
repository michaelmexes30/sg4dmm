import re
import time
import json
import logging
import threading
import requests
from datetime import datetime, timedelta
from typing import Optional, Tuple, Dict, Any
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.lottery import TwoDDraw
from app.models.bet import BetSlip, BetSlipStatus
from app.models.user import User, Notification
from app.models.settings import SystemSetting
from app.models.transaction import Transaction, TransactionType, TransactionStatus
from app.models.ledger import FinancialLedger, LedgerEntryType, DailyLedgerSummary
from app.core.timezone_utils import now_mmt

logger = logging.getLogger("twod_service")
logger.setLevel(logging.INFO)

THAISTOCK2D_API_URL = "https://api.thaistock2d.com/live"
THAISTOCK2D_HISTORY_URL = "https://api.thaistock2d.com/2d_result"
SHWELUCKY_HOME_URL = "https://shwelucky.com/"
SHWELUCKY_LIVE_URL = "https://shwelucky.com/en/2d/live/results"
SHWELUCKY_LIVE_FALLBACK_URL = "https://shwelucky.com/en/2d/live/newapiupdate"
SET_OFFICIAL_URL = "https://www.set.or.th/en/home"
SHWELUCKY_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://shwelucky.com/",
}

_SHWELUCKY_SESSION = requests.Session()
_SHWELUCKY_SESSION.headers.update(SHWELUCKY_HEADERS)
_SHWELUCKY_SESSION_LOCK = threading.Lock()
_LIVE_TICKER_LOCK = threading.Lock()
_LIVE_FETCH_LOCK = threading.Lock()
_LIVE_TICKER_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}


def _shwelucky_get_json(url: str, timeout: int = 6) -> Optional[Dict[str, Any]]:
    """Fetch JSON from a ShweLucky live endpoint with Referer, AJAX headers, and 403 cookie priming."""
    req_headers = {
        "Referer": SHWELUCKY_HOME_URL,
        "X-Requested-With": "XMLHttpRequest",
        "Accept": "application/json, text/javascript, */*; q=0.01",
    }
    proxies = {"http": None, "https": None}
    with _SHWELUCKY_SESSION_LOCK:
        try:
            resp = _SHWELUCKY_SESSION.get(url, headers=req_headers, proxies=proxies, timeout=timeout)
            if resp.status_code == 403:
                _SHWELUCKY_SESSION.get(SHWELUCKY_HOME_URL, proxies=proxies, timeout=timeout)
                resp = _SHWELUCKY_SESSION.get(url, headers=req_headers, proxies=proxies, timeout=timeout)
            if resp.status_code == 200:
                payload = resp.json()
                return payload if isinstance(payload, dict) else None
        except Exception as e:
            logger.debug(f"ShweLucky JSON fetch note ({url}): {e}")
    return None

def _parse_set_official_market_date(page_text: str):
    """Extracts the trading/market date displayed on set.or.th/en/home if present."""
    if not page_text:
        return None
    # Prioritize text near "As of" / "Last Update" / "Data as of"
    ctx_match = re.search(r'(?:As\s+of|Last\s+Update|Updated)\s*[:\-]?\s*([^\n|]{4,40})', page_text, re.IGNORECASE)
    search_targets = [ctx_match.group(1), page_text] if ctx_match else [page_text]
    for txt in search_targets:
        # e.g. 14 Oct 2026 or 14 October 2026
        m1 = re.search(r'\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})\b', txt)
        if m1:
            for fmt in ("%d %b %Y", "%d %B %Y"):
                try:
                    return datetime.strptime(f"{m1.group(1)} {m1.group(2)} {m1.group(3)}", fmt).date()
                except ValueError:
                    pass
        # e.g. Oct 14, 2026
        m2 = re.search(r'\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(20\d{2})\b', txt)
        if m2:
            for fmt in ("%b %d %Y", "%B %d %Y"):
                try:
                    return datetime.strptime(f"{m2.group(1)} {m2.group(2)} {m2.group(3)}", fmt).date()
                except ValueError:
                    pass
        # e.g. 2026-10-14
        m3 = re.search(r'\b(20\d{2})-(\d{2})-(\d{2})\b', txt)
        if m3:
            try:
                return datetime(int(m3.group(1)), int(m3.group(2)), int(m3.group(3))).date()
            except ValueError:
                pass
        # e.g. 14/10/2026
        m4 = re.search(r'\b(\d{1,2})/(\d{1,2})/(20\d{2})\b', txt)
        if m4:
            try:
                return datetime(int(m4.group(3)), int(m4.group(2)), int(m4.group(1))).date()
            except ValueError:
                pass
    return None


def fetch_live_twod_from_set_official(require_today: bool = False) -> Optional[Dict[str, str]]:
    """
    Scrapes official Thai Stock Exchange directly from https://set.or.th/en/home.
    Extracts the SET Index and Market Value, then calculates the Myanmar 2D winning number:
      - 1st digit (Tens): Last digit of SET Index decimal (e.g. 1,553.99 -> 9)
      - 2nd digit (Units): Last digit of Market Value integer part (e.g. 41,021.10 -> 1)
      - Result: "91"
    When require_today=True, verifies that the market date on set.or.th matches today (prevents
    settling a Thai market holiday using the previous trading day's closing index).
    """
    try:
        from bs4 import BeautifulSoup
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9'
        }
        resp = requests.get(SET_OFFICIAL_URL, headers=headers, timeout=8)
        if resp.status_code == 200:
            soup = BeautifulSoup(resp.text, "html.parser")
            if require_today:
                market_date = _parse_set_official_market_date(soup.get_text(" ", strip=True))
                today_mmt = now_mmt().date()
                if market_date is None or market_date != today_mmt:
                    logger.warning(
                        f"set.or.th market date ({market_date}) does not match today ({today_mmt}); skipping settlement fallback."
                    )
                    return None
            for row in soup.find_all("tr"):
                parts = row.get_text(" ", strip=True).split()
                if len(parts) >= 5 and parts[0] == "SET":
                    set_idx = parts[1]  # e.g. "1,553.99"
                    val = parts[-1]     # e.g. "41,021.10"
                    if "." in set_idx and "." in val:
                        d1 = set_idx.split(".")[-1][-1]
                        val_int = val.split(".")[0].replace(",", "")
                        d2 = val_int[-1]
                        twod = f"{d1}{d2}"
                        logger.info(f"Fetched official 2D from set.or.th: SET={set_idx}, Value={val} -> 2D={twod}")
                        return {
                            "twod": twod,
                            "set_index": set_idx,
                            "set_value": val,
                            "source": "set.or.th (Official)"
                        }
    except Exception as e:
        logger.warning(f"Error fetching from set.or.th: {e}")
    return None

def _verify_set_digits(
    twod: str,
    set_index: Optional[str],
    set_value: Optional[str],
) -> Tuple[Optional[str], Optional[str]]:
    """
    Ensure SET Index decimal last digit matches twod[0] and SET Value integer last digit matches twod[1].
    Drops mismatched display metadata while preserving the authoritative 2D winning number.
    """
    clean_twod = str(twod or "").strip().zfill(2)
    if len(clean_twod) != 2 or not clean_twod.isdigit():
        return None, None

    valid_set: Optional[str] = None
    if set_index:
        s_txt = str(set_index).strip()
        if "." in s_txt and s_txt.split(".")[-1][-1:] == clean_twod[0]:
            valid_set = s_txt

    valid_val: Optional[str] = None
    if set_value:
        v_txt = str(set_value).strip()
        if "." in v_txt:
            int_part = v_txt.split(".")[0].replace(",", "").strip()
            if int_part and int_part[-1:] == clean_twod[1]:
                valid_val = v_txt

    return valid_set, valid_val


def _enrich_set_metadata_for_draw(
    draw_date: str,
    session_type: str,
    twod: str,
) -> Tuple[Optional[str], Optional[str]]:
    """
    Best-effort display metadata lookup (SET Index & SET Value) for a known 2D result.
    Never blocks or alters the authoritative winning number.
    """
    set_idx: Optional[str] = None
    set_val: Optional[str] = None
    proxies = {"http": None, "https": None}
    target_time = "12:01:00" if session_type == "morning" else "16:30:00"

    try:
        resp = requests.get(THAISTOCK2D_HISTORY_URL, proxies=proxies, timeout=5)
        if resp.status_code == 200:
            hist = resp.json() or []
            for d_item in hist:
                if d_item.get("date") == draw_date:
                    for child in d_item.get("child", []):
                        if child.get("time") == target_time:
                            set_idx, set_val = _verify_set_digits(
                                twod, child.get("set"), child.get("value")
                            )
                            break
                    break
    except Exception as e:
        logger.debug(f"Metadata lookup from ThaiStock2D skipped for {draw_date} {session_type}: {e}")

    if (set_idx is None or set_val is None) and draw_date == now_mmt().strftime("%Y-%m-%d"):
        try:
            payload = _shwelucky_get_json(SHWELUCKY_LIVE_URL, timeout=5)
            if payload:
                live_set, live_val = _verify_set_digits(twod, payload.get("set"), payload.get("val"))
                if set_idx is None:
                    set_idx = live_set
                if set_val is None:
                    set_val = live_val
        except Exception as e:
            logger.debug(f"Live metadata lookup from ShweLucky skipped for {draw_date} {session_type}: {e}")

    return set_idx, set_val


def fetch_twod_history_from_shwelucky() -> Optional[Dict[str, Dict[str, str]]]:
    """
    Scrapes official 2D results history table from https://shwelucky.com/.
    Returns mapping { 'YYYY-MM-DD': {'morning': 'XX', 'evening': 'YY'} }, or None if unreachable/invalid.
    """
    try:
        from bs4 import BeautifulSoup
        proxies = {"http": None, "https": None}
        resp = requests.get(SHWELUCKY_HOME_URL, headers=SHWELUCKY_HEADERS, proxies=proxies, timeout=10)
        if resp.status_code != 200:
            logger.warning(f"ShweLucky returned HTTP {resp.status_code}")
            return None

        soup = BeautifulSoup(resp.text, "html.parser")
        table = soup.find("table", class_="frontend_history")
        if table is None:
            for tbl in soup.find_all("table"):
                if any("2D Results History" in th.get_text(" ", strip=True) for th in tbl.find_all("th")):
                    table = tbl
                    break

        if table is None:
            logger.warning("ShweLucky 2D Results History table not found.")
            return None

        history: Dict[str, Dict[str, str]] = {}
        in_2d_section = False

        for tr in table.find_all("tr"):
            ths = tr.find_all("th")
            if ths:
                header_text = " ".join(th.get_text(" ", strip=True) for th in ths)
                if "2D Results History" in header_text:
                    in_2d_section = True
                    continue
                if in_2d_section:
                    break
                continue

            if not in_2d_section:
                continue

            tds = tr.find_all("td")
            if len(tds) < 2:
                continue

            date_text = tds[0].get_text(" ", strip=True)
            m_date = re.search(r"(\d{2})-(\d{2})-(\d{4})", date_text)
            if not m_date:
                continue
            iso_date = f"{m_date.group(3)}-{m_date.group(2)}-{m_date.group(1)}"

            day_results: Dict[str, str] = {}
            for td in tds[1:]:
                title_attr = str(td.get("title") or "").strip().upper()
                cell_text = td.get_text(" ", strip=True)
                cell_upper = cell_text.upper()

                session_key: Optional[str] = None
                if title_attr == "M" or "(AM)" in cell_upper:
                    session_key = "morning"
                elif title_attr == "E" or "(PM)" in cell_upper:
                    session_key = "evening"

                if not session_key:
                    continue

                m_num = re.search(r"\b(\d{2})\b", cell_text)
                if m_num:
                    twod = m_num.group(1)
                    if twod.isdigit() and len(twod) == 2:
                        day_results[session_key] = twod

            if day_results:
                history[iso_date] = day_results

        return history if history else None
    except Exception as e:
        logger.warning(f"Error fetching 2D history from ShweLucky: {e}")
        return None


def fetch_live_twod_from_shwelucky(session_type: str = "evening", is_settlement: bool = False) -> Optional[Dict[str, Any]]:
    """
    Primary official Myanmar 2D result source (ShweLucky).
    Uses the official '2D Results History' table on https://shwelucky.com/ for finalized draws,
    and falls back to live JSON endpoints only when is_settlement=False.
    """
    history = fetch_twod_history_from_shwelucky()
    today_str = now_mmt().strftime("%Y-%m-%d")

    if history is not None:
        day_entry = history.get(today_str, {})
        if session_type in day_entry:
            twod = day_entry[session_type]
            set_idx, set_val = _enrich_set_metadata_for_draw(today_str, session_type, twod)
            return {
                "twod": twod,
                "set_index": set_idx,
                "set_value": set_val,
                "source": "ShweLucky (Official)",
            }
        if is_settlement:
            return {"unfinalized": True, "source": "ShweLucky (Unfinalized)"}

    if is_settlement:
        return None

    for ep in (SHWELUCKY_LIVE_URL, SHWELUCKY_LIVE_FALLBACK_URL):
        try:
            payload = _shwelucky_get_json(ep, timeout=6)
            if not payload:
                continue
            raw_num = payload.get("result") if payload.get("result") is not None else payload.get("no")
            twod = str(raw_num or "").strip().zfill(2)
            set_idx = str(payload.get("set") or "").strip() or None
            val = str(payload.get("val") or "").strip() or None
            if twod.isdigit() and len(twod) == 2 and (set_idx not in ("0.00", "--", None)):
                return {
                    "twod": twod,
                    "set_index": set_idx,
                    "set_value": val,
                    "source": "ShweLucky (Live)",
                }
        except Exception as e:
            logger.warning(f"Error fetching ShweLucky live endpoint ({ep}): {e}")

    return None


def fetch_live_twod_from_api(session_type: str = "evening", is_settlement: bool = False) -> Optional[Dict[str, str]]:
    """
    Secondary fallback resolver using ThaiStock2D live API.
    Handles official closing results array (12:01:00 / 12:00:00 / 16:30:00).
    When is_settlement=True, verifies today's stock_date and settlement grace window (12:02 / 16:32)
    so fluctuating premature ticks are never locked in.
    """
    try:
        proxies = {"http": None, "https": None}
        resp = requests.get(THAISTOCK2D_API_URL, proxies=proxies, timeout=8)
        if resp.status_code == 200:
            data = resp.json()
            holiday = data.get("holiday")
            if holiday and str(holiday.get("status", "0")) == "1":
                logger.info(f"Thai Stock Exchange is closed today for holiday: {holiday.get('name')}")
                return {
                    "holiday": True,
                    "holiday_name": str(holiday.get("name") or "Thai Market Holiday"),
                    "source": "ThaiStock2D API (Holiday)"
                }

            curr = now_mmt()
            today_str = curr.strftime("%Y-%m-%d")
            past_settle_grace = (
                (curr.hour > 12 or (curr.hour == 12 and curr.minute >= 2))
                if session_type == "morning"
                else (curr.hour > 16 or (curr.hour == 16 and curr.minute >= 32))
            )

            results = data.get("result", [])
            target_times = ["12:01:00", "12:00:00"] if session_type == "morning" else ["16:30:00"]
            for r in results:
                if r.get("open_time") in target_times:
                    stock_date = str(r.get("stock_date") or "").strip()
                    if is_settlement and stock_date and stock_date != today_str:
                        continue
                    if is_settlement and not past_settle_grace:
                        continue
                    twod = str(r.get("twod", "")).strip().zfill(2)
                    set_idx = str(r.get("set", "")).strip()
                    val = str(r.get("value", "")).strip()
                    # '00' is completely valid! Only reject missing/blank/placeholder symbols ('--', '')
                    if twod and twod not in ["--", ""] and twod.isdigit() and len(twod) == 2 and set_idx not in ["0.00", "--", ""]:
                        return {
                            "twod": twod,
                            "set_index": set_idx,
                            "set_value": val,
                            "source": "ThaiStock2D API (Result)"
                        }

            # If settling and API is reachable (non-holiday) but closing tick is not finalized yet,
            # return an explicit unfinalized marker so caller does NOT prematurely settle using set.or.th!
            if is_settlement:
                return {"unfinalized": True, "source": "ThaiStock2D API (Unfinalized)"}

            # For real-time UI monitoring during active trading hours, live field is used
            live = data.get("live", {})
            if live:
                live_twod = str(live.get("twod", "")).strip().zfill(2)
                live_set = str(live.get("set", "")).strip()
                live_val = str(live.get("value", "")).strip()
                if live_twod and live_twod not in ["--", ""] and live_twod.isdigit() and len(live_twod) == 2 and live_set not in ["0.00", "--", ""]:
                    return {
                        "twod": live_twod,
                        "set_index": live_set,
                        "set_value": live_val,
                        "source": "ThaiStock2D API (Live)"
                    }
    except Exception as e:
        logger.warning(f"Error fetching from ThaiStock2D API: {e}")
    return None

def get_live_twod_result(session_type: str = "morning", is_settlement: bool = False) -> Optional[Dict[str, str]]:
    """
    Multi-source resolver for Myanmar 2D result:
    1. Primary: ShweLucky official 2D results history / live feed (https://shwelucky.com/).
    2. Fallback: ThaiStock2D API (only if ShweLucky is completely unreachable).
    3. Final fallback: set.or.th official HTML (only if both sources are unreachable & after market close).
    Never falls back to set.or.th on Thai market holidays or while closing tick is unfinalized.
    """
    shwe_res = fetch_live_twod_from_shwelucky(session_type, is_settlement=is_settlement)
    if shwe_res:
        if shwe_res.get("unfinalized"):
            logger.info(f"2D {session_type} result not published yet on ShweLucky; waiting.")
            return None
        if shwe_res.get("twod") and len(shwe_res["twod"]) == 2:
            return shwe_res

    api_res = fetch_live_twod_from_api(session_type, is_settlement=is_settlement)
    if api_res:
        if api_res.get("holiday"):
            logger.info(f"Skipping 2D result fetch due to Thai holiday: {api_res.get('holiday_name')}")
            return None
        if api_res.get("unfinalized"):
            logger.info(f"2D {session_type} closing tick not finalized yet on ThaiStock2D API; waiting.")
            return None
        if api_res.get("twod") and len(api_res["twod"]) == 2:
            return api_res

    # Both APIs were unreachable (returned None):
    # For settlement, only fall back to set.or.th after market has definitely closed for that session
    if is_settlement:
        curr = now_mmt()
        if curr.weekday() >= 5:
            return None
        if session_type == "morning" and not (curr.hour > 12 or (curr.hour == 12 and curr.minute >= 5)):
            return None
        if session_type == "evening" and not (curr.hour > 16 or (curr.hour == 16 and curr.minute >= 35)):
            return None

    set_res = fetch_live_twod_from_set_official(require_today=is_settlement)
    if set_res and set_res.get("twod") and len(set_res["twod"]) == 2:
        return set_res

    return None


def settle_twod_draw_internal(
    db: Session,
    draw: TwoDDraw,
    winning_number: str,
    set_index: Optional[str] = None,
    set_value: Optional[str] = None
) -> Dict[str, Any]:
    """
    Idempotent, row-locked 2D draw settlement engine:
    - Acquires FOR UPDATE lock on TwoDDraw; skips immediately if already SETTLED.
    - Evaluates strictly PENDING 2D slips only (prevents double payouts).
    - Row-locks each winning player wallet before crediting.
    - Records negative PAYOUT_EXPENSE in FinancialLedger & updates DailyLedgerSummary.
    """
    clean_win = str(winning_number).strip().zfill(2)
    if not clean_win.isdigit() or len(clean_win) != 2:
        raise ValueError(f"Invalid 2D winning number: {winning_number}")

    # Lock draw row to guarantee strict idempotency across concurrent jobs/requests
    locked_draw = db.query(TwoDDraw).filter(TwoDDraw.id == draw.id).with_for_update().first()
    if not locked_draw or locked_draw.status == "SETTLED":
        logger.info(f"2D Draw #{draw.id} is already settled; skipping duplicate settlement.")
        return {
            "status": "already_settled",
            "draw_id": draw.id,
            "winning_number": locked_draw.winning_number if locked_draw else clean_win,
            "total_slips": 0,
            "winners_count": 0,
            "total_payout": 0.0
        }
    draw = locked_draw

    setting = db.query(SystemSetting).first()
    payout_multiplier = float(setting.twod_payout_multiplier) if getattr(setting, "twod_payout_multiplier", None) is not None else 80.0

    settle_time = now_mmt()
    draw.winning_number = clean_win
    if set_index:
        draw.set_index = set_index
    if set_value:
        draw.set_value = set_value
    draw.status = "SETTLED"
    draw.settled_at = settle_time

    # Strictly filter PENDING 2D slips only!
    slips = db.query(BetSlip).filter(
        BetSlip.game_type == "2D",
        BetSlip.draw_id == draw.id,
        BetSlip.status == BetSlipStatus.PENDING
    ).all()

    total_payout = 0.0
    total_staked_pending = 0.0
    winners_count = 0
    real_winners_list = []
    today_str = settle_time.strftime("%Y-%m-%d")

    for slip in slips:
        slip_payout = 0.0
        has_win = False
        total_staked_pending += float(slip.total_stake or 0.0)

        for item in slip.items:
            clean_item_num = str(item.number).strip().zfill(2)
            if clean_item_num == clean_win:
                item_win = float(item.item_stake or 0.0) * payout_multiplier
                item.is_won = 1
                item.item_payout = item_win
                item.win_details_json = json.dumps([{"winning_number": clean_win, "payout": item_win}])
                slip_payout += item_win
                has_win = True
            else:
                item.is_won = 0
                item.item_payout = 0.0

        if has_win:
            slip.status = BetSlipStatus.WON
            slip.total_payout = slip_payout
            total_payout += slip_payout
            winners_count += 1
            slip.settled_at = settle_time

            player = db.query(User).filter(User.id == slip.user_id).with_for_update().first()
            if player:
                player.balance = float(player.balance or 0.0) + slip_payout

                win_tx = Transaction(
                    user_id=player.id,
                    tx_type=TransactionType.WIN_PAYOUT,
                    gateway="SG4D 2D",
                    transaction_id=slip.slip_code,
                    receiver_id=f"Player #{player.id} ({player.phone})",
                    amount=slip_payout,
                    slip_image_url=None,
                    client_timezone="MMT",
                    tx_timestamp_mmt=settle_time,
                    submission_timestamp_mmt=settle_time,
                    delta_minutes=0.0,
                    is_time_valid=True,
                    is_receiver_valid=True,
                    is_tx_unique=True,
                    status=TransactionStatus.COMPLETED,
                    verification_notes=f"2D Prize payout for ticket {slip.slip_code} ({clean_win}) - {draw.session.capitalize()} {draw.draw_date}",
                    created_at=settle_time
                )
                db.add(win_tx)

                # Unified negative sign for PAYOUT_EXPENSE across all games
                win_ledger = FinancialLedger(
                    entry_type=LedgerEntryType.PAYOUT_EXPENSE,
                    amount=-slip_payout,
                    running_balance=player.balance,
                    reference_id=slip.slip_code,
                    reference_type="BET_SLIP_2D_WIN",
                    description=f"2D အနိုင်ရငွေ ({clean_win}) - {draw.session.capitalize()} {draw.draw_date}",
                    logged_at_mmt=settle_time,
                    date_str=today_str
                )
                db.add(win_ledger)

                session_name = "မနက်ပိုင်း" if draw.session == "morning" else "ညနေပိုင်း"
                session_label = "Morning (12:01 PM)" if draw.session == "morning" else "Evening (04:30 PM)"
                notif = Notification(
                    user_id=player.id,
                    title="🎉 ဂုဏ်ယူပါသည်! 2D ထီပေါက်ပါသည်",
                    message=f"သင်ထိုးထားသော 2D ဂဏန်း '{clean_win}' သည် {draw.draw_date} ({session_name}) တွင် ပေါက်ပြီး အနိုင်ရငွေ +{slip_payout:,.0f} ကျပ် အား သင့်အကောင့်ထဲ ထည့်သွင်းပေးပြီးပါပြီ။",
                    notif_type="LOTTERY_WIN",
                    is_read=False
                )
                db.add(notif)

                if not player.is_simulated:
                    from app.seeds.seed_fake_users import build_real_2d_3d_winner_entry
                    real_winners_list.append(
                        build_real_2d_3d_winner_entry(
                            player=player,
                            winning_number=clean_win,
                            stake_amount=slip.total_stake,
                            payout_amount=slip_payout,
                            multiplier=payout_multiplier,
                            prize_tier="2D Straight",
                            prize_tier_mm="၂ လုံးတည့်ပေါက်",
                            draw_date=draw.draw_date,
                            game_type="2D",
                            session=draw.session,
                            session_label=session_label,
                        )
                    )
        else:
            slip.status = BetSlipStatus.LOST
            slip.total_payout = 0.0
            slip.settled_at = settle_time

    # Recompute exact draw totals without double-counting stakes already tracked at placement
    from sqlalchemy import func
    exact_staked = db.query(func.coalesce(func.sum(BetSlip.total_stake), 0.0)).filter(
        BetSlip.game_type == "2D",
        BetSlip.draw_id == draw.id,
        BetSlip.status.notin_([BetSlipStatus.CANCELLED, BetSlipStatus.VOID])
    ).scalar() or 0.0
    draw.total_staked = max(float(exact_staked), total_staked_pending)
    draw.total_payout = float(total_payout)

    if total_payout > 0:
        daily_summary = db.query(DailyLedgerSummary).filter(DailyLedgerSummary.date_str == today_str).first()
        if daily_summary:
            daily_summary.total_payouts += total_payout
            daily_summary.net_profit -= total_payout
            daily_summary.updated_at_mmt = settle_time
        else:
            db.add(DailyLedgerSummary(
                date_str=today_str,
                total_payouts=total_payout,
                net_profit=-total_payout,
                updated_at_mmt=settle_time
            ))

    try:
        from app.seeds.seed_fake_users import attach_winners_to_2d_draw
        attach_winners_to_2d_draw(db, draw, payout_multiplier=payout_multiplier, precomputed_real_winners=real_winners_list)
    except Exception as w_ex:
        logger.warning(f"Notice generating 2D winners showcase for draw #{draw.id}: {w_ex}")

    db.commit()

    logger.info(f"Settled 2D Draw #{draw.id} ({draw.draw_date} {draw.session}) -> Winning #{clean_win}. Slips: {len(slips)}, Winners: {winners_count}, Payout: {total_payout:,.0f} MMK")
    return {
        "status": "success",
        "draw_id": draw.id,
        "winning_number": clean_win,
        "total_slips": len(slips),
        "winners_count": winners_count,
        "total_payout": total_payout
    }


def poll_and_settle_2d_job():
    """
    Automated background polling and settlement job executed by APScheduler.
    - Runs around 12:01 PM MMT (morning) and 04:30 PM MMT (evening) on weekdays.
    - Also settles any overdue OPEN or CLOSED past draws using official historical API.
    """
    curr = now_mmt()
    today_str = curr.strftime("%Y-%m-%d")
    is_weekend = curr.weekday() >= 5
    is_past_morning = curr.hour > 12 or (curr.hour == 12 and curr.minute >= 1)
    is_past_evening = curr.hour > 16 or (curr.hour == 16 and curr.minute >= 30)

    db = SessionLocal()
    try:
        from app.api.admin import ensure_twod_draws_exist
        ensure_twod_draws_exist(db)

        if not is_weekend:
            # 1. Check Morning Draw
            if is_past_morning:
                morning = db.query(TwoDDraw).filter(
                    TwoDDraw.draw_date == today_str,
                    TwoDDraw.session == "morning"
                ).first()
                if morning and morning.status in ["OPEN", "CLOSED"]:
                    api_res = get_live_twod_result("morning", is_settlement=True)
                    if api_res and api_res.get("twod"):
                        settle_twod_draw_internal(db, morning, api_res["twod"], api_res.get("set_index"), api_res.get("set_value"))

            # 2. Check Evening Draw
            if is_past_evening:
                evening = db.query(TwoDDraw).filter(
                    TwoDDraw.draw_date == today_str,
                    TwoDDraw.session == "evening"
                ).first()
                if evening and evening.status in ["OPEN", "CLOSED"]:
                    api_res = get_live_twod_result("evening", is_settlement=True)
                    if api_res and api_res.get("twod"):
                        settle_twod_draw_internal(db, evening, api_res["twod"], api_res.get("set_index"), api_res.get("set_value"))

        # 3. Check any overdue past unclosed draws (BOTH OPEN and CLOSED!) from yesterday or earlier
        overdue_draws = db.query(TwoDDraw).filter(
            TwoDDraw.draw_date < today_str,
            TwoDDraw.status.in_(["OPEN", "CLOSED"])
        ).all()
        if overdue_draws:
            shwe_hist = fetch_twod_history_from_shwelucky()
            fallback_overdue = []
            if shwe_hist:
                min_d, max_d = min(shwe_hist.keys()), max(shwe_hist.keys())
                for od in overdue_draws:
                    day_map = shwe_hist.get(od.draw_date, {})
                    if od.session in day_map:
                        tw = day_map[od.session]
                        set_idx, set_val = _enrich_set_metadata_for_draw(od.draw_date, od.session, tw)
                        settle_twod_draw_internal(db, od, tw, set_idx, set_val)
                    elif min_d <= od.draw_date <= max_d:
                        logger.info(
                            f"Skipping overdue 2D draw #{od.id} ({od.draw_date} {od.session}): omitted in ShweLucky history window (likely holiday)."
                        )
                    else:
                        fallback_overdue.append(od)
            else:
                fallback_overdue = overdue_draws

            if fallback_overdue:
                try:
                    resp = requests.get(THAISTOCK2D_HISTORY_URL, timeout=8)
                    if resp.status_code == 200:
                        hist_data = resp.json()
                        for od in fallback_overdue:
                            for d_item in hist_data:
                                if d_item.get("date") == od.draw_date:
                                    target_t = "12:01:00" if od.session == "morning" else "16:30:00"
                                    for c in d_item.get("child", []):
                                        tw = str(c.get("twod", "")).strip()
                                        if c.get("time") == target_t and tw not in ["--", ""] and tw.isdigit():
                                            settle_twod_draw_internal(db, od, tw, c.get("set"), c.get("value"))
                                            break
                except Exception as e:
                    logger.warning(f"Failed to auto-settle overdue 2D draws: {e}")

    except Exception as e:
        logger.error(f"Error in poll_and_settle_2d_job: {e}", exc_info=True)
    finally:
        db.close()


def _parse_valid_live_tick(raw_num: Any, raw_set: Any, raw_val: Any) -> Optional[Tuple[str, str, Optional[str]]]:
    """Validate live 2D number and SET Index/Value strings."""
    if raw_num is None:
        return None
    raw_num_str = str(raw_num).strip()
    if not raw_num_str or raw_num_str in ("--", "-", "null", "None"):
        return None
    clean_num = raw_num_str.zfill(2)
    if not clean_num.isdigit() or len(clean_num) != 2:
        return None

    set_str = str(raw_set or "").strip()
    if not set_str or set_str in ("0.00", "--", "-", "null", "None"):
        return None

    val_str = str(raw_val or "").strip()
    if not val_str or val_str in ("0.00", "--", "-", "null", "None"):
        val_str = None

    return clean_num, set_str, val_str


def _compute_twod_market_phase(curr: datetime) -> Tuple[bool, str]:
    """
    Compute Thai SET live window & status phase in MMT (UTC+6:30):
    - Morning LIVE: 09:30:00 - 12:01:59 MMT
    - Morning Result Out / Afternoon Wait: 12:02:00 - 15:29:59 MMT
    - Evening LIVE (blink window): 15:30:00 - 16:30:59 MMT
    - Evening Result Announced (stopped): 16:31:00+ MMT
    """
    hhmmss = curr.hour * 10000 + curr.minute * 100 + curr.second
    is_weekday = curr.weekday() < 5
    in_morning_live = is_weekday and (93000 <= hhmmss < 120200)
    in_evening_live = is_weekday and (153000 <= hhmmss < 163100)
    market_open = in_morning_live or in_evening_live

    if not is_weekday:
        base_phase = "CLOSED"
    elif market_open:
        base_phase = "LIVE"
    elif 120200 <= hhmmss < 153000:
        base_phase = "MORNING_RESULT_OUT"
    elif hhmmss >= 163100:
        base_phase = "RESULT_OUT"
    else:
        base_phase = "CLOSED"

    return market_open, base_phase


def get_live_2d_ticker_snapshot(db: Session) -> Dict[str, Any]:
    """
    Returns a 0.9-second cached real-time 2D ticker snapshot (SET Index, Market Value, Live 2D)
    from ShweLucky Live, with ThaiStock2D Live fallback and always-on official TwoDDraw locking.
    """
    now_mono = time.monotonic()
    with _LIVE_TICKER_LOCK:
        cached_data = _LIVE_TICKER_CACHE.get("data")
        if cached_data is not None and (now_mono - _LIVE_TICKER_CACHE.get("ts", 0.0)) < 0.9:
            return cached_data

    with _LIVE_FETCH_LOCK:
        now_mono = time.monotonic()
        with _LIVE_TICKER_LOCK:
            cached_data = _LIVE_TICKER_CACHE.get("data")
            if cached_data is not None and (now_mono - _LIVE_TICKER_CACHE.get("ts", 0.0)) < 0.9:
                return cached_data

        curr = now_mmt()
        today_str = curr.strftime("%Y-%m-%d")
        market_open, base_phase = _compute_twod_market_phase(curr)

        # Query today's morning/evening draws first so settled official results lock immediately at 12:02 / 16:31
        today_draws = (
            db.query(TwoDDraw)
            .filter(TwoDDraw.draw_date == today_str)
            .all()
        )
        today_morning = next((d for d in today_draws if d.session == "morning"), None)
        today_evening = next((d for d in today_draws if d.session == "evening"), None)

        twod_val: Optional[str] = None
        set_idx_val: Optional[str] = None
        set_val_val: Optional[str] = None
        source_label = "Latest Official"
        has_live_feed = False
        locked_official = False

        if base_phase == "RESULT_OUT" and today_evening and today_evening.status == "SETTLED" and today_evening.winning_number:
            twod_val = str(today_evening.winning_number).strip().zfill(2)
            set_idx_val = today_evening.set_index
            set_val_val = today_evening.set_value
            source_label = "Official Evening Result"
            locked_official = True
        elif base_phase == "MORNING_RESULT_OUT" and today_morning and today_morning.status == "SETTLED" and today_morning.winning_number:
            twod_val = str(today_morning.winning_number).strip().zfill(2)
            set_idx_val = today_morning.set_index
            set_val_val = today_morning.set_value
            source_label = "Official Morning Result"
            locked_official = True

        if not locked_official:
            # 1. Primary: ShweLucky live JSON endpoints
            for ep in (SHWELUCKY_LIVE_URL, SHWELUCKY_LIVE_FALLBACK_URL):
                payload = _shwelucky_get_json(ep, timeout=5)
                if not payload:
                    continue
                raw_num = payload.get("result") if payload.get("result") is not None else payload.get("no")
                parsed = _parse_valid_live_tick(raw_num, payload.get("set"), payload.get("val"))
                if parsed:
                    twod_val, set_idx_val, set_val_val = parsed
                    source_label = "ShweLucky Live"
                    has_live_feed = True
                    break

            # 2. Secondary: ThaiStock2D live API
            if not has_live_feed:
                try:
                    resp = requests.get(
                        THAISTOCK2D_API_URL,
                        headers={"User-Agent": SHWELUCKY_HEADERS["User-Agent"]},
                        proxies={"http": None, "https": None},
                        timeout=5,
                    )
                    if resp.status_code == 200:
                        ts_data = resp.json() or {}
                        live_obj = ts_data.get("live") or {}
                        parsed = _parse_valid_live_tick(live_obj.get("twod"), live_obj.get("set"), live_obj.get("value"))
                        if parsed:
                            twod_val, set_idx_val, set_val_val = parsed
                            source_label = "ThaiStock2D Live"
                            has_live_feed = True
                except Exception as e:
                    logger.debug(f"ThaiStock2D live ticker fallback note: {e}")

            # 3. DB fallback if upstream live unavailable
            if not has_live_feed:
                latest_settled = (
                    db.query(TwoDDraw)
                    .filter(TwoDDraw.status == "SETTLED", TwoDDraw.winning_number.isnot(None))
                    .order_by(TwoDDraw.draw_date.desc(), TwoDDraw.id.desc())
                    .first()
                )
                if latest_settled:
                    twod_val = str(latest_settled.winning_number).strip().zfill(2)
                    set_idx_val = latest_settled.set_index
                    set_val_val = latest_settled.set_value
                    source_label = "Latest Official"

        is_live = bool(not locked_official and has_live_feed and market_open)
        market_phase = "LIVE" if is_live else base_phase

        def _serialize_session(d: Optional[TwoDDraw]) -> Optional[Dict[str, Any]]:
            if not d:
                return None
            return {
                "winning_number": d.winning_number,
                "set_index": d.set_index,
                "set_value": d.set_value,
                "status": d.status,
            }

        snapshot = {
            "twod": twod_val or "--",
            "set_index": set_idx_val,
            "set_value": set_val_val,
            "is_live": is_live,
            "market_phase": market_phase,
            "source": source_label,
            "updated_at_mmt": curr.strftime("%Y-%m-%d %I:%M:%S %p MMT"),
            "today_date": today_str,
            "today_morning": _serialize_session(today_morning),
            "today_evening": _serialize_session(today_evening),
        }

        with _LIVE_TICKER_LOCK:
            _LIVE_TICKER_CACHE["ts"] = time.monotonic()
            _LIVE_TICKER_CACHE["data"] = snapshot

        return snapshot
