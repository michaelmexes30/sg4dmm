import { Capacitor } from '@capacitor/core';

export const getApiBase = () => {
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem('sg4d_api_base');
    if (custom) return custom;

    const envApiUrl = import.meta.env?.VITE_API_URL;
    if (envApiUrl) return String(envApiUrl).replace(/\/+$/, '');

    const isNative = Boolean(
      (typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform()) ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:'
    );

    if (isNative) {
      return 'https://sg4dmm.onrender.com/api';
    }
  } else if (import.meta.env?.VITE_API_URL) {
    return String(import.meta.env.VITE_API_URL).replace(/\/+$/, '');
  }
  return '/api';
};

export const API_BASE = getApiBase();

export const apiClient = {
  getToken() {
    return localStorage.getItem('sg4d_token');
  },

  setToken(token) {
    if (token) {
      localStorage.setItem('sg4d_token', token);
    } else {
      localStorage.removeItem('sg4d_token');
    }
  },

  async request(endpoint, options = {}) {
    const headers = { ...options.headers };
    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (!(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }

    const base = getApiBase();
    const res = await fetch(`${base}${endpoint}`, {
      ...options,
      headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const isAuthAttempt = endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/register');
      if (res.status === 401 && !isAuthAttempt) {
        this.setToken(null);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sg4d:auth-expired'));
        }
      }
      let errorMsg = 'Request failed';
      if (typeof data.detail === 'string') {
        errorMsg = data.detail;
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        errorMsg = data.detail.map(d => d.msg || JSON.stringify(d)).join('; ');
      } else if (data.message) {
        errorMsg = data.message;
      }
      throw new Error(errorMsg);
    }
    return data;
  },

  // Auth & Referral Code Enforcement
  login(identifier, password, referralCode = '') {
    return this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ 
        identifier: identifier, 
        phone: identifier,
        username: identifier,
        password, 
        referral_code: referralCode 
      }),
    });
  },

  register(phone, fullName, password, countryCode = '+95', referralCode, username = '') {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ 
        phone, 
        full_name: fullName, 
        username: username || fullName,
        password, 
        country_code: countryCode,
        referral_code: referralCode 
      }),
    });
  },

  requestTelegramOtp(phone, purpose = 'register') {
    return this.request('/auth/telegram/request-otp', {
      method: 'POST',
      body: JSON.stringify({ phone, purpose }),
    });
  },

  verifyTelegramOtp(phone, code) {
    return this.request('/auth/telegram/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ phone, code }),
    });
  },

  resetPassword(phone, otpCode, newPassword) {
    return this.request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ 
        phone, 
        otp_code: otpCode, 
        new_password: newPassword 
      }),
    });
  },

  verifyAgentCode(code) {
    return this.request(`/auth/verify-agent-code/${encodeURIComponent(code)}`);
  },

  getProfile() {
    return this.request('/auth/me');
  },

  // Bets
  calculateStake(items) {
    return this.request('/bets/calculate', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  getActiveDraw() {
    return this.request('/bets/active-draw');
  },

  getAvailableDraws() {
    return this.request('/bets/available-draws');
  },

  placeBet(drawIdOrIds, items) {
    const payload = { items };
    if (Array.isArray(drawIdOrIds)) {
      payload.draw_ids = drawIdOrIds;
    } else {
      payload.draw_id = drawIdOrIds;
    }
    return this.request('/bets/place', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getBetHistory(statusFilter = '', gameType = '') {
    const params = new URLSearchParams();
    if (statusFilter) params.append('status_filter', statusFilter);
    if (gameType) params.append('game_type', gameType);
    const q = params.toString();
    return this.request(`/bets/my-history${q ? `?${q}` : ''}`);
  },

  // 2D Player APIs
  get2DActiveDraw() {
    return this.request('/lottery/2d/active-draw');
  },

  get2DLive() {
    return this.request('/lottery/2d/live');
  },

  get2DResults(limit = 20) {
    return this.request(`/lottery/2d/results?limit=${limit}`);
  },

  place2DBet(drawId, items) {
    return this.request('/bets/2d/place', {
      method: 'POST',
      body: JSON.stringify({ draw_id: drawId, items }),
    });
  },

  // 3D Player APIs
  get3DActiveDraw() {
    return this.request('/lottery/3d/active-draw');
  },

  get3DResults(limit = 15) {
    return this.request(`/lottery/3d/results?limit=${limit}`);
  },

  place3DBet(drawId, items) {
    return this.request('/bets/3d/place', {
      method: 'POST',
      body: JSON.stringify({ draw_id: drawId, items }),
    });
  },

  // Payments & Auto-Verification
  getReceivers() {
    return this.request('/payments/receivers');
  },

  uploadSlip(formData) {
    return this.request('/payments/upload-slip', {
      method: 'POST',
      body: formData,
    });
  },

  submitDeposit(payload) {
    return this.request('/payments/deposit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitWithdrawal(payload) {
    return this.request('/payments/withdraw', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  changePassword(currentPassword, newPassword) {
    return this.request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
  },

  getMyTransactions() {
    return this.request('/payments/my-transactions');
  },

  // Lottery Results & Singapore Pools Live Sync
  getDraws() {
    return this.request('/lottery/draws');
  },

  syncSingaporePools(targetDate = null) {
    const url = targetDate ? `/lottery/sync-sgpools?target_date=${targetDate}` : '/lottery/sync-sgpools';
    return this.request(url, { method: 'POST' });
  },

  getSgPoolsLiveFeed() {
    return this.request('/lottery/sgpools-live');
  },

  getRecentWinners(limit = 25) {
    return this.request(`/lottery/recent-winners?limit=${limit}`);
  },

  // Notifications
  getNotifications() {
    return this.request('/notifications/my');
  },

  markNotificationsRead(notifIds = []) {
    return this.request('/notifications/mark-read', {
      method: 'POST',
      body: JSON.stringify({ notif_ids: notifIds }),
    });
  },

  markAllNotificationsRead() {
    return this.request('/notifications/read-all', {
      method: 'POST',
    });
  },

  // Admin & Financial Ledger
  getFinancialOverview() {
    return this.request('/admin/financial-overview');
  },

  getLedgerEntries(entryType = '') {
    const url = entryType ? `/admin/ledger-entries?entry_type=${entryType}` : '/admin/ledger-entries';
    return this.request(url);
  },

  getDailySummaries() {
    return this.request('/admin/daily-summaries');
  },

  getWeeklyBonuses() {
    return this.request('/admin/weekly-bonuses');
  },

  triggerWeeklyBonus() {
    return this.request('/admin/trigger-weekly-bonus', {
      method: 'POST',
    });
  },

  getFlaggedTransactions() {
    return this.request('/admin/flagged-transactions');
  },

  resolveTransaction(txId, action, notes = '') {
    return this.request(`/admin/resolve-transaction/${txId}?action=${action}&review_notes=${encodeURIComponent(notes)}`, {
      method: 'POST',
    });
  },

  triggerArchiving(retentionDays = 90) {
    return this.request(`/admin/trigger-archiving?retention_days=${retentionDays}`, {
      method: 'POST',
    });
  },

  getArchiveStats() {
    return this.request('/admin/archive-stats');
  },

  getHealth() {
    return this.request('/health');
  },

  // --------------------------------------------------------------------------
  // Multi-View Admin Portal API Methods
  // --------------------------------------------------------------------------
  getAdminCompanyBalance() {
    return this.request('/admin/company-balance');
  },

  getAdmin4DGame(drawId = null, mode = 'live') {
    const params = new URLSearchParams();
    if (drawId) params.append('draw_id', drawId);
    if (mode) params.append('mode', mode);
    const q = params.toString();
    const url = q ? `/admin/4d/game?${q}` : '/admin/4d/game';
    return this.request(url);
  },

  getAdminHeatmap(drawId, params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/heatmap/${drawId}?${q}`);
  },

  addAdminClosedNumber(payload) {
    return this.request('/admin/4d/closed-numbers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAdminClosedNumber(number, drawId = null) {
    const q = drawId ? `?draw_id=${drawId}` : '';
    return this.request(`/admin/4d/closed-numbers/${encodeURIComponent(number)}${q}`, {
      method: 'DELETE',
    });
  },

  getAdmin4DNumberAudit(number, drawId = null) {
    const q = drawId ? `?draw_id=${drawId}` : '';
    return this.request(`/admin/4d/number-audit/${encodeURIComponent(number)}${q}`);
  },

  getAdmin4DBets(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/4d/bets?${q}`);
  },

  // 2D Lottery Admin APIs
  getAdmin2DGame(drawId = null, mode = 'live') {
    const params = new URLSearchParams();
    if (drawId) params.append('draw_id', drawId);
    if (mode) params.append('mode', mode);
    const q = params.toString();
    return this.request(`/admin/2d/game${q ? `?${q}` : ''}`);
  },

  addAdmin2DClosedNumber(payload) {
    return this.request('/admin/2d/closed-numbers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAdmin2DClosedNumber(number, drawId = null) {
    const q = drawId ? `?draw_id=${drawId}` : '';
    return this.request(`/admin/2d/closed-numbers/${encodeURIComponent(number)}${q}`, {
      method: 'DELETE',
    });
  },

  getAdmin2DNumberAudit(number, drawId = null) {
    const params = new URLSearchParams({ number });
    if (drawId) params.append('draw_id', drawId);
    return this.request(`/admin/2d/number-audit?${params.toString()}`);
  },

  getAdmin2DBets(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/2d/bets?${q}`);
  },

  editAdmin2DBetNumber(itemId, data) {
    return this.request(`/admin/2d/bets/${itemId}/edit-number`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  settleAdmin2DDraw(payload) {
    return this.request('/admin/2d/settle', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 3D Lottery Admin APIs
  getAdmin3DGame(drawId = null, mode = 'live') {
    const params = new URLSearchParams();
    if (drawId) params.append('draw_id', drawId);
    if (mode) params.append('mode', mode);
    const q = params.toString();
    return this.request(`/admin/3d/game${q ? `?${q}` : ''}`);
  },

  addAdmin3DClosedNumber(payload) {
    return this.request('/admin/3d/closed-numbers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAdmin3DClosedNumber(number, drawId = null) {
    const q = drawId ? `?draw_id=${drawId}` : '';
    return this.request(`/admin/3d/closed-numbers/${encodeURIComponent(number)}${q}`, {
      method: 'DELETE',
    });
  },

  getAdmin3DNumberAudit(number, drawId = null) {
    const params = new URLSearchParams({ number });
    if (drawId) params.append('draw_id', drawId);
    return this.request(`/admin/3d/number-audit?${params.toString()}`);
  },

  getAdmin3DBets(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/3d/bets?${q}`);
  },

  editAdmin3DBetNumber(itemId, data) {
    return this.request(`/admin/3d/bets/${itemId}/edit-number`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  settleAdmin3DDraw(payload) {
    return this.request('/admin/3d/settle', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  triggerAdmin3DScraper() {
    return this.request('/admin/3d/trigger-auto-scraper', {
      method: 'POST',
    });
  },

  getAdmin3DScrapedPreview() {
    return this.request('/admin/3d/scraped-preview');
  },

  voidAndRefund3DBet(slipId) {
    return this.request(`/admin/3d/bets/${slipId}/void-and-refund`, {
      method: 'POST',
    });
  },



  editAdminBetNumber(itemId, data) {
    return this.request(`/admin/bets/${itemId}/edit-number`, {
      method: 'PUT',
      body: JSON.stringify(data)
    });
  },

  getAdminBetEditLogs(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/bets/edit-logs?${q}`);
  },

  getAdminTopUps(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/top-ups?${q}`);
  },

  resolveAdminTransaction(txId, action, reviewNotes = '') {
    return this.request(`/admin/resolve-transaction/${txId}?action=${action}&review_notes=${encodeURIComponent(reviewNotes)}`, {
      method: 'POST',
    });
  },

  revertAdminDeposit(txId, reason = '') {
    return this.request(`/admin/deposits/${txId}/revert?reason=${encodeURIComponent(reason)}`, {
      method: 'POST',
    });
  },

  restoreAdminDeposit(txId, reason = '') {
    return this.request(`/admin/deposits/${txId}/restore?reason=${encodeURIComponent(reason)}`, {
      method: 'POST',
    });
  },

  unrevertAdminDeposit(txId, reason = '') {
    return this.restoreAdminDeposit(txId, reason);
  },

  getAdminWithdrawals(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/withdrawals?${q}`);
  },

  acceptAdminWithdrawal(id, payload = {}) {
    return this.request(`/admin/withdrawals/${id}/accept`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  rejectAdminWithdrawal(id, payload = '') {
    const reasonText = typeof payload === 'string' ? payload : (payload?.reason || '');
    const q = reasonText ? `?reason=${encodeURIComponent(reasonText)}` : '';
    return this.request(`/admin/withdrawals/${id}/reject${q}`, {
      method: 'POST',
      body: JSON.stringify({ reason: reasonText }),
    });
  },

  revertAdminWithdrawal(id) {
    return this.request(`/admin/withdrawals/${id}/revert`, {
      method: 'POST',
    });
  },

  getAdminSystemUsers() {
    return this.request('/admin/members/system-users');
  },

  createAdminSystemUser(payload) {
    return this.request('/admin/members/system-users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateAdminSystemUser(id, payload) {
    return this.request(`/admin/members/system-users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  manualAgentLevelUp(userId, payload) {
    return this.request(`/admin/members/system-users/${userId}/level-up`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAdminAgentLevelLogs(agentId = null) {
    const q = agentId ? `?agent_id=${agentId}` : '';
    return this.request(`/admin/members/system-users/level-logs${q}`);
  },

  getAdminAppUsers(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/members/app-users?${q}`);
  },

  toggleAdminAppUserStatus(userId) {
    return this.request(`/admin/members/app-users/${userId}/toggle-status`, {
      method: 'POST',
    });
  },

  adjustAdminAppUserBalance(userId, payload) {
    return this.request(`/admin/members/app-users/${userId}/adjust-balance`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateAdminAppUserProfile(userId, payload) {
    return this.request(`/admin/members/app-users/${userId}/profile`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getAdminFakeUsers(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/members/fake-users${q ? `?${q}` : ''}`);
  },

  createAdminFakeUser(payload) {
    return this.request('/admin/members/fake-users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAdminFakeUser(id) {
    return this.request(`/admin/members/fake-users/${id}`, {
      method: 'DELETE',
    });
  },

  getAdminStatements(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/reports/statements?${q}`);
  },

  getAdminFinancialReport(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/reports/financial?${q}`);
  },

  getAdminDrawStatements(limit = 50) {
    return this.request(`/admin/reports/4d-bets?limit=${limit}`);
  },
  getAdminDrawsPerformance(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/reports/draws-performance?${q}`);
  },


  getAdmin4DBetsReport(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/reports/4d-bets?${q}`);
  },

  getAdminUserBetsReport(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/reports/user-bets?${q}`);
  },

  getAdminAgentsReport() {
    return this.request('/admin/reports/agents');
  },

  getAdminSystemSettings() {
    return this.request('/admin/settings/system');
  },

  updateAdminSystemSettings(payload) {
    return this.request('/admin/settings/system', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  uploadAdminPaymentQr(file) {
    const formData = new FormData();
    formData.append('file', file);
    return this.request('/admin/settings/upload-qr', {
      method: 'POST',
      body: formData,
    });
  },

  toggleAdminAgentCredit(enabled = null) {
    return this.request('/admin/settings/toggle-agent-credit', {
      method: 'POST',
      body: JSON.stringify(enabled !== null ? { enabled } : {}),
    });
  },

  getAdminApplications() {
    return this.request('/admin/settings/applications');
  },

  createAdminApplication(payload) {
    return this.request('/admin/settings/applications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAdminNotifications(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/admin/notifications?${q}`);
  },

  createAdminNotification(payload) {
    return this.request('/admin/notifications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAdminAgentCommissions(agentId = null, limit = 100) {
    const url = agentId 
      ? `/admin/agent-commissions?agent_id=${agentId}&limit=${limit}`
      : `/admin/agent-commissions?limit=${limit}`;
    return this.request(url);
  },

  getAdminAgentDetails(agentId) {
    return this.request(`/admin/agents/${agentId}/details`);
  },

  toggleAdminAgentLock(agentId) {
    return this.request(`/admin/agents/${agentId}/toggle-lock`, {
      method: 'POST',
    });
  },

  getAdminWeeklyBonuses(limit = 50) {
    return this.request(`/admin/weekly-bonuses?limit=${limit}`);
  },

  getAdminWeeklyBonusesPreview() {
    return this.request('/admin/weekly-bonuses/preview');
  },

  getAdminWeeklyBonusRules() {
    return this.request('/admin/weekly-bonuses/rules');
  },

  updateAdminWeeklyBonusRules(payload) {
    return this.request('/admin/weekly-bonuses/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  triggerAdminWeeklyBonus() {
    return this.request('/admin/trigger-weekly-bonus', {
      method: 'POST',
    });
  },

  triggerAdminWeeklySettlement() {
    return this.request('/admin/trigger-weekly-settlement', {
      method: 'POST',
    });
  },

  clearAdminAgentSettlement(agentId, note = 'Debt cleared by Admin') {
    return this.request(`/admin/agents/${agentId}/clear-settlement?note=${encodeURIComponent(note)}`, {
      method: 'POST',
    });
  },

  updateAdminAgentCredit(agentId, payload) {
    return this.request(`/admin/agents/${agentId}/update-credit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createAdminAgent(payload) {
    return this.request('/admin/agents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAgentSummary() {
    return this.request('/auth/agent-summary');
  },

  getAdminDashboardStats() {
    return this.request('/admin/dashboard-stats');
  },

  // Mini-Games API (Phase 1)
  getMiniGamesConfig() {
    return this.request('/minigames/config');
  },

  getMiniGamesHistory(limit = 20) {
    return this.request(`/minigames/history?limit=${limit}`);
  },

  spinWheel(stake) {
    return this.request('/minigames/wheel/spin', {
      method: 'POST',
      body: JSON.stringify({ stake }),
    });
  },

  flipCoin(choice, stake) {
    return this.request('/minigames/coin/flip', {
      method: 'POST',
      body: JSON.stringify({ choice, stake }),
    });
  },

  rollDice(choice, stake) {
    return this.request('/minigames/dice/roll', {
      method: 'POST',
      body: JSON.stringify({ choice, stake }),
    });
  },

  spinCardWheel(payload) {
    return this.request('/minigames/card-wheel/spin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getCardWheelHistory(limit = 10) {
    return this.request(`/minigames/card-wheel/history?limit=${limit}`);
  },

  // Admin Mini-Games Management & Realtime Monitoring
  getAdminMiniGamesOverview() {
    return this.request('/admin/minigames/overview');
  },

  updateAdminMiniGamesSettings(payload) {
    return this.request('/admin/minigames/settings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAdminMiniGamesBets(params = {}) {
    const q = new URLSearchParams();
    if (params.page) q.append('page', params.page);
    if (params.limit) q.append('limit', params.limit);
    if (params.game_type) q.append('game_type', params.game_type);
    if (params.is_win !== undefined && params.is_win !== '') q.append('is_win', params.is_win);
    if (params.search) q.append('search', params.search);
    if (params.from_date) q.append('from_date', params.from_date);
    if (params.to_date) q.append('to_date', params.to_date);
    if (params.archive_filter) q.append('archive_filter', params.archive_filter);
    const qs = q.toString();
    const url = qs ? '/admin/minigames/bets?' + qs : '/admin/minigames/bets';
    return this.request(url);
  },

  getAdminMiniGamesDailyReports(params = {}) {
    const q = new URLSearchParams();
    if (params.from_date) q.append('from_date', params.from_date);
    if (params.to_date) q.append('to_date', params.to_date);
    if (params.game_type) q.append('game_type', params.game_type);
    const qs = q.toString();
    return this.request(qs ? '/admin/minigames/daily-reports?' + qs : '/admin/minigames/daily-reports');
  },

  runAdminMiniGamesArchiving() {
    return this.request('/admin/minigames/run-archiving', {
      method: 'POST'
    });
  },

  getAdminMiniGamesArchiveStatus() {
    return this.request('/admin/minigames/archive-status');
  },

  // Admin Cash Reconciliation (KPay / WavePay Audit)
  getAdminReconciliationLive() {
    return this.request('/admin/reconciliation/live');
  },

  getAdminReconciliationSnapshot(snapshotId) {
    return this.request(`/admin/reconciliation/snapshots/${snapshotId}`);
  },

  ocrAdminWalletBalance(file, gateway = 'kpay') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('gateway', gateway);
    return this.request('/admin/reconciliation/ocr-balance', {
      method: 'POST',
      body: formData,
    });
  },

  setAdminReconciliationOpening(payload) {
    return this.request('/admin/reconciliation/opening', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createAdminReconciliationSnapshot(payload) {
    return this.request('/admin/reconciliation/snapshots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  addAdminOwnerCashMovement(payload) {
    return this.request('/admin/reconciliation/movements', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAdminOwnerCashMovement(movementId) {
    return this.request(`/admin/reconciliation/movements/${movementId}`, {
      method: 'DELETE',
    });
  }
};

