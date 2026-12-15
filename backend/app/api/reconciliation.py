from typing import Optional, Dict, Any, List
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.database import get_db
from app.core.security import get_current_admin
from app.core.timezone_utils import now_mmt
from app.core.ocr_verifier import extract_wallet_balance_from_image
from app.models.user import User, UserRole
from app.models.transaction import Transaction, TransactionType, TransactionStatus
from app.models.ledger import FinancialLedger
from app.models.reconciliation import CashReconciliationSnapshot, OwnerCashMovement

router = APIRouter(prefix="/admin/reconciliation", tags=["Admin Cash Reconciliation"])

VALID_MOVEMENT_TYPES = {
    "CAPITAL_IN",
    "PROFIT_OUT",
    "EXPENSE_OUT",
    "TRANSFER_KPAY_TO_WAVE",
    "TRANSFER_WAVE_TO_KPAY",
    "TRANSFER_KPAY_TO_BANK",
    "TRANSFER_WAVE_TO_BANK",
    "TRANSFER_BANK_TO_KPAY",
    "TRANSFER_BANK_TO_WAVE",
}
TRANSFER_GATEWAY_LABELS = {
    "TRANSFER_KPAY_TO_WAVE": "kpay->wave",
    "TRANSFER_WAVE_TO_KPAY": "wave->kpay",
    "TRANSFER_KPAY_TO_BANK": "kpay->bank",
    "TRANSFER_WAVE_TO_BANK": "wave->bank",
    "TRANSFER_BANK_TO_KPAY": "bank->kpay",
    "TRANSFER_BANK_TO_WAVE": "bank->wave",
}
VALID_OPEX_CATEGORIES = {
    "SALARY_WAGES",
    "SERVER_TECH",
    "MARKETING_ADS",
    "OFFICE_UTILITY",
    "BANK_FEE",
    "OTHER_OPEX",
}
VALID_PERIOD_TYPES = {"DAILY", "WEEKLY", "SHIFT"}
MAX_B64_LENGTH = 450_000
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


class OpeningBaselineRequest(BaseModel):
    actual_kpay: float = Field(0.0, ge=0.0)
    actual_wave: float = Field(0.0, ge=0.0)
    actual_bank: float = Field(0.0, ge=0.0)
    kpay_screenshot_b64: Optional[str] = None
    wave_screenshot_b64: Optional[str] = None
    bank_screenshot_b64: Optional[str] = None
    notes: Optional[str] = ""
    reset_staging: bool = False
    send_telegram: bool = True


class CreateSnapshotRequest(BaseModel):
    period_type: str = "DAILY"
    actual_kpay: float = Field(..., ge=0.0)
    actual_wave: float = Field(..., ge=0.0)
    actual_bank: float = Field(0.0, ge=0.0)
    kpay_screenshot_b64: Optional[str] = None
    wave_screenshot_b64: Optional[str] = None
    bank_screenshot_b64: Optional[str] = None
    notes: Optional[str] = ""
    send_telegram: bool = True


class CreateMovementRequest(BaseModel):
    movement_type: str
    category: Optional[str] = None
    gateway: str = "kpay"
    amount: float = Field(..., gt=0.0)
    notes: Optional[str] = ""


def _validate_screenshot_b64(val: Optional[str], label: str) -> Optional[str]:
    if not val:
        return None
    s = str(val).strip()
    if not s:
        return None
    if len(s) > MAX_B64_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"{label} screenshot payload is too large (max ~350KB compressed image).",
        )
    if not s.startswith("data:image/"):
        raise HTTPException(
            status_code=400,
            detail=f"{label} screenshot must be a valid image data URI.",
        )
    return s


def _admin_display_name(admin_user: User) -> str:
    return admin_user.nickname or admin_user.username or admin_user.phone or "Admin"


def _bucket_gateway(gw: Optional[str]) -> Optional[str]:
    g = str(gw or "").strip().lower()
    if "kpay" in g or "kbz" in g:
        return "kpay"
    if "wave" in g:
        return "wavepay"
    if "bank" in g or "aya" in g or "cb" in g:
        return "bank"
    return None


