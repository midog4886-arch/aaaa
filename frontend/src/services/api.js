import axios from 'axios';

const API = '/api';

export const askSystemAPI = {
  ask: (question, branchFilter) => axios.post(`${API}/ask-system/ask`, {
    question,
    branch_filter: branchFilter && branchFilter !== 'all' ? branchFilter : null,
  }),
};

export const memberVideoReviewsAPI = {
  list: (memberId) => axios.get(`${API}/member-video-reviews/member/${encodeURIComponent(memberId)}`),
  createLocal: (memberId, data) => axios.post(`${API}/member-video-reviews/member/${encodeURIComponent(memberId)}/local`, data),
  upload: (memberId, file, sport, skill) => {
    const data = new FormData();
    data.append('file', file);
    data.append('sport', sport);
    data.append('skill', skill);
    return axios.post(`${API}/member-video-reviews/member/${encodeURIComponent(memberId)}/upload`, data);
  },
  update: (reviewId, data) => axios.put(`${API}/member-video-reviews/${encodeURIComponent(reviewId)}`, data),
  setStatus: (reviewId, status) => axios.put(`${API}/member-video-reviews/${encodeURIComponent(reviewId)}/status`, { status }),
  delete: (reviewId) => axios.delete(`${API}/member-video-reviews/${encodeURIComponent(reviewId)}`),
  playTicket: (reviewId) => axios.get(`${API}/member-video-reviews/${encodeURIComponent(reviewId)}/play-ticket`),
};

// Set up axios interceptor to add token + tenant header
axios.interceptors.request.use((config) => {
  const url = config.url || '';
  const isSuper = url.startsWith('/super') || url.startsWith('/super/');
  if (isSuper) {
    const superTok = localStorage.getItem('super_token');
    if (superTok) config.headers.Authorization = `Bearer ${superTok}`;
  } else {
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    const tenantSlug = localStorage.getItem('tenant_slug') || 'default';
    config.headers['X-Tenant-Slug'] = tenantSlug;
    // Active branch for multi-branch supervisors. Backend ignores it for admins
    // and single-branch users, and validates it against the user's allowed set.
    const branchId = localStorage.getItem('selectedBranchId');
    if (branchId && branchId !== 'all') config.headers['X-Branch-Id'] = branchId;
  }
  return config;
});

// A payment can be committed before a concurrent subscription edit prevents
// its projection from syncing. Existing payment callers display detail as a
// string; normalize ONLY this code so none can render an object or advise
// another payment. Keep the structured evidence available for recovery UI.
axios.interceptors.response.use(undefined, (error) => {
  const detail = error?.response?.data?.detail;
  if (detail?.code === 'payment_recorded_subscription_conflict' && detail.payment_recorded === true) {
    error.paymentRecordedSubscriptionConflict = detail;
    error.response.data = {
      ...error.response.data,
      detail: typeof detail.message === 'string' && detail.message.trim()
        ? detail.message
        : 'تم تسجيل الدفع، لكن تعذرت مزامنة الاشتراك. لا تكرر الدفع؛ حدّث الفاتورة وراجع الاشتراك.',
      structured_detail: detail,
    };
  }
  return Promise.reject(error);
});

// Auth API
export const authAPI = {
  login: (username, password) => axios.post(`${API}/auth/login`, { username, password }),
  register: (data) => axios.post(`${API}/auth/register`, data),
  getMe: () => axios.get(`${API}/auth/me`),
};

// Activities API
export const activitiesAPI = {
  getAll: (params = {}) => axios.get(`${API}/activities`, { params }),
  getMemberCounts: () => axios.get(`${API}/activities/member-counts`),
  getMembers: (id) => axios.get(`${API}/activities/${id}/members`),
  create: (data) => axios.post(`${API}/activities`, data),
  update: (id, data) => axios.put(`${API}/activities/${id}`, data),
  delete: (id) => axios.delete(`${API}/activities/${id}`),
};

// Coaches API
export const coachesAPI = {
  getAll: (params = {}) => axios.get(`${API}/coaches`, { params }),
  create: (data) => axios.post(`${API}/coaches`, data),
  update: (id, data) => axios.put(`${API}/coaches/${id}`, data),
  delete: (id) => axios.delete(`${API}/coaches/${id}`),
};

// Coach Daily Notes API
export const coachNotesAPI = {
  getAll: (params = {}) => axios.get(`${API}/coach-notes`, { params }),
  create: (data) => axios.post(`${API}/coach-notes`, data),
  update: (id, data) => axios.put(`${API}/coach-notes/${id}`, data),
  delete: (id) => axios.delete(`${API}/coach-notes/${id}`),
  monthlyReport: (params = {}) => axios.get(`${API}/coach-notes/monthly-report`, { params }),
  exportReport: (params = {}) => axios.get(`${API}/coach-notes/monthly-report/export`, { params, responseType: 'blob' }),
};

// Coach Advances API
export const coachAdvancesAPI = {
  getAll: (params = {}) => axios.get(`${API}/coach-advances`, { params }),
  create: (data) => axios.post(`${API}/coach-advances`, data),
  update: (id, data) => axios.put(`${API}/coach-advances/${id}`, data),
  delete: (id) => axios.delete(`${API}/coach-advances/${id}`),
};

// Coach Salaries API
export const coachSalariesAPI = {
  getAll: (params = {}) => axios.get(`${API}/coach-salaries`, { params }),
  save: (data) => axios.post(`${API}/coach-salaries/save`, data),
  bulkSave: (data) => axios.post(`${API}/coach-salaries/bulk-save`, data),
  disburse: (id) => axios.post(`${API}/coach-salaries/${id}/disburse`),
  bulkDisburse: (data) => axios.post(`${API}/coach-salaries/bulk-disburse`, data),
  cancelDisburse: (id) => axios.post(`${API}/coach-salaries/${id}/cancel-disburse`),
  delete: (id) => axios.delete(`${API}/coach-salaries/${id}`),
  payslipUrl: (id) => `${API}/coach-salaries/${id}/payslip.pdf`,
  report: (params = {}) => axios.get(`${API}/coach-salaries/report`, { params }),
  reportExportUrl: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return `${API}/coach-salaries/report?${qs}`;
  },
};

// Levels API
export const levelsAPI = {
  transferMember: (levelId, memberId, sourceLevelId, activityId) =>
    axios.post(`${API}/levels/${levelId}/members/${memberId}/transfer`, {
      source_level_id: sourceLevelId, activity_id: activityId,
    }),
  getAll: (params = {}) => axios.get(`${API}/levels`, { params }),
  create: (data) => axios.post(`${API}/levels`, data),
  update: (id, data) => axios.put(`${API}/levels/${id}`, data),
  delete: (id) => axios.delete(`${API}/levels/${id}`),
  addMember: (levelId, memberId, opts = {}) => {
    const params = {};
    if (opts.activityId) params.activity_id = opts.activityId;
    if (opts.activityName) params.activity_name = opts.activityName;
    if (opts.force) params.force = true;
    return axios.post(`${API}/levels/${levelId}/members/${memberId}`, null, { params });
  },
  removeMember: (levelId, memberId) => axios.delete(`${API}/levels/${levelId}/members/${memberId}`),
  getMemberCount: (levelId) => axios.get(`${API}/levels/${levelId}/count`),
  setActive: (levelId, isActive) => axios.patch(`${API}/levels/${levelId}/active`, { is_active: isActive }),
  getUnassignedMembers: (params = {}) => axios.get(`${API}/levels/unassigned-members`, { params }),
  getUnassignedCount: (params = {}) => axios.get(`${API}/levels/unassigned-count`, { params }),
  autoAssign: (dryRun = true, params = {}) =>
    axios.post(`${API}/levels/auto-assign`, null, { params: { dry_run: dryRun, ...params } }),
  cleanupSuggestions: (params = {}) => axios.get(`${API}/levels/cleanup-suggestions`, { params }),
  cleanupBulk: (items) => axios.post(`${API}/levels/cleanup/bulk`, { items }),
  cleanupDuplicates: () => axios.post(`${API}/levels/cleanup-duplicates`),
  cleanupExpired: (dryRun = true, params = {}) =>
    axios.post(`${API}/levels/cleanup-expired`, null, { params: { dry_run: dryRun, ...params } }),
  scheduleSnapshot: (params = {}) => axios.get(`${API}/levels/schedule-snapshot`, { params }),
  scheduleSlot: (payload) => axios.post(`${API}/levels/schedule-slot`, payload),
  updateDetails: (payload) => axios.patch(`${API}/levels/details`, payload),
};

