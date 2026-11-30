from sqlalchemy import Column, Integer, String, Float, DateTime, Text, Boolean
from app.database import Base
from app.core.timezone_utils import now_mmt


class CashReconciliationSnapshot(Base):
    """
    Stores KPay & WavePay Opening Baselines and Daily/Weekly/Shift Cash Reconciliation Snapshots.
    Supports both live staging tests and clean 0-baseline production resets (via is_active_baseline).
    """
    __tablename__ = "cash_reconciliation_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    period_type = Column(String(20), nullable=False, default="DAILY")  # OPENING | DAILY | WEEKLY | SHIFT
    period_start_mmt = Column(DateTime, nullable=True)
    reconciled_at_mmt = Column(DateTime, default=now_mmt, nullable=False, index=True)

    # KPay Reconciliation Fields
    opening_kpay = Column(Float, default=0.0, nullable=False)
    deposits_kpay = Column(Float, default=0.0, nullable=False)
    withdrawals_kpay = Column(Float, default=0.0, nullable=False)
    owner_in_kpay = Column(Float, default=0.0, nullable=False)
    owner_out_kpay = Column(Float, default=0.0, nullable=False)
    expected_kpay = Column(Float, default=0.0, nullable=False)
    actual_kpay = Column(Float, default=0.0, nullable=False)
    variance_kpay = Column(Float, default=0.0, nullable=False)
    kpay_screenshot_b64 = Column(Text, nullable=True)

    # WavePay Reconciliation Fields
    opening_wave = Column(Float, default=0.0, nullable=False)
    deposits_wave = Column(Float, default=0.0, nullable=False)
    withdrawals_wave = Column(Float, default=0.0, nullable=False)
    owner_in_wave = Column(Float, default=0.0, nullable=False)
    owner_out_wave = Column(Float, default=0.0, nullable=False)
    expected_wave = Column(Float, default=0.0, nullable=False)
    actual_wave = Column(Float, default=0.0, nullable=False)
    variance_wave = Column(Float, default=0.0, nullable=False)
    wave_screenshot_b64 = Column(Text, nullable=True)

    # Bank Account Reconciliation Fields
    opening_bank = Column(Float, default=0.0, nullable=False)
    deposits_bank = Column(Float, default=0.0, nullable=False)
    withdrawals_bank = Column(Float, default=0.0, nullable=False)
    owner_in_bank = Column(Float, default=0.0, nullable=False)
    owner_out_bank = Column(Float, default=0.0, nullable=False)
    expected_bank = Column(Float, default=0.0, nullable=False)
    actual_bank = Column(Float, default=0.0, nullable=False)
    variance_bank = Column(Float, default=0.0, nullable=False)
    bank_screenshot_b64 = Column(Text, nullable=True)

    # Combined & Solvency Audit Context
    expected_total = Column(Float, default=0.0, nullable=False)
    actual_total = Column(Float, default=0.0, nullable=False)
    variance_total = Column(Float, default=0.0, nullable=False)
    customer_wallet_total = Column(Float, default=0.0, nullable=False)
    net_free_cash = Column(Float, default=0.0, nullable=False)
    admin_adjust_net = Column(Float, default=0.0, nullable=False)

    pending_deposits_count = Column(Integer, default=0, nullable=False)
    pending_deposits_amount = Column(Float, default=0.0, nullable=False)
    pending_withdrawals_count = Column(Integer, default=0, nullable=False)
    pending_withdrawals_amount = Column(Float, default=0.0, nullable=False)
    opex_total = Column(Float, default=0.0, nullable=False)

    # Metadata & Baseline Control
    status = Column(String(20), default="BALANCED", nullable=False)  # OPENING | BALANCED | SURPLUS | SHORTAGE
    notes = Column(Text, nullable=True)
    created_by = Column(String(100), nullable=False, default="Admin")
    is_active_baseline = Column(Boolean, default=True, nullable=False, index=True)


class OwnerCashMovement(Base):
    """
    Tracks off-app Owner/Admin treasury movements (Capital Injections, Profit Withdrawals,
    Operational Expenses, and KPay <-> WavePay Internal Transfers) so expected wallet cash
    reconciles cleanly to 0 MMK variance.
    """
    __tablename__ = "owner_cash_movements"

    id = Column(Integer, primary_key=True, index=True)
    movement_type = Column(String(30), nullable=False)  # CAPITAL_IN | PROFIT_OUT | EXPENSE_OUT | TRANSFER_KPAY_TO_WAVE | TRANSFER_WAVE_TO_KPAY
    category = Column(String(40), nullable=True, index=True)  # SALARY_WAGES | SERVER_TECH | MARKETING_ADS | OFFICE_UTILITY | BANK_FEE | OTHER_OPEX
    gateway = Column(String(20), nullable=False)  # kpay | wavepay | cash_bank | both
    amount = Column(Float, nullable=False)
    notes = Column(Text, nullable=True)
    created_by = Column(String(100), nullable=False, default="Admin")
    created_at_mmt = Column(DateTime, default=now_mmt, nullable=False, index=True)
    is_archived = Column(Boolean, default=False, nullable=False, index=True)