def _serialize_snapshot(snap: CashReconciliationSnapshot, include_screenshots: bool = False) -> Dict[str, Any]:
    data = {
        "id": snap.id,
        "period_type": snap.period_type,
        "period_start_mmt": snap.period_start_mmt.isoformat() if snap.period_start_mmt else None,
        "reconciled_at_mmt": snap.reconciled_at_mmt.isoformat() if snap.reconciled_at_mmt else None,
        "opening_kpay": float(snap.opening_kpay or 0.0),
        "deposits_kpay": float(snap.deposits_kpay or 0.0),
        "withdrawals_kpay": float(snap.withdrawals_kpay or 0.0),
        "owner_in_kpay": float(snap.owner_in_kpay or 0.0),
        "owner_out_kpay": float(snap.owner_out_kpay or 0.0),
        "expected_kpay": float(snap.expected_kpay or 0.0),
        "actual_kpay": float(snap.actual_kpay or 0.0),
        "variance_kpay": float(snap.variance_kpay or 0.0),
        "has_kpay_screenshot": bool(snap.kpay_screenshot_b64),
        "opening_wave": float(snap.opening_wave or 0.0),
        "deposits_wave": float(snap.deposits_wave or 0.0),
        "withdrawals_wave": float(snap.withdrawals_wave or 0.0),
        "owner_in_wave": float(snap.owner_in_wave or 0.0),
        "owner_out_wave": float(snap.owner_out_wave or 0.0),
        "expected_wave": float(snap.expected_wave or 0.0),
        "actual_wave": float(snap.actual_wave or 0.0),
        "variance_wave": float(snap.variance_wave or 0.0),
        "has_wave_screenshot": bool(snap.wave_screenshot_b64),
        "opening_bank": float(snap.opening_bank or 0.0),
        "deposits_bank": float(snap.deposits_bank or 0.0),
        "withdrawals_bank": float(snap.withdrawals_bank or 0.0),
        "owner_in_bank": float(snap.owner_in_bank or 0.0),
        "owner_out_bank": float(snap.owner_out_bank or 0.0),
        "expected_bank": float(snap.expected_bank or 0.0),
        "actual_bank": float(snap.actual_bank or 0.0),
        "variance_bank": float(snap.variance_bank or 0.0),
        "has_bank_screenshot": bool(snap.bank_screenshot_b64),
        "expected_total": float(snap.expected_total or 0.0),
        "actual_total": float(snap.actual_total or 0.0),
        "variance_total": float(snap.variance_total or 0.0),
        "customer_wallet_total": float(snap.customer_wallet_total or 0.0),
        "net_free_cash": float(snap.net_free_cash or 0.0),
        "admin_adjust_net": float(snap.admin_adjust_net or 0.0),
        "pending_deposits_count": int(snap.pending_deposits_count or 0),
        "pending_deposits_amount": float(snap.pending_deposits_amount or 0.0),
        "pending_withdrawals_count": int(snap.pending_withdrawals_count or 0),
        "pending_withdrawals_amount": float(snap.pending_withdrawals_amount or 0.0),
        "opex_total": float(snap.opex_total or 0.0),
        "status": snap.status,
        "notes": snap.notes or "",
        "created_by": snap.created_by,
        "is_active_baseline": bool(snap.is_active_baseline),
    }
    if include_screenshots:
        data["kpay_screenshot_b64"] = snap.kpay_screenshot_b64
        data["wave_screenshot_b64"] = snap.wave_screenshot_b64
        data["bank_screenshot_b64"] = snap.bank_screenshot_b64
    return data


def _serialize_movement(mv: OwnerCashMovement) -> Dict[str, Any]:
    return {
        "id": mv.id,
        "movement_type": mv.movement_type,
        "category": mv.category,
        "gateway": mv.gateway,
        "amount": float(mv.amount or 0.0),
        "notes": mv.notes or "",
        "created_by": mv.created_by,
        "created_at_mmt": mv.created_at_mmt.isoformat() if mv.created_at_mmt else None,
        "is_archived": bool(mv.is_archived),
    }