// Tournaments API
export const tournamentsAPI = {
  operations: (id) => axios.get(`${API}/tournaments/${id}/operations`),
  configureRegistration: (id, data) => axios.put(`${API}/tournaments/${id}/operations/registration`, data),
  reviewRegistration: (id, requestId, action) => axios.post(`${API}/tournaments/${id}/operations/requests/${requestId}/${action}`),
  checkIn: (id, memberId) => axios.post(`${API}/tournaments/${id}/operations/checkin`, { member_id: memberId }),
  saveMatches: (id, data) => axios.put(`${API}/tournaments/${id}/operations/matches`, data),
  approveResults: (id) => axios.post(`${API}/tournaments/${id}/operations/results/approve`),
  getAll: (params = {}) => axios.get(`${API}/tournaments`, { params }),
  get: (id) => axios.get(`${API}/tournaments/${id}`),
  getByMember: (memberId) => axios.get(`${API}/tournaments/by-member/${memberId}`),
  create: (data) => axios.post(`${API}/tournaments`, data),
  update: (id, data) => axios.put(`${API}/tournaments/${id}`, data),
  delete: (id) => axios.delete(`${API}/tournaments/${id}`),
  addParticipant: (tid, data) => axios.post(`${API}/tournaments/${tid}/participants`, data),
  updateParticipant: (tid, mid, data) => axios.put(`${API}/tournaments/${tid}/participants/${mid}`, data),
  removeParticipant: (tid, mid) => axios.delete(`${API}/tournaments/${tid}/participants/${mid}`),
  exportUrl: (tid, format = 'xlsx') => `${API}/tournaments/${tid}/export?format=${format}`,
  certificateUrl: (tid, mid) => `${API}/tournaments/${tid}/certificate/${mid}`,
  getRecentMedalists: (params = {}) => axios.get(`${API}/tournaments/recent-medalists`, { params }),
  previewRecipients: (params = {}) => axios.get(`${API}/tournaments/recipients-preview`, { params }),
  resendAnnouncement: (tid) => axios.post(`${API}/tournaments/${tid}/resend-announcement`),
  resendParticipant: (tid, mid, kind = 'auto') =>
    axios.post(`${API}/tournaments/${tid}/resend-participant/${mid}`, null, { params: { kind } }),
  getNotificationLogs: (tid, params = {}) =>
    axios.get(`${API}/tournaments/${tid}/notification-logs`, { params }),
};

// Members API
export const membersAPI = {
  transferSessions: (memberId, activityId, action, data) => axios.post(`${API}/members/${encodeURIComponent(memberId)}/activities/${encodeURIComponent(activityId)}/session-transfer/${action}`, data),
  getSessionTransfers: (memberId) => axios.get(`${API}/members/${encodeURIComponent(memberId)}/session-transfers`),
  getAll: (params = {}) => axios.get(`${API}/members`, { params }),
  getById: (id) => axios.get(`${API}/members/${id}`),
  lookupByPhone: (phone) => axios.get(`${API}/members/lookup-by-phone`, { params: { phone } }),
  create: (data) => axios.post(`${API}/members`, data),
  quickCreate: (data) => axios.post(`${API}/members/quick-create`, data),
  update: (id, data) => axios.put(`${API}/members/${id}`, data),
  addNote: (id, text) => axios.post(`${API}/members/${id}/notes`, { text }),
  archiveNote: (id, noteId) => axios.patch(`${API}/members/${id}/notes/${encodeURIComponent(noteId)}/archive`),
  delete: (id) => axios.delete(`${API}/members/${id}`),
  addActivity: (memberId, activity) => axios.post(`${API}/members/${memberId}/activities`, activity),
  deleteActivity: (memberId, payload) => axios.post(`${API}/members/${memberId}/activities/delete`, payload),
  updateActivity: (memberId, activityId, activity, options = {}) => axios.put(`${API}/members/${memberId}/activities/${activityId}`, activity, {
    params: options.notifyWhatsapp === false ? { notify_whatsapp: false } : {},
  }),
  previewActivityScheduleChange: (memberId, activityId, data) =>
    axios.post(`${API}/members/${memberId}/activities/${activityId}/schedule-change/preview`, data),
  confirmActivityScheduleChange: (memberId, activityId, data, options = {}) =>
    axios.post(`${API}/members/${memberId}/activities/${activityId}/schedule-change/confirm`, data, {
      params: options.notifyWhatsapp === false ? { notify_whatsapp: false } : {},
    }),
  setMarked: (id, marked) => axios.patch(`${API}/members/${id}/marked`, { marked }),
  transfer: (id, data) => axios.post(`${API}/members/${id}/transfer`, data),
  transferBulk: (data) => axios.post(`${API}/members/transfer-bulk`, data),
  applyChangeRequest: (memberId, messageId) =>
    axios.post(`${API}/members/${memberId}/apply-change-request/${messageId}`),
  rejectChangeRequest: (memberId, messageId, reason = '') =>
    axios.post(`${API}/members/${memberId}/reject-change-request/${messageId}`, { reason }),
  getDailyNewCards: (date, search) => axios.get(`${API}/members/daily-new-cards`, { params: { ...(date ? { date } : {}), ...(search ? { search } : {}) } }),
  markPrinted: (memberIds) => axios.post(`${API}/members/mark-printed`, { member_ids: memberIds }),
  requestCardPrint: (memberIds) => axios.post(`${API}/members/request-print`, { member_ids: memberIds }),
  getSubscriptionAudit: (memberId) => axios.get(`${API}/members/${memberId}/subscription-audit`),
  getProfileHistory: (memberId, params = {}) =>
    axios.get(`${API}/members/${memberId}/profile-history`, { params }),
  getProfileMessages: (memberId, params = {}) =>
    axios.get(`${API}/members/${memberId}/profile-messages`, { params }),
  getProfileSummary: (memberId) => axios.get(`${API}/members/${memberId}/profile-summary`),
};

// Social Publisher API
export const socialAPI = {
  listAccounts: () => axios.get(`${API}/social/accounts`),
  disconnect: (platform) => axios.delete(`${API}/social/accounts/${platform}`),
  connect: (platform) => axios.get(`${API}/social/connect/${platform}`),
  manualConnect: (platform, payload) => axios.post(`${API}/social/manual-connect/${platform}`, payload),
  uploadMedia: (file, onUploadProgress) => {
    const fd = new FormData();
    fd.append('file', file);
    return axios.post(`${API}/social/uploads`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    });
  },
  publish: (data) => axios.post(`${API}/social/posts`, data),
  previewVideo: (data) => axios.post(`${API}/social/posts/preview`, data),
  history: (limit = 30) => axios.get(`${API}/social/posts`, { params: { limit } }),
  refreshInsights: (postId) => axios.post(`${API}/social/posts/${postId}/refresh-insights`),
  getConfig: () => axios.get(`${API}/social/config`),
  saveConfig: (provider, values) => axios.put(`${API}/social/config/${provider}`, { values }),
  getInsightsSettings: () => axios.get(`${API}/social/insights-settings`),
  saveInsightsSettings: (data) => axios.put(`${API}/social/insights-settings`, data),
  getUploadsCleanupStatus: () => axios.get(`${API}/social/uploads-cleanup`),
  getUploadsCleanupRuns: (limit = 50) =>
    axios.get(`${API}/social/uploads-cleanup-runs`, { params: { limit } }),
  runUploadsCleanupNow: () => axios.post(`${API}/social/uploads-cleanup`),
  previewUploadsCleanup: (retention_days) =>
    axios.get(`${API}/social/uploads-cleanup-preview`, {
      params: retention_days != null ? { retention_days } : {},
    }),
  updateUploadsCleanupSettings: (data) => axios.put(`${API}/social/uploads-cleanup-settings`, data),
  getUploadsUsage: () => axios.get(`${API}/social/uploads-usage`),
  getUploadsLargest: (limit = 10) =>
    axios.get(`${API}/social/uploads-largest`, { params: { limit } }),
  deleteUploadFile: (filename) =>
    axios.delete(`${API}/social/uploads/${encodeURIComponent(filename)}`),
  bulkDeleteUploadFiles: (filenames) =>
    axios.post(`${API}/social/uploads/bulk-delete`, { filenames }),
  listDesignTemplates: () => axios.get(`${API}/social/design-templates`),
  createDesignTemplate: (name, settings) => axios.post(`${API}/social/design-templates`, { name, settings }),
  updateDesignTemplate: (id, payload) => axios.put(`${API}/social/design-templates/${id}`, payload),
  deleteDesignTemplate: (id) => axios.delete(`${API}/social/design-templates/${id}`),
};

// Invoices API
export const invoicesAPI = {
  getAll: (params = {}) => axios.get(`${API}/invoices`, { params }),
  getPage: (params = {}) => axios.get(`${API}/invoices/paged`, { params }),
  getById: (id) => axios.get(`${API}/invoices/${id}`),
  getPaymentNotice: (id) => axios.get(`${API}/invoices/${id}/payment-notice`),
  getRegistrationConsent: (id) => axios.get(`${API}/invoices/${id}/registration-consent`),
  downloadRegistrationConsentPdf: (id, version) => axios.get(`${API}/invoices/${id}/registration-consent/pdf`, { params: version ? { version } : {}, responseType: 'blob' }),
  getRegistrationConsentHistory: (id) => axios.get(`${API}/invoices/${id}/registration-consent/history`),
  signRegistrationConsent: (id, data) => axios.post(`${API}/invoices/${id}/registration-consent`, data),
  createRegistrationConsentLink: (id) => axios.post(`${API}/invoices/${id}/registration-consent-link`),
  getFamilyConsentCandidates: (id) => axios.get(`${API}/invoices/${id}/family-consent-candidates`),
  createFamilyConsentLink: (id, invoiceIds) => axios.post(`${API}/invoices/${id}/family-consent-link`, { invoice_ids: invoiceIds }),
  getRegistrationConsentLinks: (id) => axios.get(`${API}/invoices/${id}/registration-consent-links`),
  markRegistrationConsentWhatsAppOpened: (invoiceId, linkId) => axios.post(`${API}/invoices/${invoiceId}/registration-consent-links/${linkId}/whatsapp-opened`),
  markRegistrationConsentSent: (invoiceId, linkId) => axios.post(`${API}/invoices/${invoiceId}/registration-consent-links/${linkId}/sent`),
  getRegistrationConsentTerms: () => axios.get(`${API}/invoices/registration-consent-terms`),
  updateRegistrationConsentTerms: (data) => axios.put(`${API}/invoices/registration-consent-terms`, data),
  create: (data) => axios.post(`${API}/invoices`, data),
  update: (id, data) => axios.put(`${API}/invoices/${id}`, data),
  pay: (id) => axios.put(`${API}/invoices/${id}/pay`),
  payRemaining: (id, data) => axios.put(`${API}/invoices/${id}/pay`, data),
  recordPayment: (id, data) => axios.post(`${API}/invoices/${id}/payments`, data),
  recordPaymentFollowup: (id, data) => axios.post(`${API}/invoices/${id}/payment-followups`, data),
  cancel: (id) => axios.put(`${API}/invoices/${id}/cancel`),
  restore: (id) => axios.put(`${API}/invoices/${id}/restore`),
  refund: (id, data) => axios.post(`${API}/invoices/${id}/refund`, data),
  delete: (id) => axios.delete(`${API}/invoices/${id}`),
  search: (params = {}) => axios.get(`${API}/invoices/search`, { params }),
  getQR: (id) => axios.get(`${API}/invoices/${id}/qr`),
  toggleCheck: (id) => axios.post(`${API}/invoices/${id}/toggle-check`),
};

// Products/Inventory API
export const productsAPI = {
  getAll: (params = {}) => axios.get(`${API}/products`, { params }),
  create: (data) => axios.post(`${API}/products`, data),
  update: (id, data) => axios.put(`${API}/products/${id}`, data),
  delete: (id) => axios.delete(`${API}/products/${id}`),
  updateStock: (id, quantity) => axios.put(`${API}/products/${id}/stock`, null, { params: { quantity_change: quantity } }),
  getLowStock: () => axios.get(`${API}/products/low-stock`),
};

// Discounts/Coupons API
export const discountsAPI = {
  getAll: (params = {}) => axios.get(`${API}/discounts`, { params }),
  create: (data) => axios.post(`${API}/discounts`, data),
  update: (id, data) => axios.put(`${API}/discounts/${id}`, data),
  delete: (id) => axios.delete(`${API}/discounts/${id}`),
  validate: (code, subtotal, activityIds) => axios.post(`${API}/discounts/validate`, null, {
    params: {
      code,
      subtotal,
      ...(Array.isArray(activityIds) && activityIds.length ? { activity_ids: activityIds.join(',') } : {}),
    },
  }),
};

// Product Invoices API (Store Sales)
export const productInvoicesAPI = {
  getAll: (params = {}) => axios.get(`${API}/product-invoices`, { params }),
  create: (data) => axios.post(`${API}/product-invoices`, data),
  update: (id, data) => axios.put(`${API}/product-invoices/${id}`, data),
  delete: (id) => axios.delete(`${API}/product-invoices/${id}`),
};

// Registration Forms API
export const registrationFormsAPI = {
  getAll: (params = {}) => axios.get(`${API}/registration-forms`, { params }),
  getById: (id) => axios.get(`${API}/registration-forms/${id}`),
  create: (data) => axios.post(`${API}/registration-forms`, data),
  update: (id, data) => axios.put(`${API}/registration-forms/${id}`, data),
  convert: (id) => axios.put(`${API}/registration-forms/${id}/convert`),
  delete: (id) => axios.delete(`${API}/registration-forms/${id}`),
  toggleCheck: (id) => axios.post(`${API}/registration-forms/${id}/toggle-check`),
};

// Credit Notes (Refund Invoices) API
export const creditNotesAPI = {
  getAll: (params = {}) => axios.get(`${API}/credit-notes`, { params }),
  getById: (id) => axios.get(`${API}/credit-notes/${id}`),
  getQR: (id) => axios.get(`${API}/credit-notes/${id}/qr`),
  delete: (id) => axios.delete(`${API}/credit-notes/${id}`),
};

// Payments API
export const paymentsAPI = {
  createCheckout: (invoiceId) => axios.post(`${API}/payments/checkout?invoice_id=${invoiceId}`),
  getStatus: (sessionId) => axios.get(`${API}/payments/status/${sessionId}`),
};

// Reports API
export const reportsAPI = {
  getFinancial: (params = {}) => axios.get(`${API}/reports/financial`, { params }),
  getExpiringSubscriptions: (days = 7, branchFilter = null) => {
    const params = { days };
    if (branchFilter && branchFilter !== 'all') params.branch_filter = branchFilter;
    return axios.get(`${API}/reports/expiring-subscriptions`, { params });
  },
  getNationalities: (branchFilter = null) => {
    const params = {};
    if (branchFilter && branchFilter !== 'all') params.branch_filter = branchFilter;
    return axios.get(`${API}/reports/nationalities`, { params });
  },
};

// Dashboard API
export const dashboardAPI = {
  getStats: (params = {}) => axios.get(`${API}/dashboard/stats`, { params }),
  getActions: (params = {}) => axios.get(`${API}/dashboard/actions`, { params }),
  getSettings: () => axios.get(`${API}/dashboard/settings`),
  saveSettings: (data) => axios.put(`${API}/dashboard/settings`, data),
};