def _compute_live_period(
    db: Session,
    period_start_mmt: Optional[datetime],
    period_end_mmt: datetime,
    opening_kpay: float,
    opening_wave: float,
    opening_bank: float = 0.0,
) -> Dict[str, Any]:
    """
    Computes expected KPay, WavePay & Bank balances strictly from period_start_mmt (exclusive)
    to period_end_mmt (inclusive) using approved deposits, completed withdrawals, and
    non-archived OwnerCashMovement records, plus live customer solvency and audit warnings.
    """
    deposits_kpay = 0.0
    deposits_wave = 0.0
    deposits_bank = 0.0
    withdrawals_kpay = 0.0
    withdrawals_wave = 0.0
    withdrawals_bank = 0.0

    tx_time = func.coalesce(Transaction.reviewed_at, Transaction.created_at)

    dep_q = db.query(Transaction).filter(
        Transaction.tx_type == TransactionType.DEPOSIT,
        Transaction.status.in_([TransactionStatus.AUTO_APPROVED, TransactionStatus.COMPLETED]),
        tx_time <= period_end_mmt,
    )
    if period_start_mmt is not None:
        dep_q = dep_q.filter(tx_time > period_start_mmt)
    for tx in dep_q.all():
        bucket = _bucket_gateway(tx.gateway)
        amt = float(tx.amount or 0.0)
        if bucket == "kpay":
            deposits_kpay += amt
        elif bucket == "wavepay":
            deposits_wave += amt
        elif bucket == "bank":
            deposits_bank += amt

    wd_q = db.query(Transaction).filter(
        Transaction.tx_type == TransactionType.WITHDRAWAL,
        Transaction.status == TransactionStatus.COMPLETED,
        tx_time <= period_end_mmt,
    )
    if period_start_mmt is not None:
        wd_q = wd_q.filter(tx_time > period_start_mmt)
    for tx in wd_q.all():
        bucket = _bucket_gateway(tx.gateway)
        amt = float(tx.amount or 0.0)
        if bucket == "kpay":
            withdrawals_kpay += amt
        elif bucket == "wavepay":
            withdrawals_wave += amt
        elif bucket == "bank":
            withdrawals_bank += amt

    owner_in_kpay = 0.0
    owner_out_kpay = 0.0
    owner_in_wave = 0.0
    owner_out_wave = 0.0
    owner_in_bank = 0.0
    owner_out_bank = 0.0

    mv_q = db.query(OwnerCashMovement).filter(
        OwnerCashMovement.is_archived == False,
        OwnerCashMovement.created_at_mmt <= period_end_mmt,
    )
    if period_start_mmt is not None:
        mv_q = mv_q.filter(OwnerCashMovement.created_at_mmt > period_start_mmt)
    open_movements = mv_q.order_by(OwnerCashMovement.created_at_mmt.desc()).all()

    for mv in open_movements:
        amt = float(mv.amount or 0.0)
        mt = str(mv.movement_type or "").upper()
        gw = str(mv.gateway or "").lower()
        if mt == "CAPITAL_IN":
            if gw == "kpay":
                owner_in_kpay += amt
            elif gw == "wavepay":
                owner_in_wave += amt
            elif gw == "bank":
                owner_in_bank += amt
        elif mt in ("PROFIT_OUT", "EXPENSE_OUT"):
            bucket = _bucket_gateway(gw) or gw
            if bucket == "kpay":
                owner_out_kpay += amt
            elif bucket == "wavepay":
                owner_out_wave += amt
            elif bucket == "bank":
                owner_out_bank += amt
        elif mt == "TRANSFER_KPAY_TO_WAVE":
            owner_out_kpay += amt
            owner_in_wave += amt
        elif mt == "TRANSFER_WAVE_TO_KPAY":
            owner_out_wave += amt
            owner_in_kpay += amt
        elif mt == "TRANSFER_KPAY_TO_BANK":
            owner_out_kpay += amt
            owner_in_bank += amt
        elif mt == "TRANSFER_WAVE_TO_BANK":
            owner_out_wave += amt
            owner_in_bank += amt
        elif mt == "TRANSFER_BANK_TO_KPAY":
            owner_out_bank += amt
            owner_in_kpay += amt
        elif mt == "TRANSFER_BANK_TO_WAVE":
            owner_out_bank += amt
            owner_in_wave += amt

    opex_period_by_category: Dict[str, float] = {k: 0.0 for k in VALID_OPEX_CATEGORIES}
    opex_period_total = 0.0
    for mv in open_movements:
        if str(mv.movement_type or "").upper() == "EXPENSE_OUT":
            amt = float(mv.amount or 0.0)
            cat = str(mv.category or "OTHER_OPEX").upper()
            if cat not in opex_period_by_category:
                cat = "OTHER_OPEX"
            opex_period_by_category[cat] = round(opex_period_by_category[cat] + amt, 2)
            opex_period_total = round(opex_period_total + amt, 2)

    month_start = period_end_mmt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    month_opex_rows = (
        db.query(OwnerCashMovement)
        .filter(
            OwnerCashMovement.movement_type == "EXPENSE_OUT",
            OwnerCashMovement.is_archived == False,
            OwnerCashMovement.created_at_mmt >= month_start,
            OwnerCashMovement.created_at_mmt <= period_end_mmt,
        )
        .all()
    )
    opex_month_by_category: Dict[str, float] = {k: 0.0 for k in VALID_OPEX_CATEGORIES}
    opex_month_total = 0.0
    for mv in month_opex_rows:
        amt = float(mv.amount or 0.0)
        cat = str(mv.category or "OTHER_OPEX").upper()
        if cat not in opex_month_by_category:
            cat = "OTHER_OPEX"
        opex_month_by_category[cat] = round(opex_month_by_category[cat] + amt, 2)
        opex_month_total = round(opex_month_total + amt, 2)

    expected_kpay = round(
        float(opening_kpay) + deposits_kpay - withdrawals_kpay + owner_in_kpay - owner_out_kpay,
        2,
    )
    expected_wave = round(
        float(opening_wave) + deposits_wave - withdrawals_wave + owner_in_wave - owner_out_wave,
        2,
    )
    expected_bank = round(
        float(opening_bank) + deposits_bank - withdrawals_bank + owner_in_bank - owner_out_bank,
        2,
    )
    expected_total = round(expected_kpay + expected_wave + expected_bank, 2)

    customer_wallet_total = float(
        db.query(func.coalesce(func.sum(User.balance), 0.0))
        .filter(User.role.in_([UserRole.USER, UserRole.AGENT]), User.is_simulated == False)
        .scalar()
        or 0.0
    )

    adj_q = db.query(FinancialLedger).filter(
        FinancialLedger.reference_type == "ADMIN_ADJUST",
        FinancialLedger.logged_at_mmt <= period_end_mmt,
    )
    if period_start_mmt is not None:
        adj_q = adj_q.filter(FinancialLedger.logged_at_mmt > period_start_mmt)
    adj_rows = adj_q.order_by(FinancialLedger.logged_at_mmt.desc()).all()
    admin_adjust_net = float(sum(float(r.amount or 0.0) for r in adj_rows))
    admin_adjust_items = [
        {
            "id": r.id,
            "amount": float(r.amount or 0.0),
            "reference_id": r.reference_id,
            "description": r.description,
            "logged_at_mmt": r.logged_at_mmt.isoformat() if r.logged_at_mmt else None,
        }
        for r in adj_rows[:20]
    ]

    p_dep_row = db.query(
        func.count(Transaction.id),
        func.coalesce(func.sum(Transaction.amount), 0.0),
    ).filter(
        Transaction.tx_type == TransactionType.DEPOSIT,
        Transaction.status == TransactionStatus.MANUAL_REVIEW,
    ).first()
    p_wd_row = db.query(
        func.count(Transaction.id),
        func.coalesce(func.sum(Transaction.amount), 0.0),
    ).filter(
        Transaction.tx_type == TransactionType.WITHDRAWAL,
        Transaction.status == TransactionStatus.MANUAL_REVIEW,
    ).first()

    return {
        "live": {
            "opening_kpay": round(float(opening_kpay), 2),
            "deposits_kpay": round(deposits_kpay, 2),
            "withdrawals_kpay": round(withdrawals_kpay, 2),
            "owner_in_kpay": round(owner_in_kpay, 2),
            "owner_out_kpay": round(owner_out_kpay, 2),
            "expected_kpay": expected_kpay,
            "opening_wave": round(float(opening_wave), 2),
            "deposits_wave": round(deposits_wave, 2),
            "withdrawals_wave": round(withdrawals_wave, 2),
            "owner_in_wave": round(owner_in_wave, 2),
            "owner_out_wave": round(owner_out_wave, 2),
            "expected_wave": expected_wave,
            "opening_bank": round(float(opening_bank), 2),
            "deposits_bank": round(deposits_bank, 2),
            "withdrawals_bank": round(withdrawals_bank, 2),
            "owner_in_bank": round(owner_in_bank, 2),
            "owner_out_bank": round(owner_out_bank, 2),
            "expected_bank": expected_bank,
            "expected_total": expected_total,
            "customer_wallet_total": round(customer_wallet_total, 2),
            "admin_adjust_net": round(admin_adjust_net, 2),
            "pending_deposits_count": int(p_dep_row[0] or 0) if p_dep_row else 0,
            "pending_deposits_amount": float(p_dep_row[1] or 0.0) if p_dep_row else 0.0,
            "pending_withdrawals_count": int(p_wd_row[0] or 0) if p_wd_row else 0,
            "pending_withdrawals_amount": float(p_wd_row[1] or 0.0) if p_wd_row else 0.0,
            "opex_period_total": round(opex_period_total, 2),
            "opex_period_by_category": opex_period_by_category,
            "opex_month_total": round(opex_month_total, 2),
            "opex_month_by_category": opex_month_by_category,
        },
        "open_movements": [_serialize_movement(m) for m in open_movements],
        "admin_adjust_items": admin_adjust_items,
    }