export const dataIntegrityAPI = {
  get: (params = {}) => axios.get(`${API}/data-integrity`, { params }),
};

// Global Search API
export const globalSearchAPI = {
  search: (q, branchFilter) => {
    const params = { q };
    if (branchFilter && branchFilter !== 'all') params.branch_filter = branchFilter;
    return axios.get(`${API}/global-search`, { params });
  },
};

// Seed API
export const seedAPI = {
  seed: () => axios.post(`${API}/seed`),
};

// Tenant (academy) self-service API
// Notifications settings API (admin-only writes)
export const notificationsSettingsAPI = {
  getDailyChecks: () => axios.get(`${API}/notifications/daily-checks-settings`),
  updateDailyChecks: (hour, minute = 0, daysOfWeek) => axios.put(
    `${API}/notifications/daily-checks-settings`,
    daysOfWeek === undefined || daysOfWeek === null
      ? { hour, minute }
      : { hour, minute, days_of_week: daysOfWeek },
  ),
  getDailyChecksStatus: () => axios.get(`${API}/notifications/daily-checks-status`),
  runDailyChecksNow: () => axios.post(`${API}/notifications/daily-checks-run`),
  listOpsAlerts: (params = {}) => axios.get(`${API}/notifications/ops-alerts`, { params }),
  retryOpsAlert: (id) => axios.post(`${API}/notifications/ops-alerts/${id}/retry`),
  clearDeliveredOpsAlerts: (olderThanDays = 7) => axios.post(`${API}/notifications/ops-alerts/clear-delivered`, null, { params: { older_than_days: olderThanDays } }),
  deleteOpsAlert: (id) => axios.delete(`${API}/notifications/ops-alerts/${id}`),
  getOpsAlertsSettings: () => axios.get(`${API}/notifications/ops-alerts-settings`),
  updateOpsAlertsSettings: (payload) => axios.put(`${API}/notifications/ops-alerts-settings`, payload),
  sendTestOpsAlert: () => axios.post(`${API}/notifications/ops-alerts/test`),
};

export const tenantAPI = {
  getBranding: () => axios.get(`${API}/tenant/branding`),
  updateBranding: (data) => axios.patch(`${API}/tenant/branding`, data),
  getOnboardingStatus: () => axios.get(`${API}/tenant/onboarding-status`),
  completeOnboarding: () => axios.post(`${API}/tenant/onboarding-complete`),
  resetOnboarding: () => axios.post(`${API}/tenant/onboarding-reset`),
};

export const publicAPI = {
  getPlans: () => axios.get(`${API}/public/plans`),
  checkSlug: (slug) => axios.get(`${API}/public/check-slug/${encodeURIComponent(slug)}`),
  signup: (data) => axios.post(`${API}/public/signup`, data),
  contact: (data) => axios.post(`${API}/public/contact`, data),
};

export const billingAPI = {
  get: () => axios.get(`${API}/billing`),
  invoices: () => axios.get(`${API}/billing/invoices`),
  updateContact: (data) => axios.patch(`${API}/billing/contact`, data),
  resendConfirmation: (role = 'owner') => axios.post(`${API}/billing/contact/resend`, { role }),
  cancelPendingEmail: (role = 'owner') => axios.delete(`${API}/billing/contact/pending`, { params: { role } }),
  emailLog: (params = {}) => axios.get(`${API}/billing/email-log`, { params }),
  sendTestWelcome: () => axios.post(`${API}/billing/email-log/test-welcome`),
  resendEmailLog: (id) => axios.post(`${API}/billing/email-log/${id}/resend`),
  cancelDelete: () => axios.post(`${API}/billing/cancel-delete`),
  paymentEvents: (params = {}) => axios.get(`${API}/billing/payment-events`, { params }),
};

// Branches API
export const registrationRequestsAPI = {
  getJourney: (id) => axios.get(`${API}/registration-journey/${encodeURIComponent(id)}`),
  createStaff: (data) => axios.post(`${API}/registration-requests`, data),
  overview: (params = {}) => axios.get(`${API}/registration-requests/overview`, { params }),
  assignees: (params = {}) => axios.get(`${API}/registration-requests/assignees`, { params }),
  manage: (id, data) => axios.patch(`${API}/registration-requests/${id}/management`, data),
  createLink: (branchId) => axios.post(`${API}/registration-links/${encodeURIComponent(branchId)}`),
  stopFollowup: (id, reason) => axios.post(`${API}/registration-requests/${id}/followup-stop`, { reason }),
  getAll: (params = {}) => axios.get(`${API}/registration-requests`, { params }),
  getPendingCount: (params = {}) => axios.get(`${API}/registration-requests/count`, { params }),
  updateStatus: (id, status, reason = '') => axios.put(`${API}/registration-requests/${id}`, { status, reason }),
  delete: (id) => axios.delete(`${API}/registration-requests/${id}`),
};

// Campaign inquiries support both staff-led WhatsApp preparation and the
// branch-scoped automation workflow.  The latter always requires a preview
// followed by an explicit confirmation in the UI.
export const campaignInquiriesAPI = {
  getAll: (params = {}) => axios.get(`${API}/campaign-inquiries`, { params }),
  getReplies: (id) => axios.get(`${API}/campaign-inquiries/${id}/replies`),
  create: (data) => axios.post(`${API}/campaign-inquiries`, data),
  preview: (data) => axios.post(`${API}/campaign-inquiries/preview`, data),
  import: (data) => axios.post(`${API}/campaign-inquiries/import`, data),
  update: (id, data) => axios.patch(`${API}/campaign-inquiries/${id}`, data),
  delete: (id) => axios.delete(`${API}/campaign-inquiries/${id}`),
  getAutomationSettings: (branchId) => axios.get(`${API}/campaign-inquiries/automation/settings`, {
    params: { branch_id: branchId },
  }),
  updateAutomationSettings: (data) => axios.patch(`${API}/campaign-inquiries/automation/settings`, data),
  getAutomationStatus: (branchId) => axios.get(`${API}/campaign-inquiries/automation/status`, {
    params: { branch_id: branchId },
  }),
  previewAutomation: (data) => axios.post(`${API}/campaign-inquiries/automation/preview`, data),
  confirmAutomation: (data) => axios.post(`${API}/campaign-inquiries/automation/confirm`, data),
  stopAutomation: (id) => axios.post(`${API}/campaign-inquiries/${id}/automation/stop`, {}),
};

// Marketers (Affiliates) API
export const marketersAPI = {
  getAll: (params = {}) => axios.get(`${API}/marketers`, { params }),
  getById: (id) => axios.get(`${API}/marketers/${id}`),
  create: (data) => axios.post(`${API}/marketers`, data),
  update: (id, data) => axios.put(`${API}/marketers/${id}`, data),
  delete: (id) => axios.delete(`${API}/marketers/${id}`),
  commissions: (id) => axios.get(`${API}/marketers/${id}/commissions`),
  payout: (id, data) => axios.post(`${API}/marketers/${id}/payout`, data),
  analytics: (params = {}) => axios.get(`${API}/marketers/analytics`, { params }),
  funnel: (params = {}) => axios.get(`${API}/marketers/funnel`, { params }),
  portalToken: (id, regenerate = false) => axios.post(`${API}/marketers/${id}/portal-token`, null, { params: { regenerate } }),
};

export const branchesAPI = {
  getAll: () => axios.get(`${API}/branches`),
  getById: (id) => axios.get(`${API}/branches/${id}`),
  getVenues: (id) => axios.get(`${API}/branches/${id}/venues`),
  updateVenues: (id, venues) => axios.put(`${API}/branches/${id}/venues`, { venues }),
  create: (data) => axios.post(`${API}/branches`, data),
  update: (id, data) => axios.put(`${API}/branches/${id}`, data),
  delete: (id) => axios.delete(`${API}/branches/${id}`),
  getWhatsAppCloud: (id) => axios.get(`${API}/whatsapp/branch-cloud/${id}`),
  updateWhatsAppCloud: (id, data) => axios.put(`${API}/whatsapp/branch-cloud/${id}`, data),
  getProviderStatus: (id) => axios.get(`${API}/whatsapp/branch-provider/${id}/status`),
  getProviderQuality: (id) => axios.get(`${API}/whatsapp/branch-provider/${id}/quality`),
  getProviderQr: (id) => axios.get(`${API}/whatsapp/branch-provider/${id}/qr`, { responseType: 'blob' }),
  providerSessionAction: (id, action) => axios.post(`${API}/whatsapp/branch-provider/${id}/session/${action}`),
  configureProviderWebhook: (id) => axios.post(`${API}/whatsapp/branch-provider/${id}/webhook`),
  testProvider: (id, phone, message) => axios.post(`${API}/whatsapp/branch-provider/${id}/test`, { phone, message }),
  testWhatsAppCloud: (id, phone, message) => axios.post(
    `${API}/whatsapp/branch-cloud/${id}/test`,
    { phone, message }
  ),
};

// Export API
export const exportAPI = {
  members: (params = {}) => `${API}/export/members?format=xlsx&${new URLSearchParams(params).toString()}`,
  membersPdf: (params = {}) => `${API}/export/members-pdf?${new URLSearchParams(params).toString()}`,
  invoices: (params = {}) => `${API}/export/invoices?format=xlsx&${new URLSearchParams(params).toString()}`,
  invoicesPdf: (params = {}) => `${API}/export/invoices-pdf?${new URLSearchParams(params).toString()}`,
  reports: (params = {}) => `${API}/export/reports?format=xlsx&${new URLSearchParams(params).toString()}`,
  allData: () => `${API}/export/all-data`,
};