@router.get("/live")
def get_live_reconciliation(
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """
    Returns live expected KPay & WavePay balances since the latest active snapshot,
    open-period owner cash movements, audit warnings, and reconciliation history.
    """
    now = now_mmt()
    last_snap = (
        db.query(CashReconciliationSnapshot)
        .filter(CashReconciliationSnapshot.is_active_baseline == True)
        .order_by(CashReconciliationSnapshot.reconciled_at_mmt.desc(), CashReconciliationSnapshot.id.desc())
        .first()
    )

    history_rows = (
        db.query(CashReconciliationSnapshot)
        .filter(CashReconciliationSnapshot.is_active_baseline == True)
        .order_by(CashReconciliationSnapshot.reconciled_at_mmt.desc(), CashReconciliationSnapshot.id.desc())
        .limit(30)
        .all()
    )

    if last_snap:
        period_start = last_snap.reconciled_at_mmt
        opening_kpay = float(last_snap.actual_kpay or 0.0)
        opening_wave = float(last_snap.actual_wave or 0.0)
        opening_bank = float(last_snap.actual_bank or 0.0)
    else:
        period_start = None
        opening_kpay = 0.0
        opening_wave = 0.0
        opening_bank = 0.0

    computed = _compute_live_period(db, period_start, now, opening_kpay, opening_wave, opening_bank)

    return {
        "has_baseline": bool(last_snap),
        "last_snapshot": _serialize_snapshot(last_snap) if last_snap else None,
        "period_start_mmt": period_start.isoformat() if period_start else None,
        "as_of_mmt": now.isoformat(),
        "live": computed["live"],
        "open_movements": computed["open_movements"],
        "admin_adjust_items": computed["admin_adjust_items"],
        "history": [_serialize_snapshot(s) for s in history_rows],
    }


@router.get("/snapshots/{snapshot_id}")
def get_snapshot_detail(
    snapshot_id: int,
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    snap = db.query(CashReconciliationSnapshot).filter(CashReconciliationSnapshot.id == snapshot_id).first()
    if not snap:
        raise HTTPException(status_code=404, detail="Reconciliation snapshot not found")
    return _serialize_snapshot(snap, include_screenshots=True)


@router.post("/ocr-balance")
async def ocr_wallet_balance(
    file: UploadFile = File(...),
    gateway: str = Form("kpay"),
    admin_user: User = Depends(get_current_admin),
):
    import os

    ext = os.path.splitext(file.filename or "")[1].lower()
    content_type = (file.content_type or "").lower()
    if ext not in ALLOWED_IMAGE_EXTS and not content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Only JPG, PNG, or WEBP images are supported.")

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded screenshot file is empty.")
    if len(image_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Screenshot file exceeds 8MB limit.")

    result = extract_wallet_balance_from_image(
        image_bytes=image_bytes,
        filename=file.filename or "balance.jpg",
        gateway=gateway,
    )
    return result


@router.post("/opening")
def set_opening_baseline(
    req: OpeningBaselineRequest,
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """
    Sets the Opening Baseline for Cash Reconciliation.
    When reset_staging=True (e.g. moving Staging -> Production), archives old active snapshots
    and prior OwnerCashMovements so future reconciliations start cleanly from 0 or initial float.
    """
    existing_active = (
        db.query(CashReconciliationSnapshot)
        .filter(CashReconciliationSnapshot.is_active_baseline == True)
        .first()
    )
    if existing_active and not req.reset_staging:
        raise HTTPException(
            status_code=400,
            detail="An active Opening Baseline already exists. Enable reset_staging=true to start a fresh baseline.",
        )

    kpay_b64 = _validate_screenshot_b64(req.kpay_screenshot_b64, "KPay")
    wave_b64 = _validate_screenshot_b64(req.wave_screenshot_b64, "WavePay")
    bank_b64 = _validate_screenshot_b64(req.bank_screenshot_b64, "Bank")

    now = now_mmt()
    if req.reset_staging:
        close_ts = now - timedelta(seconds=1)
        admin_label = admin_user.username or _admin_display_name(admin_user)
        prior_pending = (
            db.query(Transaction)
            .filter(
                Transaction.status == TransactionStatus.MANUAL_REVIEW,
                Transaction.created_at <= now,
            )
            .with_for_update()
            .all()
        )
        for ptx in prior_pending:
            ptx.status = TransactionStatus.REJECTED
            ptx.reviewed_by = admin_label
            ptx.reviewed_at = close_ts
            ptx.verification_notes = (
                f"{ptx.verification_notes} | Closed by Staging Reset"
                if ptx.verification_notes
                else "Closed by Staging Reset"
            )
        db.flush()
        db.query(CashReconciliationSnapshot).filter(
            CashReconciliationSnapshot.is_active_baseline == True
        ).update({"is_active_baseline": False}, synchronize_session=False)
        db.query(OwnerCashMovement).filter(
            OwnerCashMovement.is_archived == False
        ).update({"is_archived": True}, synchronize_session=False)

    actual_kpay = round(float(req.actual_kpay or 0.0), 2)
    actual_wave = round(float(req.actual_wave or 0.0), 2)
    actual_bank = round(float(req.actual_bank or 0.0), 2)
    actual_total = round(actual_kpay + actual_wave + actual_bank, 2)

    customer_wallet_total = float(
        db.query(func.coalesce(func.sum(User.balance), 0.0))
        .filter(User.role.in_([UserRole.USER, UserRole.AGENT]), User.is_simulated == False)
        .scalar()
        or 0.0
    )
    p_dep_row = db.query(
        func.count(Transaction.id),
        func.coalesce(func.sum(Transaction.amount), 0.0),
    ).filter(
        Transaction.tx_type == TransactionType.DEPOSIT,
        Transaction.status == TransactionStatus.MANUAL_REVIEW,
    ).first()
    p_wd_row = db.query(
        func.count(Transaction.id),
        func.coalesce(func.sum(Transaction.amount), 0.0),
    ).filter(
        Transaction.tx_type == TransactionType.WITHDRAWAL,
        Transaction.status == TransactionStatus.MANUAL_REVIEW,
    ).first()

    snap = CashReconciliationSnapshot(
        period_type="OPENING",
        period_start_mmt=now,
        reconciled_at_mmt=now,
        opening_kpay=actual_kpay,
        deposits_kpay=0.0,
        withdrawals_kpay=0.0,
        owner_in_kpay=0.0,
        owner_out_kpay=0.0,
        expected_kpay=actual_kpay,
        actual_kpay=actual_kpay,
        variance_kpay=0.0,
        kpay_screenshot_b64=kpay_b64,
        opening_wave=actual_wave,
        deposits_wave=0.0,
        withdrawals_wave=0.0,
        owner_in_wave=0.0,
        owner_out_wave=0.0,
        expected_wave=actual_wave,
        actual_wave=actual_wave,
        variance_wave=0.0,
        wave_screenshot_b64=wave_b64,
        opening_bank=actual_bank,
        deposits_bank=0.0,
        withdrawals_bank=0.0,
        owner_in_bank=0.0,
        owner_out_bank=0.0,
        expected_bank=actual_bank,
        actual_bank=actual_bank,
        variance_bank=0.0,
        bank_screenshot_b64=bank_b64,
        expected_total=actual_total,
        actual_total=actual_total,
        variance_total=0.0,
        customer_wallet_total=round(customer_wallet_total, 2),
        net_free_cash=round(actual_total - customer_wallet_total, 2),
        admin_adjust_net=0.0,
        pending_deposits_count=int(p_dep_row[0] or 0) if p_dep_row else 0,
        pending_deposits_amount=float(p_dep_row[1] or 0.0) if p_dep_row else 0.0,
        pending_withdrawals_count=int(p_wd_row[0] or 0) if p_wd_row else 0,
        pending_withdrawals_amount=float(p_wd_row[1] or 0.0) if p_wd_row else 0.0,
        status="OPENING",
        notes=(req.notes or ("Fresh Baseline Reset" if req.reset_staging else "Initial Opening Baseline")).strip(),
        created_by=_admin_display_name(admin_user),
        is_active_baseline=True,
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)

    telegram_sent = False
    if req.send_telegram:
        try:
            from app.core.telegram_bot import notify_reconciliation_summary
            telegram_sent = notify_reconciliation_summary(db, snap)
        except Exception:
            telegram_sent = False

    return {"status": "success", "telegram_sent": telegram_sent, "snapshot": _serialize_snapshot(snap)}


@router.post("/snapshots")
def create_reconciliation_snapshot(
    req: CreateSnapshotRequest,
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    period_type = str(req.period_type or "DAILY").strip().upper()
    if period_type not in VALID_PERIOD_TYPES:
        raise HTTPException(status_code=400, detail="period_type must be DAILY, WEEKLY, or SHIFT.")

    last_snap = (
        db.query(CashReconciliationSnapshot)
        .filter(CashReconciliationSnapshot.is_active_baseline == True)
        .order_by(CashReconciliationSnapshot.reconciled_at_mmt.desc(), CashReconciliationSnapshot.id.desc())
        .first()
    )
    if not last_snap:
        raise HTTPException(status_code=400, detail="Please set an Opening Baseline first before saving a reconciliation snapshot.")

    kpay_b64 = _validate_screenshot_b64(req.kpay_screenshot_b64, "KPay")
    wave_b64 = _validate_screenshot_b64(req.wave_screenshot_b64, "WavePay")
    bank_b64 = _validate_screenshot_b64(req.bank_screenshot_b64, "Bank")

    now = now_mmt()
    period_start = last_snap.reconciled_at_mmt
    opening_kpay = float(last_snap.actual_kpay or 0.0)
    opening_wave = float(last_snap.actual_wave or 0.0)
    opening_bank = float(last_snap.actual_bank or 0.0)

    computed = _compute_live_period(db, period_start, now, opening_kpay, opening_wave, opening_bank)
    live = computed["live"]

    actual_kpay = round(float(req.actual_kpay), 2)
    actual_wave = round(float(req.actual_wave), 2)
    actual_bank = round(float(req.actual_bank or 0.0), 2)
    actual_total = round(actual_kpay + actual_wave + actual_bank, 2)

    variance_kpay = round(actual_kpay - live["expected_kpay"], 2)
    variance_wave = round(actual_wave - live["expected_wave"], 2)
    variance_bank = round(actual_bank - live["expected_bank"], 2)
    variance_total = round(actual_total - live["expected_total"], 2)

    if abs(variance_total) < 1.0:
        status = "BALANCED"
    elif variance_total > 0:
        status = "SURPLUS"
    else:
        status = "SHORTAGE"

    snap = CashReconciliationSnapshot(
        period_type=period_type,
        period_start_mmt=period_start,
        reconciled_at_mmt=now,
        opening_kpay=live["opening_kpay"],
        deposits_kpay=live["deposits_kpay"],
        withdrawals_kpay=live["withdrawals_kpay"],
        owner_in_kpay=live["owner_in_kpay"],
        owner_out_kpay=live["owner_out_kpay"],
        expected_kpay=live["expected_kpay"],
        actual_kpay=actual_kpay,
        variance_kpay=variance_kpay,
        kpay_screenshot_b64=kpay_b64,
        opening_wave=live["opening_wave"],
        deposits_wave=live["deposits_wave"],
        withdrawals_wave=live["withdrawals_wave"],
        owner_in_wave=live["owner_in_wave"],
        owner_out_wave=live["owner_out_wave"],
        expected_wave=live["expected_wave"],
        actual_wave=actual_wave,
        variance_wave=variance_wave,
        wave_screenshot_b64=wave_b64,
        opening_bank=live["opening_bank"],
        deposits_bank=live["deposits_bank"],
        withdrawals_bank=live["withdrawals_bank"],
        owner_in_bank=live["owner_in_bank"],
        owner_out_bank=live["owner_out_bank"],
        expected_bank=live["expected_bank"],
        actual_bank=actual_bank,
        variance_bank=variance_bank,
        bank_screenshot_b64=bank_b64,
        expected_total=live["expected_total"],
        actual_total=actual_total,
        variance_total=variance_total,
        customer_wallet_total=live["customer_wallet_total"],
        net_free_cash=round(actual_total - live["customer_wallet_total"], 2),
        admin_adjust_net=live["admin_adjust_net"],
        pending_deposits_count=live["pending_deposits_count"],
        pending_deposits_amount=live["pending_deposits_amount"],
        pending_withdrawals_count=live["pending_withdrawals_count"],
        pending_withdrawals_amount=live["pending_withdrawals_amount"],
        opex_total=live["opex_period_total"],
        status=status,
        notes=(req.notes or "").strip(),
        created_by=_admin_display_name(admin_user),
        is_active_baseline=True,
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)

    telegram_sent = False
    if req.send_telegram:
        try:
            from app.core.telegram_bot import notify_reconciliation_summary
            telegram_sent = notify_reconciliation_summary(db, snap)
        except Exception:
            telegram_sent = False

    return {"status": "success", "telegram_sent": telegram_sent, "snapshot": _serialize_snapshot(snap)}


@router.post("/movements")
def create_owner_cash_movement(
    req: CreateMovementRequest,
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    mtype = str(req.movement_type or "").strip().upper()
    if mtype not in VALID_MOVEMENT_TYPES:
        raise HTTPException(status_code=400, detail="Invalid owner cash movement_type.")

    gw = str(req.gateway or "").strip().lower()
    cat = None
    if mtype in TRANSFER_GATEWAY_LABELS:
        gw = TRANSFER_GATEWAY_LABELS[mtype]
    elif mtype == "EXPENSE_OUT":
        if gw not in ("kpay", "wavepay", "bank", "cash_bank"):
            raise HTTPException(status_code=400, detail="gateway for EXPENSE_OUT must be 'kpay', 'wavepay', 'bank', or 'cash_bank'.")
        raw_cat = str(req.category or "").strip().upper()
        cat = raw_cat if raw_cat else "OTHER_OPEX"
        if cat not in VALID_OPEX_CATEGORIES:
            raise HTTPException(status_code=400, detail="Invalid OPEX category.")
    elif gw not in ("kpay", "wavepay", "bank"):
        raise HTTPException(status_code=400, detail="gateway must be 'kpay', 'wavepay', or 'bank'.")

    mv = OwnerCashMovement(
        movement_type=mtype,
        category=cat,
        gateway=gw,
        amount=round(float(req.amount), 2),
        notes=(req.notes or "").strip(),
        created_by=_admin_display_name(admin_user),
        created_at_mmt=now_mmt(),
        is_archived=False,
    )
    db.add(mv)
    db.commit()
    db.refresh(mv)
    return {"status": "success", "movement": _serialize_movement(mv)}


@router.delete("/movements/{movement_id}")
def delete_owner_cash_movement(
    movement_id: int,
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    mv = db.query(OwnerCashMovement).filter(OwnerCashMovement.id == movement_id).first()
    if not mv or mv.is_archived:
        raise HTTPException(status_code=404, detail="Owner cash movement not found")

    last_snap = (
        db.query(CashReconciliationSnapshot)
        .filter(CashReconciliationSnapshot.is_active_baseline == True)
        .order_by(CashReconciliationSnapshot.reconciled_at_mmt.desc(), CashReconciliationSnapshot.id.desc())
        .first()
    )
    if last_snap and mv.created_at_mmt <= last_snap.reconciled_at_mmt:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete a movement that is already locked inside a closed reconciliation period.",
        )

    db.delete(mv)
    db.commit()
    return {"status": "success", "deleted_id": movement_id}