// Backup API
export const backupAPI = {
  create: () => axios.post(`${API}/backup/create?token=${localStorage.getItem('token')}`),
  list: () => axios.get(`${API}/backup/list?token=${localStorage.getItem('token')}`),
  download: (filename) => `${API}/backup/download/${filename}?token=${localStorage.getItem('token')}`,
  restore: (filename) => axios.post(`${API}/backup/restore/${filename}?token=${localStorage.getItem('token')}`),
  delete: (filename) => axios.delete(`${API}/backup/${filename}?token=${localStorage.getItem('token')}`),
  upload: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return axios.post(`${API}/backup/upload?token=${localStorage.getItem('token')}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  recoverSeptemberMembers: (file, apply = false) => {
    const formData = new FormData();
    formData.append('file', file);
    return axios.post(`${API}/backup/recover-september-members?token=${localStorage.getItem('token')}&apply=${apply}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

// Chart of Accounts API
export const accountsAPI = {
  getAll: (params = {}) => axios.get(`${API}/accounts`, { params }),
  create: (data) => axios.post(`${API}/accounts`, data),
  update: (id, data) => axios.put(`${API}/accounts/${id}`, data),
  delete: (id) => axios.delete(`${API}/accounts/${id}`),
  seedDefault: () => axios.post(`${API}/accounts/seed-default`),
};

// Suppliers API
export const suppliersAPI = {
  getAll: (params = {}) => axios.get(`${API}/suppliers`, { params }),
  getById: (id) => axios.get(`${API}/suppliers/${id}`),
  create: (data) => axios.post(`${API}/suppliers`, data),
  update: (id, data) => axios.put(`${API}/suppliers/${id}`, data),
  delete: (id) => axios.delete(`${API}/suppliers/${id}`),
  getStatement: (id, params = {}) => axios.get(`${API}/suppliers/${id}/statement`, { params }),
};

// Purchase Invoices API
export const purchaseInvoicesAPI = {
  getAll: (params = {}) => axios.get(`${API}/purchase-invoices`, { params }),
  getById: (id) => axios.get(`${API}/purchase-invoices/${id}`),
  create: (data) => axios.post(`${API}/purchase-invoices`, data),
  update: (id, data) => axios.put(`${API}/purchase-invoices/${id}`, data),
  delete: (id) => axios.delete(`${API}/purchase-invoices/${id}`),
};

// Supplier Payments API
export const supplierPaymentsAPI = {
  getAll: (params = {}) => axios.get(`${API}/supplier-payments`, { params }),
  create: (data) => axios.post(`${API}/supplier-payments`, data),
};

// Journal Entries API
export const journalEntriesAPI = {
  getAll: (params = {}) => axios.get(`${API}/journal-entries`, { params }),
  getById: (id) => axios.get(`${API}/journal-entries/${id}`),
  create: (data) => axios.post(`${API}/journal-entries`, data),
  update: (id, data) => axios.put(`${API}/journal-entries/${id}`, data),
  delete: (id) => axios.delete(`${API}/journal-entries/${id}`),
};

// Accounting Reports API
export const accountingReportsAPI = {
  getJournalEntriesReport: (params = {}) => axios.get(`${API}/reports/journal-entries`, { params }),
  getSuppliersBalance: (params = {}) => axios.get(`${API}/reports/suppliers-balance`, { params }),
  getPurchasesReport: (params = {}) => axios.get(`${API}/reports/purchases`, { params }),
  getSalesReport: (params = {}) => axios.get(`${API}/reports/sales`, { params }),
  getVatReport: (params = {}) => axios.get(`${API}/reports/vat`, { params }),
  getVatDetails: (params = {}) => axios.get(`${API}/reports/vat/details`, { params }),
};

// Export Accounting API
export const exportAccountingAPI = {
  sales: (params = {}) => `${API}/export/sales?${new URLSearchParams(params).toString()}`,
  purchases: (params = {}) => `${API}/export/purchases?${new URLSearchParams(params).toString()}`,
  vat: (params = {}) => `${API}/export/vat?${new URLSearchParams(params).toString()}`,
  internalExpenses: (params = {}) => `${API}/export/internal-expenses?${new URLSearchParams(params).toString()}`,
};

// Notifications API
export const notificationsAPI = {
  getAll: (params = {}) => axios.get(`${API}/notifications`, { params }),
  getUnreadCount: () => axios.get(`${API}/notifications/unread-count`),
  markAsRead: (id) => axios.put(`${API}/notifications/${id}/read`),
  markAllAsRead: () => axios.put(`${API}/notifications/mark-all-read`),
  delete: (id) => axios.delete(`${API}/notifications/${id}`),
  checkRenewals: () => axios.post(`${API}/notifications/check-renewals`),
  getExpiringSubscriptions: (params = {}) => axios.get(`${API}/notifications/expiring-subscriptions`, { params }),
  checkAdsExpiry: () => axios.post(`${API}/notifications/check-ads-expiry`),
  getAdsStatus: () => axios.get(`${API}/notifications/ads-status`)
};

// Internal Expenses (Petty Cash) API
export const internalExpensesAPI = {
  getAll: (params = {}) => axios.get(`${API}/internal-expenses`, { params }),
  getReceipt: (id) => axios.get(`${API}/internal-expenses/${encodeURIComponent(id)}/receipt`, { responseType: 'blob' }),
  getSummary: (params = {}) => axios.get(`${API}/internal-expenses/summary`, { params }),
  getTypes: () => axios.get(`${API}/internal-expenses/types`),
  getPendingCount: (params = {}) => axios.get(`${API}/internal-expenses/pending-count`, { params }),
  create: (formData) => axios.post(`${API}/internal-expenses`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  update: (id, formData) => axios.put(`${API}/internal-expenses/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  updateStatus: (id, status) => axios.put(`${API}/internal-expenses/${id}/status`, null, { params: { status } }),
  postToAccounting: (data) => axios.post(`${API}/internal-expenses/post-to-accounting`, data),
  delete: (id) => axios.delete(`${API}/internal-expenses/${id}`),
};

// Internal Expense Payments API (مدفوعات المصروفات الداخلية)
export const internalExpensePaymentsAPI = {
  getAll: (params = {}) => axios.get(`${API}/internal-expense-payments`, { params }),
  getSummary: (params = {}) => axios.get(`${API}/internal-expense-payments/summary`, { params }),
  create: (formData) => axios.post(`${API}/internal-expense-payments`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  update: (id, formData) => axios.put(`${API}/internal-expense-payments/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  delete: (id) => axios.delete(`${API}/internal-expense-payments/${id}`),
};

// Attendance API
export const attendanceAPI = {
  getAll: (params = {}) => axios.get(`${API}/attendance`, { params }),
  getByActivity: (activityId, date) => axios.get(`${API}/attendance/by-activity/${activityId}`, { params: { date } }),
  record: (data) => axios.post(`${API}/attendance`, data),
  recordBulk: (data) => axios.post(`${API}/attendance/bulk`, data),
  quickSearch: (searchTerm, branchId = null) => axios.get(`${API}/attendance/quick-search/${encodeURIComponent(searchTerm)}`, { params: branchId && branchId !== 'all' ? { branch_filter: branchId } : {} }),
  quickSearchMulti: (searchTerm, branchId = null) => axios.get(`${API}/attendance/quick-search-multi/${encodeURIComponent(searchTerm)}`, { params: branchId && branchId !== 'all' ? { branch_filter: branchId } : {} }),
  quickAttendance: (memberCode, activityId) => axios.post(`${API}/attendance/quick?member_code=${memberCode}&activity_id=${activityId}`),
  qrCheckin: (memberCode, activityId, force = false, method = null) => {
    let url = `${API}/attendance/qr-checkin?member_code=${encodeURIComponent(memberCode)}`;
    if (activityId) url += `&activity_id=${encodeURIComponent(activityId)}`;
    if (force) url += `&force=true`;
    if (method) url += `&method=${encodeURIComponent(method)}`;
    return axios.post(url);
  },
  getTodaySummary: (params = {}) => axios.get(`${API}/attendance/today-summary`, { params }),
  getLevelsBoard: (params = {}) => axios.get(`${API}/attendance/levels-board`, { params }),
  getMemberReport: (memberId, params = {}) => axios.get(`${API}/attendance/member/${memberId}/report`, { params }),
  getActivityReport: (activityId, params = {}) => axios.get(`${API}/attendance/activity/${activityId}/report`, { params }),
  getSessionQuota: (memberId, activityId, includePeriods = false) => {
    let url = `${API}/attendance/session-quota/${memberId}`;
    if (activityId) url += `?activity_id=${encodeURIComponent(activityId)}`;
    return axios.get(url, includePeriods ? { params: { include_periods: true } } : undefined);
  },
  getSessionQuotaAlerts: (branchFilter) => axios.get(`${API}/attendance/session-quota-alerts`, { params: { branch_filter: branchFilter } }),
  delete: (id) => axios.delete(`${API}/attendance/${id}`),
  updateDate: (id, date) => axios.patch(`${API}/attendance/${id}/date`, { date }),
  export: (params = {}) => {
    const token = localStorage.getItem('token');
    const queryParams = new URLSearchParams({ token, ...params }).toString();
    return `${API}/export/attendance?${queryParams}`;
  },
  exportSummary: (params = {}) => {
    const token = localStorage.getItem('token');
    const queryParams = new URLSearchParams({ token, ...params }).toString();
    return `${API}/export/attendance?${queryParams}`;
  }
};

// Schedule/Timetable API
export const schedulesAPI = {
  getAll: (params = {}) => axios.get(`${API}/schedules`, { params }),
  getWeekly: (params = {}) => axios.get(`${API}/schedules/weekly`, { params }),
  getActivitiesWithMembers: (params = {}) => axios.get(`${API}/schedules/activities-with-members`, { params }),
  getByActivity: (activityId) => axios.get(`${API}/schedules/by-activity/${activityId}`)
};

// Activity Notes API
export const activityNotesAPI = {
  create: (data) => axios.post(`${API}/activity-notes`, data),
  getByActivity: (activityId) => axios.get(`${API}/activity-notes/${activityId}`),
  getCounts: () => axios.get(`${API}/activity-notes/counts/all`),
  getRecent: (limit = 10) => axios.get(`${API}/activity-notes/recent`, { params: { limit } }),
  delete: (noteId) => axios.delete(`${API}/activity-notes/${noteId}`)
};

// Bank Reports API
export const bankReportsAPI = {
  getAll: (params = {}) => axios.get(`${API}/bank-reports`, { params }),
  getByMonth: (month, year, branchId) => axios.get(`${API}/bank-reports/${month}/${year}`, { params: { branch_id: branchId } }),
  save: (data) => axios.post(`${API}/bank-reports`, data),
  delete: (id) => axios.delete(`${API}/bank-reports/${id}`)
};

// Advertisements API
export const advertisementsAPI = {
  getAll: (params = {}) => axios.get(`${API}/advertisements`, { params }),
  getPublic: (params = {}) => axios.get(`${API}/advertisements/public`, { params }),
  getById: (id) => axios.get(`${API}/advertisements/${id}`),
  create: (data) => axios.post(`${API}/advertisements`, data),
  update: (id, data) => axios.put(`${API}/advertisements/${id}`, data),
  delete: (id) => axios.delete(`${API}/advertisements/${id}`),
  uploadBanner: (formData) => axios.post(`${API}/advertisements/upload-banner`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  recordView: (id) => axios.post(`${API}/advertisements/${id}/view`),
  recordClick: (id) => axios.post(`${API}/advertisements/${id}/click`),
  toggle: (id) => axios.put(`${API}/advertisements/${id}/toggle`),
  getStats: (params = {}) => axios.get(`${API}/advertisements/stats/summary`, { params })
};

// Daily Videos API
export const dailyVideosAPI = {
  getAll: (params = {}) => axios.get(`${API}/daily-videos`, { params }),
  getById: (id) => axios.get(`${API}/daily-videos/${id}`),
  create: (data) => axios.post(`${API}/daily-videos`, data),
  update: (id, data) => axios.put(`${API}/daily-videos/${id}`, data),
  delete: (id) => axios.delete(`${API}/daily-videos/${id}`),
  getToday: (params = {}) => axios.get(`${API}/daily-videos/today`, { params }),
  getWeek: (params = {}) => axios.get(`${API}/daily-videos/week`, { params }),
  getByDate: (date, params = {}) => axios.get(`${API}/daily-videos/by-date/${date}`, { params }),
  getCalendar: (year, month, params = {}) => axios.get(`${API}/daily-videos/calendar/${year}/${month}`, { params }),
  getByActivity: (activityId, limit = 10) => axios.get(`${API}/daily-videos/activity/${activityId}/videos`, { params: { limit } }),
  recordView: (id) => axios.post(`${API}/daily-videos/${id}/view`),
  getViewers: (id) => axios.get(`${API}/daily-videos/${id}/viewers`),
  getStats: (params = {}) => axios.get(`${API}/daily-videos/stats/summary`, { params })
};

export const pushNotificationsAPI = {
  getSubscribersCount: () => axios.get(`${API}/push-notifications/subscribers-count`),
  getSubscribersList: () => axios.get(`${API}/push-notifications/subscribers-list`),
  broadcast: (data) => axios.post(`${API}/push-notifications/broadcast`, data),
  pruneInactive: (retentionDays) => axios.post(
    `${API}/push-notifications/prune-inactive`,
    null,
    (retentionDays !== undefined && retentionDays !== null && retentionDays !== '')
      ? { params: { retention_days: retentionDays } }
      : undefined
  ),
  createMemberNotification: (data) => axios.post(`${API}/member-notifications`, data),
  getMembersActiveStatus: (memberIds) => axios.post(`${API}/members/active-status`, { member_ids: memberIds }),
};

export const messagesAPI = {
  send: (data) => axios.post(`${API}/messages`, data),
  getAll: (params = {}) => axios.get(`${API}/messages`, { params }),
  getConversations: () => axios.get(`${API}/messages/conversations`),
  getThread: (memberId) => axios.get(`${API}/messages/thread/${memberId}`),
  reply: (memberId, data) => axios.post(`${API}/messages/thread/${memberId}/reply`, data),
  getUnreadCount: () => axios.get(`${API}/messages/unread-count`),
  delete: (id) => axios.delete(`${API}/messages/${id}`),
};

export const dayExtensionsAPI = {
  getClosures: (params = {}) => axios.get(`${API}/day-extensions/closures`, { params }),
  createClosure: (data) => axios.post(`${API}/day-extensions/closures`, data),
  deleteClosure: (id) => axios.delete(`${API}/day-extensions/closures/${id}`),
  applyExtension: (data) => axios.post(`${API}/day-extensions/apply`, data),
  manualExtension: (data) => axios.post(`${API}/day-extensions/manual`, data),
  getLogs: () => axios.get(`${API}/day-extensions/logs`),
  getAvailableTimes: () => axios.get(`${API}/day-extensions/available-times`),
};

export default {
  auth: authAPI,
  activities: activitiesAPI,
  coaches: coachesAPI,
  members: membersAPI,
  invoices: invoicesAPI,
  payments: paymentsAPI,
  reports: reportsAPI,
  dashboard: dashboardAPI,
  seed: seedAPI,
  branches: branchesAPI,
  export: exportAPI,
  accounts: accountsAPI,
  suppliers: suppliersAPI,
  purchaseInvoices: purchaseInvoicesAPI,
  supplierPayments: supplierPaymentsAPI,
  journalEntries: journalEntriesAPI,
  accountingReports: accountingReportsAPI,
  exportAccounting: exportAccountingAPI,
  notifications: notificationsAPI,
  messages: messagesAPI,
  dailyLedger: {
    getSummary: (date, branchFilter) => axios.get(`${API}/daily-ledger/summary`, { params: { date, branch_filter: branchFilter } }),
    getComparison: (date, branchFilter) => axios.get(`${API}/daily-ledger/comparison`, { params: { date, branch_filter: branchFilter } }),
    getCalendar: (month, branchFilter) => axios.get(`${API}/daily-ledger/calendar`, { params: { month, branch_filter: branchFilter } }),
    getExpenses: (params) => axios.get(`${API}/daily-ledger/expenses`, { params }),
    createExpense: (data) => axios.post(`${API}/daily-ledger/expenses`, data),
    updateExpense: (id, data) => axios.put(`${API}/daily-ledger/expenses/${id}`, data),
    deleteExpense: (id) => axios.delete(`${API}/daily-ledger/expenses/${id}`),
    getCategories: () => axios.get(`${API}/daily-ledger/categories`),
  },
  dayExtensions: dayExtensionsAPI,
  get: (url) => axios.get(`${API}${url}`),
  post: (url, data) => axios.post(`${API}${url}`, data),
  put: (url, data) => axios.put(`${API}${url}`, data),
  delete: (url) => axios.delete(`${API}${url}`),
};

export const freezesAPI = {
  create: (data) => axios.post(`${API}/freezes`, data),
  cancel: (freezeId) => axios.post(`${API}/freezes/${freezeId}/cancel`),
  getMemberFreezes: (memberId) => axios.get(`${API}/freezes/member/${memberId}`),
  getActiveFreezes: () => axios.get(`${API}/freezes/active`),
  getMemberStats: (memberId) => axios.get(`${API}/freezes/member/${memberId}/stats`),
};

export const paymentVouchersAPI = {
  getAll: (params = {}) => axios.get(`${API}/payment-vouchers`, { params }),
  getBeneficiaries: (params = {}) => axios.get(`${API}/payment-vouchers/beneficiaries`, { params }),
  create: (data) => axios.post(`${API}/payment-vouchers`, data),
  update: (id, data) => axios.put(`${API}/payment-vouchers/${id}`, data),
  updateStatus: (id, status) => axios.put(`${API}/payment-vouchers/${id}`, { status }),
  delete: (id) => axios.delete(`${API}/payment-vouchers/${id}`),
};

export const rentalsAPI = {
    getLaneSlots: (params = {}) => axios.get(`${API}/rentals/lane-slots`, { params }),
    updateLaneSlots: (data) => axios.put(`${API}/rentals/lane-slots`, data),
  getCoaches: (params = {}) => axios.get(`${API}/rentals/coaches`, { params }),
  createCoach: (data) => axios.post(`${API}/rentals/coaches`, data),
  updateCoach: (id, data) => axios.put(`${API}/rentals/coaches/${id}`, data),
  deleteCoach: (id) => axios.delete(`${API}/rentals/coaches/${id}`),
  getBookings: (params = {}) => axios.get(`${API}/rentals/bookings`, { params }),
  getBookingExtensionTemplate: (id) => axios.get(`${API}/rentals/bookings/${id}/extension-template`),
  createBooking: (data) => axios.post(`${API}/rentals/bookings`, data),
  previewBooking: (data) => axios.post(`${API}/rentals/bookings/preview`, data),
  updateBooking: (id, data) => axios.put(`${API}/rentals/bookings/${id}`, data),
  changeBookingSchedule: (id, data) => axios.put(`${API}/rentals/bookings/${id}/schedule`, data),
  deleteBooking: (id) => axios.delete(`${API}/rentals/bookings/${id}`),
  getPayments: (params = {}) => axios.get(`${API}/rentals/payments`, { params }),
  createPayment: (data) => axios.post(`${API}/rentals/payments`, data),
  deletePayment: (id) => axios.delete(`${API}/rentals/payments/${id}`),
  getReport: (params = {}) => axios.get(`${API}/rentals/report`, { params }),
};

export const auditAPI = {
  list: (params = {}) => axios.get(`${API}/audit`, { params }),
  listActions: () => axios.get(`${API}/audit/actions`),
  exportUrl: (params = {}) => {
    const token = localStorage.getItem('token') || '';
    const sp = new URLSearchParams({ ...params, token });
    return `${API}/audit/export?${sp.toString()}`;
  },
};

export const tenantDataAPI = {
  exportUrl: () => {
    const token = localStorage.getItem('token') || '';
    return `${API}/tenant/export-data?token=${encodeURIComponent(token)}`;
  },
};

export const whatsappAPI = {
  getClassReminderSuppressions: () => axios.get(`${API}/whatsapp/class-reminder-suppressions`),
  previewClassReminderSuppression: (data) => axios.post(`${API}/whatsapp/class-reminder-suppressions/preview`, data),
  addClassReminderSuppression: (data) => axios.post(`${API}/whatsapp/class-reminder-suppressions`, data),
  deleteClassReminderSuppression: (id) => axios.delete(`${API}/whatsapp/class-reminder-suppressions/${id}`),
  getStatus: () => axios.get(`${API}/whatsapp/status`),
  getSettings: () => axios.get(`${API}/whatsapp/settings`),
  updateBranchReminderEnabled: (branch_id, enabled) => axios.put(`${API}/whatsapp/settings/branch-enabled`, { branch_id, enabled }),
  updateBranchNotification: (branch_id, channel, enabled) => axios.put(`${API}/whatsapp/settings/branch-notification`, { branch_id, channel, enabled }),
  updateSettings: (data) => axios.put(`${API}/whatsapp/settings`, data),
  sendTest: (phone, message) => axios.post(`${API}/whatsapp/test`, { phone, message }),
  sendNow: (data) => axios.post(`${API}/whatsapp/send-now`, data),
  previewReminders: (data) => axios.post(`${API}/whatsapp/send-now/preview`, data),
  disconnect: () => axios.post(`${API}/whatsapp/disconnect`),
  getLogs: (limit = 50, branch_filter = 'all') =>
    axios.get(`${API}/whatsapp/logs`, { params: { limit, branch_filter } }),
  getTargetCount: () => axios.get(`${API}/whatsapp/target-count`),
  getLastReminders: () => axios.get(`${API}/whatsapp/renewal-reminders/last`),
  getLastRemindersFiltered: (items) =>
    axios.post(`${API}/whatsapp/renewal-reminders/last`, { items: items || [] }),
  getReminderTemplate: () =>
    axios.get(`${API}/whatsapp/renewal-reminders/template`),
  getWelcomeTemplate: () =>
    axios.get(`${API}/whatsapp/welcome-template`),
  sendBulkReminders: (items, options = {}) => {
    const params = options.logOnly ? '?log_only=true' : '';
    return axios.post(`${API}/whatsapp/renewal-reminders/send${params}`, { items });
  },
  getBranchCloudAvailability: (branchId) =>
    axios.get(`${API}/whatsapp/branch-cloud/${branchId}/availability`),
  sendBranchCloudBulk: (branchId, recipients, idempotencyKey, metadata = {}) =>
    axios.post(`${API}/whatsapp/branch-cloud/send-bulk`, {
      branch_id: branchId,
      recipients,
      idempotency_key: idempotencyKey,
      campaign_id: metadata.campaign_id || null,
      campaign_title: metadata.campaign_title || '',
      dispatch_source: metadata.dispatch_source || 'campaign',
      branch_name: metadata.branch_name || '',
      ...(metadata.daily_recipients ? {
        daily_recipients: metadata.daily_recipients,
        start_date: metadata.start_date,
        send_time: metadata.send_time,
      } : {})
    }),
  sendBranchCloudBulkMedia: (formData, metadata = {}) => {
    // Keep the multipart contract explicit for callers that build their own
    // FormData. WhatsAppBulkPage appends these fields before calling this
    // method so its request can also be inspected/tested without axios.
    const hasField = key => typeof formData.get === 'function' && formData.get(key);
    if (metadata.campaign_id !== undefined && !hasField('campaign_id')) {
      formData.append('campaign_id', metadata.campaign_id || '');
    }
    if (metadata.campaign_title !== undefined && !hasField('campaign_title')) {
      formData.append('campaign_title', metadata.campaign_title || '');
    }
    if (metadata.branch_name !== undefined && !hasField('branch_name')) {
      formData.append('branch_name', metadata.branch_name || '');
    }
    return axios.post(`${API}/whatsapp/branch-cloud/send-bulk-media`, formData);
  },
  listBranchCloudJobs: (branchId) =>
    axios.get(`${API}/whatsapp/branch-cloud/jobs`, { params: { branch_id: branchId } }),
  getBranchCloudJob: (branchId, jobId) =>
    axios.get(`${API}/whatsapp/branch-cloud/jobs/${encodeURIComponent(jobId)}`, { params: { branch_id: branchId } }),
  getBranchCloudJobReport: (branchId, jobId) =>
    axios.get(`${API}/whatsapp/branch-cloud/jobs/${encodeURIComponent(jobId)}/report`, {
      params: { branch_id: branchId }
    }),
  downloadBranchCloudJobReport: (branchId, jobId) =>
    axios.get(`${API}/whatsapp/branch-cloud/jobs/${encodeURIComponent(jobId)}/report.xlsx`, {
      params: { branch_id: branchId },
      responseType: 'blob'
    }),
  // Kept as a descriptive alias for callers that want to make the file
  // format explicit. Both methods use the authenticated axios instance.
  getBranchCloudJobReportXlsx: (branchId, jobId) =>
    axios.get(`${API}/whatsapp/branch-cloud/jobs/${encodeURIComponent(jobId)}/report.xlsx`, {
      params: { branch_id: branchId },
      responseType: 'blob'
    }),
  cancelBranchCloudJob: (branchId, jobId) =>
    axios.post(`${API}/whatsapp/branch-cloud/jobs/${encodeURIComponent(jobId)}/cancel`, null, { params: { branch_id: branchId } }),
  reconcileBranchCloudLane: (branchId) =>
    axios.post(`${API}/whatsapp/branch-cloud/jobs/reconcile-lane`, null, {
      params: { branch_id: branchId, confirmed_no_dispatch_risk: true }
    }),
  enqueueClosureNotices: (data) =>
    axios.post(`${API}/day-extensions/closure-notices`, data),
  listCampaigns: (branchId) =>
    axios.get(`${API}/whatsapp/campaigns`, { params: { branch_id: branchId } }),
  getCampaign: (campaignId, branchId) =>
    axios.get(`${API}/whatsapp/campaigns/${encodeURIComponent(campaignId)}`, { params: { branch_id: branchId } }),
  getCampaignOfferResponses: (campaignId, branchId) =>
    axios.get(`${API}/whatsapp/campaigns/${encodeURIComponent(campaignId)}/offer-responses`, { params: { branch_id: branchId } }),
  previewCampaignAudience: (branchId, audience) =>
    axios.get(`${API}/whatsapp/campaigns/audience-preview`, { params: { branch_id: branchId, audience } }),
  createCampaign: (formData) =>
    axios.post(`${API}/whatsapp/campaigns`, formData),
  updateCampaign: (campaignId, formData) =>
    axios.put(`${API}/whatsapp/campaigns/${encodeURIComponent(campaignId)}`, formData),
  deleteCampaign: (campaignId, branchId) =>
    axios.delete(`${API}/whatsapp/campaigns/${encodeURIComponent(campaignId)}`, { params: { branch_id: branchId } }),
  getCampaignAttachment: (campaignId, branchId, index = 0) =>
    axios.get(`${API}/whatsapp/campaigns/${encodeURIComponent(campaignId)}/attachment`, {
      params: { branch_id: branchId, index },
      responseType: 'blob'
    }),
  getMetaWebhookInfo: () => axios.get(`${API}/whatsapp/meta-webhook-info`),
  getCloudInboxConversations: (branchFilter = 'all', unreadOnly = false, needsReplyOnly = false, search = '') => {
    const query = new URLSearchParams();
    if (branchFilter) {
      query.set('branch_filter', branchFilter);
    }
    if (unreadOnly) query.set('unread_only', 'true');
    if (needsReplyOnly) query.set('needs_reply_only', 'true');
    if (search) query.set('search', search);
    const params = query.toString() ? `?${query.toString()}` : '';
    return axios.get(`${API}/whatsapp/cloud-inbox/conversations${params}`);
  },
  getCloudInboxThread: (conversationId) =>
    axios.get(`${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}`),
  markCloudPhoneRead: (conversationId) =>
    axios.post(`${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/mark-phone-read`),
  markCloudPhoneUnread: (conversationId) =>
    axios.post(`${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/mark-phone-unread`),
  syncCloudInboxPhoneReplies: (conversationId) =>
    axios.post(`${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/sync-phone-replies`),
  syncCloudPhoneBranch: (branchId) =>
    axios.post(`${API}/whatsapp/cloud-inbox/phone-sync/${encodeURIComponent(branchId)}`),
  getCloudPhoneHistory: (conversationId, page) =>
    axios.get(`${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/phone-history`, { params: { page } }),
  getCloudInboxMedia: (messageId) =>
    axios.get(`${API}/whatsapp/cloud-inbox/media/${encodeURIComponent(messageId)}`, { responseType: 'blob' }),
  retryCloudInboxMediaArchive: (messageId) =>
    axios.post(`${API}/whatsapp/cloud-inbox/media/${encodeURIComponent(messageId)}/archive-retry`),
  recoverCloudInboxMessageText: (messageId) =>
    axios.post(`${API}/whatsapp/cloud-inbox/messages/${encodeURIComponent(messageId)}/recover-text`),
  deleteCloudInboxMediaArchive: (messageId) =>
    axios.delete(`${API}/whatsapp/cloud-inbox/media/${encodeURIComponent(messageId)}/archive`),
  replyCloudInbox: (conversationId, body) =>
    axios.post(`${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/reply`, { body }),
  sendCloudInboxMedia: (conversationId, formData) =>
    axios.post(
      `${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/media`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    ),
  sendCloudInboxVoice: (conversationId, formData) =>
    axios.post(
      `${API}/whatsapp/cloud-inbox/conversations/${encodeURIComponent(conversationId)}/voice`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    ),
  getReminderHistory: (filters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.append(k, v);
    });
    return axios.get(`${API}/whatsapp/renewal-reminders/history?${params.toString()}`);
  },
  reminderHistoryExportUrl: (filters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.append(k, v);
    });
    return `${API}/whatsapp/renewal-reminders/history/export?${params.toString()}`;
  },
};
