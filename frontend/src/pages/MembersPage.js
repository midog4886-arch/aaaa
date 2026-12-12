import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { Layout } from '../components/Layout';
import { getMemberQRValue } from '../utils/memberQR';
import { attendanceForPeriod, attendanceRecordsForPeriod, periodIsReadOnly, canRecordToday, sortAttendancePeriods } from '../utils/attendancePeriods';
import { NationalitySelect } from '../components/NationalitySelect';
import MemberAvatar from '../components/MemberAvatar';
import ScheduleDaysTimeEditor, { buildMemberSchedule } from '../components/ScheduleDaysTimeEditor';
import { calcEndDate } from './invoices/hooks/useInvoiceForm';
import { fetchOriginalActivityDates, applyOriginalDates } from './invoices/cardDates';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import ProfileOverview from '../components/member-profile/ProfileOverview';
import ProfileFeed from '../components/member-profile/ProfileFeed';
import MemberEditHistoryDialog from '../components/members/MemberEditHistoryDialog';
import SessionTransferDialog from '../components/members/SessionTransferDialog';
import MemberSessionTransfers from '../components/members/MemberSessionTransfers';
import ScheduleChangeReviewDialog from '../components/members/ScheduleChangeReviewDialog';
import { activityWeekdaysChanged, scheduleChangeError } from '../utils/memberScheduleChange';
import { closureCompensatedMember } from '../utils/memberClosureStatus';
import { matchesLegacyFreezePeriod } from '../utils/legacyFreezePeriod';
 
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../components/ui/command';
import { Textarea } from '../components/ui/textarea';
import { membersAPI, activitiesAPI, coachesAPI, exportAPI, invoicesAPI, attendanceAPI, levelsAPI, productInvoicesAPI, freezesAPI, tournamentsAPI, whatsappAPI, dayExtensionsAPI, branchesAPI, discountsAPI } from '../services/api';
import { whatsappChatUrl } from '../utils/whatsapp';
import { toast } from 'sonner';
import { 
  Plus, 
  Search, 
  Edit, 
  Trash2, 
  User,
  Phone,
  Calendar,
  Activity,
  Eye,
  X,
  Loader2,
  Download,
  Receipt,
  Printer,
  RefreshCcw,
  AlertTriangle,
  History,
  Clock,
  CreditCard,
  QrCode,
  ChevronDown,
  Check,
  Filter,
  ShoppingBag,
  Package,
  Snowflake,
  PlayCircle,
  Trophy,
  CheckCircle,
  XCircle,
  Circle,
  Bell,
  ArrowRightLeft,
  Crown
} from 'lucide-react';

export const MembersPage = () => {
  const { t, language } = useLanguage();
  const { selectedBranchId, isAdmin, user } = useAuth();
  const canAddMember = isAdmin || (user?.permissions || []).includes('members-create');
  const canViewPhones = isAdmin || (user?.permissions || []).includes('member-phones');
  const canAddActivity = isAdmin || (user?.permissions || []).includes('members-add-activity');
  const canRenewActivity = isAdmin || (user?.permissions || []).includes('renewals') || (user?.permissions || []).includes('members-add-activity');
  const canDeleteAttendance = isAdmin || (user?.permissions || []).includes('attendance-delete');
  const canViewProfileMessages = isAdmin || (user?.permissions || []).includes('messages');
  const canViewOverviewFinancials = isAdmin || (user?.permissions || []).includes('invoices-view');
  const canViewOverviewAttendance = isAdmin || (user?.permissions || []).includes('attendance-view');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [members, setMembers] = useState([]);
  // Manual selection set used by the empty-circle indicator on each
  // member row. The admin clicks the circle to mark / unmark a member;
  // the meaning of the mark is intentionally left to the admin.
  const [markedMemberIds, setMarkedMemberIds] = useState(() => new Set());
  const [branchesList, setBranchesList] = useState([]);
  const [welcomeTemplate, setWelcomeTemplate] = useState('');
  const [transferDialog, setTransferDialog] = useState(null); // { mode:'single'|'bulk', member?, memberIds:[] }
  const [transferBranchId, setTransferBranchId] = useState('');
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [transferring, setTransferring] = useState(false);
  const [activities, setActivities] = useState([]);
  const [coaches, setCoaches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [filterActivity, setFilterActivity] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterEditedOnly, setFilterEditedOnly] = useState(false); // admin-only: members with audited edits
  const [filterSchedule, setFilterSchedule] = useState('');
  const [filterNationality, setFilterNationality] = useState('all');
  const [filterVIP, setFilterVIP] = useState('all');
  const [activityFilterOpen, setActivityFilterOpen] = useState(false);
  const [isPrintRangeOpen, setIsPrintRangeOpen] = useState(false);
  const [printFromDate, setPrintFromDate] = useState('');
  const [printToDate, setPrintToDate] = useState('');

  const handlePrintMembersRange = () => {
    let list = filteredMembers.slice();
    const from = printFromDate ? new Date(printFromDate + 'T00:00:00') : null;
    const to = printToDate ? new Date(printToDate + 'T23:59:59') : null;
    if (from || to) {
      list = list.filter(m => {
        if (!m.created_at) return false;
        const d = new Date(m.created_at);
        if (Number.isNaN(d.getTime())) return false;
        if (from && d < from) return false;
        if (to && d > to) return false;
        return true;
      });
    }
    const printWindow = window.open('', '', 'width=900,height=700');
    if (!printWindow) return;
    const rows = list.map((m, i) => {
      const reg = m.created_at ? new Date(m.created_at).toLocaleDateString('ar-SA') : '-';
      return `<tr><td>${i+1}</td><td>${m.name_ar || m.name || ''}</td><td>${m.age || '-'}</td><td>${m.guardian_name_ar || '-'}</td><td dir="ltr">${m.phone || '-'}</td><td>${m.activities?.map(a => a.activity_name).join(', ') || '-'}</td><td>${m.activities?.map(a => a.status === 'active' ? 'ساري' : 'منتهي').join(', ') || '-'}</td><td>${reg}</td></tr>`;
    }).join('');
    const rangeLabel = (printFromDate || printToDate)
      ? `<p style="text-align:center;color:#444;margin:6px 0 14px;">من ${printFromDate || '...'} إلى ${printToDate || '...'} — العدد: ${list.length}</p>`
      : `<p style="text-align:center;color:#444;margin:6px 0 14px;">العدد: ${list.length}</p>`;
    printWindow.document.write(`<html><head><title>بيانات الأعضاء</title><style>@import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;700&display=swap');body{font-family:'Tajawal',Arial;direction:rtl;padding:20px}h1{color:#F97316;text-align:center;margin-bottom:6px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:right;font-size:12px}th{background:#F97316;color:white}.footer{text-align:center;margin-top:20px;font-size:11px;color:#666}</style></head><body><h1>شركة اداء الابطال العالمية للرياضة - بيانات الأعضاء</h1>${rangeLabel}<table><thead><tr><th>م</th><th>الاسم</th><th>العمر</th><th>ولي الأمر</th><th>الجوال</th><th>الأنشطة</th><th>الحالة</th><th>تاريخ التسجيل</th></tr></thead><tbody>${rows}</tbody></table><div class="footer">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-SA')}</div></body></html>`);
    printWindow.document.close();
    setTimeout(() => printWindow.print(), 400);
    setIsPrintRangeOpen(false);
  };

  const handlePrintMemberSubscriptions = (member) => {
    if (!member) return;
    const printWindow = window.open('', '', 'width=900,height=700');
    if (!printWindow) return;

    // Show only the latest subscription per activity_id (same as the view dialog)
    const latest = {};
    (member.activities || []).forEach(act => {
      const existing = latest[act.activity_id];
      if (!existing || new Date(act.end_date) > new Date(existing.end_date)) {
        latest[act.activity_id] = act;
      }
    });
    const acts = Object.values(latest);

    const esc = (s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const rows = acts.map((a, i) => {
      let statusLabel = '-';
      if (a.end_date) {
        const end = new Date(a.end_date); end.setHours(0, 0, 0, 0);
        const diff = Math.ceil((end - today) / (1000 * 60 * 60 * 24));
        statusLabel = diff <= 0
          ? 'منتهي'
          : `ساري (${diff} يوم متبقي)`;
      }
      return `<tr>
        <td>${i + 1}</td>
        <td>${esc(a.activity_name)}</td>
        <td>${esc(a.start_date) || '-'}</td>
        <td>${esc(a.end_date) || '-'}</td>
        <td>${esc(a.schedule) || '-'}</td>
        <td>${a.fee != null ? esc(a.fee) + ' ر.س' : '-'}</td>
        <td>${statusLabel}</td>
      </tr>`;
    }).join('');

    const emptyRow = `<tr><td colspan="7" style="text-align:center;color:#888;padding:16px;">لا توجد اشتراكات</td></tr>`;
    const memberName = esc(member.name_ar || member.name || '');

    printWindow.document.write(`<html><head><title>اشتراكات العضو - ${esc(member.member_code) || ''}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;700&display=swap');
        body{font-family:'Tajawal',Arial;direction:rtl;padding:24px;color:#1f2937}
        h1{color:#F97316;text-align:center;margin:0 0 4px;font-size:20px}
        .sub{text-align:center;color:#6b7280;font-size:13px;margin-bottom:18px}
        .info{display:flex;flex-wrap:wrap;gap:8px 24px;background:#f9fafb;border:1px solid #eee;border-radius:8px;padding:14px 18px;margin-bottom:18px;font-size:13px}
        .info div span{color:#6b7280}
        table{width:100%;border-collapse:collapse}
        th,td{border:1px solid #ddd;padding:9px;text-align:right;font-size:12px}
        th{background:#F97316;color:white}
        tr:nth-child(even) td{background:#fafafa}
        .footer{text-align:center;margin-top:24px;font-size:11px;color:#888}
      </style></head><body>
      <h1>شركة اداء الابطال العالمية للرياضة</h1>
      <div class="sub">كشف اشتراكات العضو</div>
      <div class="info">
        <div><span>الاسم:</span> ${memberName}</div>
        <div><span>كود العضو:</span> ${esc(member.member_code) || '-'}</div>
        <div><span>الجوال:</span> <span dir="ltr">${esc(member.phone) || '-'}</span></div>
        <div><span>العمر:</span> ${esc(member.age) || '-'}</div>
        <div><span>الجنسية:</span> ${esc(member.nationality) || '-'}</div>
        <div><span>عدد الاشتراكات:</span> ${acts.length}</div>
      </div>
      <table>
        <thead><tr>
          <th>م</th><th>النشاط</th><th>تاريخ البداية</th><th>تاريخ النهاية</th>
          <th>الموعد</th><th>الرسوم</th><th>الحالة</th>
        </tr></thead>
        <tbody>${rows || emptyRow}</tbody>
      </table>
      <div class="footer">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-SA')}</div>
      </body></html>`);
    printWindow.document.close();
    setTimeout(() => printWindow.print(), 400);
  };

  const [activityFilterSearch, setActivityFilterSearch] = useState('');
  const [schedulePopoverOpen, setSchedulePopoverOpen] = useState(false);
  
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [editHistoryTarget, setEditHistoryTarget] = useState(null);
  const editHistoryScope = `${selectedBranchId || ''}:${user?.id || ''}`;
  const openMemberEditHistory = (member) => {
    if (!isAdmin || !member?.id) return;
    viewReqGenRef.current++;
    activeViewMemberIdRef.current = null;
    setIsViewDialogOpen(false);
    setEditHistoryTarget({ member, scope: editHistoryScope });
  };
  const [isActivityDialogOpen, setIsActivityDialogOpen] = useState(false);
  const [isRenewalDialogOpen, setIsRenewalDialogOpen] = useState(false);
  const [isMemberCardDialogOpen, setIsMemberCardDialogOpen] = useState(false);
  const [memberCardData, setMemberCardData] = useState(null);
  const [selectedMember, setSelectedMember] = useState(null);
  const [sessionTransferActivity, setSessionTransferActivity] = useState(null);
  // Generation counter for member-view requests: bumped on every
  // openViewDialog/openFreezeDialog call and on dialog close, so late
  // responses from a previously opened member are dropped instead of
  // overwriting the currently displayed member's data.
  const viewReqGenRef = useRef(0);
  // The member the view/freeze dialog is currently showing. All member-scoped
  // refreshes (attendance, reminders, freezes...) must drop their responses
  // when this no longer matches the member they were fetched for.
  const activeViewMemberIdRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [memberInvoices, setMemberInvoices] = useState([]);
  const [memberProductPurchases, setMemberProductPurchases] = useState([]);
  const [memberAttendance, setMemberAttendance] = useState(null);
  const [memberSessionQuota, setMemberSessionQuota] = useState([]);
  const [expandedQuotaIdx, setExpandedQuotaIdx] = useState(new Set());
  const [expandedFutureQuotaIdx, setExpandedFutureQuotaIdx] = useState(new Set());
  const [expandedOldDatesIdx, setExpandedOldDatesIdx] = useState(new Set());
  const [registeringDate, setRegisteringDate] = useState(null);
  const attendanceRegistrationLock = useRef(false);
  const [viewTab, setViewTab] = useState('overview'); // compact case-file summary is the opening state
  const [memberReminders, setMemberReminders] = useState([]);
  const [memberRemindersLoading, setMemberRemindersLoading] = useState(false);
  const [editingActivityId, setEditingActivityId] = useState(null);
  const [editActivityForm, setEditActivityForm] = useState({});
  const [editActivitySaving, setEditActivitySaving] = useState(false);
  const [scheduleChangeMode, setScheduleChangeMode] = useState('future_only');
  const [scheduleChangeReason, setScheduleChangeReason] = useState('');
  const [editNotifyWhatsapp, setEditNotifyWhatsapp] = useState(true);
  const [scheduleChangeReview, setScheduleChangeReview] = useState(null);
  const schedulePreviewInputKeyRef = useRef('');
  const scheduleInputKey = JSON.stringify({
    memberId: selectedMember?.id, activityId: editingActivityId,
    form: editActivityForm, mode: scheduleChangeMode, reason: scheduleChangeReason,
    notifyWhatsapp: editNotifyWhatsapp,
  });
  schedulePreviewInputKeyRef.current = scheduleInputKey;
  useEffect(() => {
    // A preview is only valid for the exact form and mode it was requested for.
    setScheduleChangeReview(null);
  }, [scheduleInputKey]);
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesValue, setNotesValue] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [freezeForm, setFreezeForm] = useState({ start_date: '', end_date: '', reason: 'personal', activity_id: '' });
  const [memberTournaments, setMemberTournaments] = useState([]);
  const [memberFreezes, setMemberFreezes] = useState([]);
  const [memberAuditLog, setMemberAuditLog] = useState([]);
  const [memberSessionTransfers, setMemberSessionTransfers] = useState([]);
  const [memberTransfersLoading, setMemberTransfersLoading] = useState(false);
  const [memberTransfersError, setMemberTransfersError] = useState(false);
  const [memberFreezeStats, setMemberFreezeStats] = useState(null);
  const [freezeLoading, setFreezeLoading] = useState(false);
  const [appliedClosures, setAppliedClosures] = useState([]);
  const [renewalActivity, setRenewalActivity] = useState(null);
  const [renewalLevelSelectorState, setRenewalLevelSelectorState] = useState(null);
  const [renewalForm, setRenewalForm] = useState({
    start_date: '',
    end_date: '',
    fee: 0,
    notes: '',
    payment_method: 'card'
  });
  const [renewalCouponCode, setRenewalCouponCode] = useState('');
  const [renewalAppliedCoupon, setRenewalAppliedCoupon] = useState(null);
  const [renewalCouponDiscount, setRenewalCouponDiscount] = useState(0);
  const [renewalValidatingCoupon, setRenewalValidatingCoupon] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    name_ar: '',
    age: '',
    guardian_name: '',
    guardian_name_ar: '',
    phone: '',
    email: '',
    nationality: '',
    notes: '',
    preferred_language: 'ar',
    is_vip: false,
    activities: []
  });

  const [activityForm, setActivityForm] = useState({
    activity_id: '',
    start_date: '',
    end_date: '',
    fee: '',
    status: 'active',
    coach_id: '',
    training_days: [],
    training_time: '',
    day_times: {},
    level_id: '',
    schedule: ''
  });

  // Levels state (lazy-loaded when dialog opens)
  const [levels, setLevels] = useState([]);
  const [levelsLoaded, setLevelsLoaded] = useState(false);
  
  // State for cascading level selector
  const [memberLevelSelectorState, setMemberLevelSelectorState] = useState(null);
  const [editMemberLevelSelectorState, setEditMemberLevelSelectorState] = useState(null);

  // Main activities for level selector
  const MAIN_ACTIVITIES_FOR_LEVELS = [
    { id: 'swimming', name_ar: 'السباحة', name_en: 'Swimming', icon: '🏊', color: 'bg-blue-500' },
    { id: 'football', name_ar: 'كرة القدم', name_en: 'Football', icon: '⚽', color: 'bg-green-500' },
    { id: 'karate', name_ar: 'الكاراتيه', name_en: 'Karate', icon: '🥋', color: 'bg-red-500' },
  ];

  // Scope activities to a branch: if the branch has its own activities show
  // ONLY those (hide globals); fall back to global (no-branch) activities only
  // when the branch has none of its own. Mirrors CreateEditInvoiceDialog.
  const scopeActivitiesToBranch = (acts, branchId) => {
    const withId = (acts || []).filter(a => a && a.id);
    if (!branchId) return withId;
    const branchOnly = withId.filter(a => (a.branch_id || '') === branchId);
    if (branchOnly.length > 0) return branchOnly;
    return withId.filter(a => !(a.branch_id || ''));
  };

  // Branch context for activity pickers: the selected member's branch, else
  // the page branch filter (admins), else the logged-in user's own branch.
  const activityPickerBranch = selectedMember?.branch_id
    || (selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : '')
    || user?.branch_id
    || '';

  // Parse activity name to get main activity. Mirrors LevelsPage identity
  // rule: for "<activity> - <slot>" names the prefix IS the activity —
  // built-in only on an EXACT sport-name match, otherwise the prefix is its
  // own custom activity group (e.g. "سباحه سيدات", "جمباز", "برايفت").
  const BUILT_IN_LEVEL_NAMES = {
    swimming: ['سباحة', 'سباحه', 'السباحة', 'السباحه', 'swimming', 'swim'],
    football: ['كرة القدم', 'كرة قدم', 'كره القدم', 'كره قدم', 'القدم', 'قدم', 'football'],
    karate: ['كاراتيه', 'الكاراتيه', 'كاراتية', 'الكاراتية', 'كارتيه', 'الكارتيه', 'karate'],
  };
  const matchBuiltInExact = (str) => {
    const s = (str || '').trim().toLowerCase().replace(/\s+/g, ' ');
    for (const [id, names] of Object.entries(BUILT_IN_LEVEL_NAMES)) {
      if (names.includes(s)) return id;
    }
    return null;
  };
  const parseActivityForLevel = (activityName) => {
    if (!activityName) return 'other';
    if (activityName.includes(' - ')) {
      const prefix = activityName.split(' - ')[0].trim();
      return matchBuiltInExact(prefix) || prefix || 'other';
    }
    const name = activityName.toLowerCase();
    if (name.includes('سباح') || name.includes('swim')) return 'swimming';
    if (name.includes('كر') || name.includes('foot') || name.includes('قدم')) return 'football';
    if (name.includes('كارات') || name.includes('karate')) return 'karate';
    return 'other';
  };

  // Group levels by main activity and time slot.
  // Levels are branch-bound, so scope the picker to the member's branch
  // (else page filter / user's branch): levels of OTHER branches must not
  // appear. Levels without branch_id (legacy/global) stay visible everywhere.
  const buildGroupedLevels = (sourceLevels) => {
    const grouped = {};
    (sourceLevels || []).forEach(level => {
      const mainActivity = parseActivityForLevel(level.activity_name);
      if (!grouped[mainActivity]) grouped[mainActivity] = {};

      let timeSlot = level.activity_name;
      if (level.activity_name.includes(' - ')) {
        timeSlot = level.activity_name.split(' - ')[1] || level.activity_name;
      }

      if (!grouped[mainActivity][timeSlot]) grouped[mainActivity][timeSlot] = [];
      grouped[mainActivity][timeSlot].push(level);
    });
    return grouped;
  };

  const scopeLevelsToBranch = (src) => activityPickerBranch
    ? (src || []).filter(l => !(l.branch_id || '') || l.branch_id === activityPickerBranch)
    : (src || []);

  // Day-aware grouping (mirrors the invoice level picker): when the admin has
  // already picked training days, only levels that run on at least one of
  // those days are offered. Levels without a days[] list stay visible.
  const AR_TO_EN_DAY = {
    'الأحد': 'sunday',
    'الإثنين': 'monday',
    'الاثنين': 'monday',
    'الثلاثاء': 'tuesday',
    'الأربعاء': 'wednesday',
    'الاربعاء': 'wednesday',
    'الخميس': 'thursday',
    'الجمعة': 'friday',
    'السبت': 'saturday',
  };

  const filterLevelsByDays = (sourceLevels, trainingDays) => {
    if (!trainingDays || trainingDays.length === 0) return sourceLevels;
    const wanted = trainingDays.map(d => AR_TO_EN_DAY[d]).filter(Boolean);
    if (wanted.length === 0) return sourceLevels;
    return sourceLevels.filter(level => {
      const lvlDays = level.days;
      if (!lvlDays || !Array.isArray(lvlDays) || lvlDays.length === 0) return true;
      return lvlDays.some(d => wanted.includes(d));
    });
  };

  const getGroupedLevelsForDays = (trainingDays) => {
    return buildGroupedLevels(filterLevelsByDays(scopeLevelsToBranch(levels).filter(l => l.is_active !== false), trainingDays));
  };

  // Day-aware member count for a level (mirrors the invoice picker): only
  // active-subscription members, deduped, still active at the form's start
  // date, and — when training days are picked — the busiest selected day.
  const countLevelMembersForForm = (level, trainingDays, startDate) => {
    const isActiveAtStart = (mid) => {
      if (!startDate) return true;
      const mem = (members || []).find(mm => mm.id === mid);
      if (!mem) return true;
      const acts = mem.activities || [];
      const levelActs = acts.filter(a => a.level_id === level.id);
      const candidates = levelActs.length > 0 ? levelActs : acts;
      return candidates.some(a => !a.end_date || a.end_date >= startDate);
    };
    let activeDet = (level.members_details || [])
      .filter(m => m.has_active_sub !== false)
      .filter((m, i, arr) => arr.findIndex(x => (x.id || x.member_id) === (m.id || m.member_id)) === i);
    activeDet = activeDet.filter(m => isActiveAtStart(m.member_id || m.id));
    const days = trainingDays || [];
    if (days.length > 0 && activeDet.length > 0) {
      return Math.max(...days.map(day => activeDet.filter(m => m.schedule && m.schedule.includes(day)).length), 0);
    }
    return activeDet.length;
  };

  const hourFromTime = (timeStr) => ((timeStr || '').match(/\d+/) || [])[0] || '';
  const periodFromTime = (timeStr) => {
    const text = String(timeStr || '').trim().toLowerCase();
    const suffix = text.match(/(?:^|\s)(ص|م|am|pm)$/i)?.[1];
    if (suffix) return /^(ص|am)$/i.test(suffix) ? 'am' : 'pm';
    const hour = Number(hourFromTime(text));
    return hour > 12 ? 'pm' : '';
  };
  const sameScheduledTime = (slot, scheduled) => {
    const requestedHour = Number(hourFromTime(scheduled));
    if (!requestedHour) return true;
    const slotHour = Number(hourFromTime(slot));
    if (slotHour % 12 !== requestedHour % 12) return false;
    const slotPeriod = periodFromTime(slot);
    const requestedPeriod = periodFromTime(scheduled);
    return !slotPeriod || !requestedPeriod || slotPeriod === requestedPeriod;
  };

  // Grouped levels for the add/edit activity pickers, filtered like the
  // invoice picker: branch scoping + the chosen training days.
  const addPickerGrouped = React.useMemo(
    () => getGroupedLevelsForDays(activityForm.training_days || []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [levels, activityPickerBranch, activityForm.training_days]
  );
  const editPickerGrouped = React.useMemo(
    () => getGroupedLevelsForDays(editActivityForm.training_days || []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [levels, activityPickerBranch, editActivityForm.training_days]
  );
  // Grouped levels for the renewal dialog picker: the member's branch plus
  // shared (no-branch) levels, filtered by the renewal's chosen training days.
  const renewalPickerGrouped = React.useMemo(() => {
    const memberBranch = selectedMember?.branch_id || '';
    const scoped = (levels || [])
      .filter(l => l.is_active !== false)
      .filter(l => !(l.branch_id || '') || l.branch_id === memberBranch);
    return buildGroupedLevels(filterLevelsByDays(scoped, renewalForm.training_days || []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levels, selectedMember, renewalForm.training_days]);

  useEffect(() => {
    loadData();
  }, [selectedBranchId]);

  useEffect(() => {
    // A branch/auth transition must discard the complete case file, not only
    // lazy feed contents, before a newly scoped member can be displayed.
    viewReqGenRef.current++;
    activeViewMemberIdRef.current = null;
    setIsViewDialogOpen(false);
    setEditHistoryTarget(null);
    setSelectedMember(null);
    setMemberInvoices([]);
    setMemberAttendance(null);
    setMemberProductPurchases([]);
  }, [selectedBranchId, user?.id]);

  // When the global search (or any link) sends ?focus=<member_id>, open the
  // member's view dialog directly once members are loaded.
  const consumedFocusRef = useRef(null);
  useEffect(() => {
    const focusId = searchParams.get('focus');
    // Wait for the branch-filtered list to finish loading.  An empty list is
    // still a valid loaded state for an admin arriving from another branch;
    // the direct getById fallback below must run in that case.
    if (!focusId || loading) return;
    // Consume each focus id once: without this, any later members reload
    // (loadData after freeze/renewal...) re-opens the focused member on top
    // of whatever the admin navigated to.
    if (consumedFocusRef.current === focusId) return;
    const target = members.find(m => m.id === focusId);
    if (target) {
      consumedFocusRef.current = focusId;
      openViewDialog(target);
    } else {
      // Not in the currently-loaded (branch-filtered) list — e.g. an admin
      // arriving from the messages inbox while another branch is selected.
      // Fetch the member directly by id (server enforces scoping) and open.
      consumedFocusRef.current = focusId;
      membersAPI.getById(focusId)
        .then(res => { if (res?.data?.id) openViewDialog(res.data); })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, searchParams, loading]);

  const loadData = async () => {
    try {
      const branchParams = selectedBranchId && selectedBranchId !== 'all' ? { branch_filter: selectedBranchId } : {};
      const [membersRes, activitiesRes, coachesRes, levelsRes, branchesRes, welcomeRes] = await Promise.all([
        membersAPI.getAll({ ...branchParams, exclude_photo: true }),
        activitiesAPI.getAll(),
        coachesAPI.getAll({ exclude_photo: true }),
        levelsAPI.getAll(),
        branchesAPI.getAll().catch(() => ({ data: [] })),
        whatsappAPI.getWelcomeTemplate().catch(() => ({ data: {} }))
      ]);
      setWelcomeTemplate((welcomeRes.data && welcomeRes.data.welcome_template) || '');
      setMembers(membersRes.data);
      setMarkedMemberIds(new Set((membersRes.data || []).filter(m => m.marked).map(m => m.id)));
      setActivities(Array.isArray(activitiesRes.data) ? activitiesRes.data : []);
      setCoaches(coachesRes.data);
      setLevels(levelsRes.data);
      setBranchesList(branchesRes.data || []);
    } catch (error) {
      console.error('Failed to load data:', error);
      toast.error(t('error'));
    } finally {
      setLoading(false);
    }
  };

  // Build the WhatsApp welcome text for a NEW member. A branch-specific welcome
  // template (if set on the member's branch) overrides the global template;
  // otherwise fall back to the shared global text. Placeholders are filled from
  // the member's primary (most-recent) activity.
  const buildWelcomeText = (member) => {
    const acts = Array.isArray(member?.activities) ? member.activities : [];
    let primary = acts[0] || {};
    for (const a of acts) {
      if (a?.end_date && (!primary.end_date || new Date(a.end_date) > new Date(primary.end_date))) {
        primary = a;
      }
    }
    const endRaw = primary.end_date || '';
    const endFmt = endRaw.replace(/-/g, '/');
    const feeNum = Number(primary.fee ?? 0) || 0;
    const feeStr = Number.isInteger(feeNum) ? String(feeNum) : feeNum.toFixed(2);
    const branch = (branchesList || []).find(b => b.id === member?.branch_id);
    const branchTpl = (branch?.whatsapp_welcome_template || '').trim();
    return (branchTpl || welcomeTemplate || '')
      .replace(/\{name\}/g, (language === 'ar' ? (member?.name_ar || member?.name) : member?.name) || member?.name_ar || '')
      .replace(/\{activity\}/g, primary.activity_name || '')
      .replace(/\{end_date\}/g, endFmt)
      .replace(/\{fee\}/g, feeStr);
  };

  const openTransferDialog = (mode, member) => {
    setTransferDialog(mode === 'single' ? { mode, member } : { mode, memberIds: Array.from(markedMemberIds) });
    setTransferBranchId('');
    setTransferDate(new Date().toISOString().slice(0, 10));
  };

  const handleConfirmTransfer = async () => {
    if (!transferDialog) return;
    if (!transferBranchId) {
      toast.error(language === 'ar' ? 'اختر الفرع الجديد' : 'Select target branch');
      return;
    }
    setTransferring(true);
    try {
      if (transferDialog.mode === 'single') {
        await membersAPI.transfer(transferDialog.member.id, { new_branch_id: transferBranchId, transfer_date: transferDate });
        toast.success(language === 'ar' ? 'تم نقل العضو للفرع الجديد' : 'Member transferred');
      } else {
        const ids = transferDialog.memberIds || [];
        if (ids.length === 0) {
          toast.error(language === 'ar' ? 'لا يوجد أعضاء محددين' : 'No members selected');
          setTransferring(false);
          return;
        }
        const res = await membersAPI.transferBulk({ member_ids: ids, new_branch_id: transferBranchId, transfer_date: transferDate });
        const moved = res?.data?.moved ?? ids.length;
        const skipped = res?.data?.skipped ?? 0;
        toast.success(language === 'ar'
          ? `تم نقل ${moved} عضو${skipped ? ` (تم تجاهل ${skipped})` : ''}`
          : `Transferred ${moved}${skipped ? `, skipped ${skipped}` : ''}`);
      }
      setTransferDialog(null);
      await loadData();
    } catch (e) {
      toast.error(e?.response?.data?.detail || t('error'));
    } finally {
      setTransferring(false);
    }
  };

  const loadLevels = async () => {
    try {
      const levelsRes = await levelsAPI.getAll();
      setLevels(levelsRes.data);
      setLevelsLoaded(true);
    } catch (error) {
      console.error('Failed to load levels:', error);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    
    try {
      const data = {
        ...formData,
        age: parseInt(formData.age) || 0
      };
      
      // If creating new member and activity is selected, add it to activities array
      if (!selectedMember && activityForm.activity_id) {
        const activity = activities.find(a => a.id === activityForm.activity_id);
        
        data.activities = [{
          activity_id: activityForm.activity_id,
          activity_name: language === 'ar' ? (activity?.name_ar || activity?.name || '') : (activity?.name || ''),
          start_date: activityForm.start_date,
          end_date: activityForm.end_date,
          fee: 0, // No fee when adding from members page
          status: 'active',
          coach_id: activityForm.coach_id || '',
          level_id: activityForm.level_id || '',
          schedule: activityForm.schedule || '',
          training_days: activityForm.training_days || [],
          training_time: activityForm.training_time || '',
          day_times: activityForm.day_times || {}
        }];
      }
      
      let memberId = selectedMember?.id;
      
      if (selectedMember) {
        // A profile-only edit must not resend stale subscription snapshots.
        // Schedule changes use the dedicated activity preview/confirm flow.
        const { activities: _unchangedActivities, ...profileData } = data;
        await membersAPI.update(selectedMember.id, profileData);
        toast.success(t('success'));
      } else {
        const response = await membersAPI.create(data);
        memberId = response.data.id;
        toast.success(t('success'));
        
        // If level was selected, add member to level
        if (activityForm.level_id && memberId) {
          try {
            await levelsAPI.addMember(activityForm.level_id, memberId);
          } catch (levelError) {
            console.error('Error adding member to level:', levelError);
          }
        }
      }
      
      loadData();
      closeDialog();
      
      // Reset activity form
      setActivityForm({
        activity_id: '',
        start_date: '',
        end_date: '',
        fee: '',
        status: 'active',
        coach_id: '',
        training_days: [],
        training_time: '',
        day_times: {},
        level_id: '',
        schedule: ''
      });
      setMemberLevelSelectorState(null);
    } catch (error) {
      console.error('Failed to save member:', error);
      toast.error(t('error'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const password = window.prompt(language === 'ar' ? 'أدخل كلمة المرور لحذف العضو:' : 'Enter password to delete member:');
    if (password === null) return;
    const { verifyOperationPassword } = await import('../utils/operationPassword');
    const valid = await verifyOperationPassword('delete_member', password, selectedBranchId);
    if (!valid) {
      toast.error(language === 'ar' ? 'كلمة المرور غير صحيحة' : 'Incorrect password');
      return;
    }
    if (!window.confirm(language === 'ar' ? 'هل أنت متأكد من الحذف نهائياً؟' : 'Are you sure you want to permanently delete?')) {
      return;
    }
    
    try {
      await membersAPI.delete(id);
      toast.success(t('success'));
      loadData();
    } catch (error) {
      console.error('Failed to delete member:', error);
      toast.error(t('error'));
    }
  };

  const handleAddActivity = async () => {
    if (!selectedMember || !activityForm.activity_id) return;
    
    setSaving(true);
    try {
      const activity = activities.find(a => a.id === activityForm.activity_id);
      const activityData = {
        ...activityForm,
        activity_name: language === 'ar' ? activity?.name_ar : activity?.name,
        fee: parseFloat(activityForm.fee) || activity?.monthly_fee || 0,
        level_id: activityForm.level_id || '',
        schedule: activityForm.schedule || '',
        training_days: activityForm.training_days || [],
        training_time: activityForm.training_time || '',
        day_times: activityForm.day_times || {}
      };
      
      await membersAPI.addActivity(selectedMember.id, activityData);
      
      // If a level was selected, link the member to that level
      if (activityForm.level_id) {
        try {
          await levelsAPI.addMember(activityForm.level_id, selectedMember.id);
        } catch (levelError) {
          console.error('Error adding member to level:', levelError);
        }
      }
      
      toast.success(t('success'));
      loadData();
      setIsActivityDialogOpen(false);
      setActivityForm({
        activity_id: '',
        start_date: '',
        end_date: '',
        fee: '',
        status: 'active',
        coach_id: '',
        training_days: [],
        training_time: '',
        day_times: {},
        level_id: '',
        schedule: ''
      });
      setMemberLevelSelectorState(null);
      
      // Refresh selected member
      const updated = await membersAPI.getById(selectedMember.id);
      setSelectedMember(updated.data);
      setMembers(prev => prev.map(m => m.id === selectedMember.id ? { ...m, ...updated.data } : m));
    } catch (error) {
      console.error('Failed to add activity:', error);
      toast.error(t('error'));
    } finally {
      setSaving(false);
    }
  };

  const finishEditActivity = async () => {
    toast.success(language === 'ar' ? 'تم تحديث النشاط' : 'Activity updated');
    const updated = await membersAPI.getById(selectedMember.id);
    setSelectedMember(updated.data);
    setMembers(prev => prev.map(m => m.id === selectedMember.id ? { ...m, ...updated.data } : m));
    setEditingActivityId(null);
    setEditActivityForm({});
    setEditMemberLevelSelectorState(null);
    setScheduleChangeReview(null);
    setScheduleChangeMode('future_only');
    setScheduleChangeReason('');
    setEditNotifyWhatsapp(true);
  };

  // Review the full edit; only confirmation writes the subscription.
  const handleSaveEditActivity = async () => {
    if (!selectedMember || !editingActivityId) return;
    setEditActivitySaving(true);
    try {
      // Find the original activity to detect level change
      const originalActivity = (selectedMember.activities || []).find(a => a.activity_id === editingActivityId);
      if (!originalActivity) {
        toast.error(language === 'ar' ? 'لم يعد الاشتراك موجوداً؛ حدّث الملف' : 'Subscription changed; refresh the profile');
        return;
      }

      const payload = {
        ...originalActivity,
        ...editActivityForm,
        fee: parseFloat(editActivityForm.fee) || 0,
        schedule: editActivityForm.schedule || buildMemberSchedule(editActivityForm.training_days || [], editActivityForm.training_time || '', editActivityForm.day_times || {})
      };
      {
        if (scheduleChangeMode === 'retrospective_correction' && !scheduleChangeReason.trim()) {
          toast.error(language === 'ar' ? 'أدخل سبب تصحيح الموعد السابق' : 'Enter a reason for correcting the previous schedule');
          return;
        }
        const request = { activity: payload, mode: scheduleChangeMode, reason: scheduleChangeReason.trim(), notify_whatsapp: editNotifyWhatsapp };
        const inputKey = schedulePreviewInputKeyRef.current;
        const res = await membersAPI.previewActivityScheduleChange(selectedMember.id, editingActivityId, request);
        if (schedulePreviewInputKeyRef.current !== inputKey) return;
        if (!res.data?.preview_token) {
          throw new Error('Schedule preview response has no confirmation token');
        }
        setScheduleChangeReview({
          memberId: selectedMember.id, activityId: editingActivityId, request, inputKey,
          preview: res.data,
        });
        return; // Preview is read-only. The separate confirmation is the only write.
      }
    } catch (err) {
      toast.error(scheduleChangeError(err, language));
    } finally {
      setEditActivitySaving(false);
    }
  };

  const confirmScheduleChange = async () => {
    const review = scheduleChangeReview;
    if (!review || editActivitySaving) return;
    if (review.inputKey !== schedulePreviewInputKeyRef.current) {
      setScheduleChangeReview(null);
      toast.error(language === 'ar' ? 'تغيّر النموذج؛ راجع التعديل مجدداً' : 'The form changed; review again');
      return;
    }
    setEditActivitySaving(true);
    try {
      await membersAPI.confirmActivityScheduleChange(review.memberId, review.activityId, {
        ...review.request, preview_token: review.preview.preview_token,
      }, { notifyWhatsapp: review.request.notify_whatsapp });
      await finishEditActivity();
    } catch (err) {
      setScheduleChangeReview(null);
      toast.error(err?.response?.status === 409
        ? (language === 'ar' ? 'تغيرت بيانات الاشتراك؛ اعرض مراجعة جديدة قبل الحفظ' : 'Subscription changed; preview again before saving')
        : scheduleChangeError(err, language));
    } finally {
      setEditActivitySaving(false);
    }
  };

  // Save notes directly from member view dialog
  const handleSaveNotes = async () => {
    if (!selectedMember) return;
    if (!notesValue.trim()) return;
    setNotesSaving(true);
    try {
      const { data: updated } = await membersAPI.addNote(selectedMember.id, notesValue.trim());
      setSelectedMember(updated);
      setMembers(prev => prev.map(m => m.id === selectedMember.id ? { ...m, ...updated } : m));
      setEditingNotes(false);
      setNotesValue('');
      toast.success(language === 'ar' ? 'أضيفت الملاحظة إلى السجل' : 'Note added to history');
    } catch {
      toast.error(language === 'ar' ? 'فشل الحفظ' : 'Save failed');
    } finally {
      setNotesSaving(false);
    }
  };

  const handleArchiveNote = async (noteId) => {
    if (!selectedMember || notesSaving) return;
    setNotesSaving(true);
    try {
      const { data: updated } = await membersAPI.archiveNote(selectedMember.id, noteId);
      setSelectedMember(updated);
      setMembers(prev => prev.map(m => m.id === selectedMember.id ? { ...m, ...updated } : m));
      toast.success(language === 'ar' ? 'أُرشفت الملاحظة' : 'Note archived');
    } catch {
      toast.error(language === 'ar' ? 'تعذرت أرشفة الملاحظة' : 'Could not archive note');
    } finally {
      setNotesSaving(false);
    }
  };

  // The card must show the original invoice period, not live activity dates
  // that can drift with off-schedule attendance or extensions.
  const openMemberCardDialog = (member) => {
    const memberBranch = branchesList.find((branch) =>
      String(branch.id) === String(member?.branch_id));
    setMemberCardData({
      ...member,
      branch_name: member?.branch_name || memberBranch?.name_ar || memberBranch?.name || '',
      branch_phone: member?.branch_phone || memberBranch?.phone || '',
    });
    setIsMemberCardDialogOpen(true);
    fetchOriginalActivityDates(member?.id).then((origMap) => {
      if (Object.keys(origMap).length === 0) return;
      setMemberCardData((prev) =>
        prev && prev.id === member.id
          ? { ...prev, activities: applyOriginalDates(prev.activities, origMap) }
          : prev
      );
    });
  };

  const printMemberCard = () => {
    if (!memberCardData) return;
    
    const printWindow = window.open('', '_blank', 'width=800,height=600');
    if (!printWindow) return;
    
    const qrData = getMemberQRValue(memberCardData.member_code || memberCardData.id);

    const _allActs = memberCardData.activities || [];
    const _today = new Date();
    const _parseEnd = (a) => {
      if (!a?.end_date) return 0;
      const t = new Date(a.end_date).getTime();
      return isNaN(t) ? 0 : t;
    };
    const _activeActs = _allActs.filter(a => a?.end_date && new Date(a.end_date) >= _today);
    const _pool = _activeActs.length ? _activeActs : _allActs;
    const latestActivity = [..._pool].sort((a, b) => _parseEnd(b) - _parseEnd(a))[0] || _allActs[0];
    const startDate = latestActivity?.start_date || '';
    const endDate = latestActivity?.end_date || '';
    const schedule = latestActivity?.schedule || '';

    // Build activities HTML
    // Show the latest subscription per activity_id (avoid stacked renewals)
    const _latestByActivity = {};
    (memberCardData.activities || []).forEach(act => {
      // Fall back to a composite key when activity_id is missing (legacy records)
      // so distinct subscriptions never collapse into one.
      const key = act.activity_id || `${act.activity_name || ''}|${act.start_date || ''}|${act.end_date || ''}`;
      const existing = _latestByActivity[key];
      if (!existing || new Date(act.end_date) > new Date(existing.end_date)) {
        _latestByActivity[key] = act;
      }
    });
    const activitiesHtml = Object.values(_latestByActivity).map(act => {
      const isActive = !act.end_date || new Date(act.end_date) >= new Date();
      const actSchedule = act.schedule || '';
      const hasDates = act.start_date || act.end_date;
      return `
        <div class="activity-item ${isActive ? 'active' : 'expired'}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;">
            <div class="activity-name">${isActive ? '✓' : '✗'} ${act.activity_name || ''}</div>
            <div class="activity-status">${isActive ? 'ساري' : 'منتهي'}</div>
          </div>
          ${hasDates ? `<div class="activity-dates">🗓️ من ${act.start_date || '----'} إلى ${act.end_date || '----'}</div>` : ''}
          ${actSchedule ? `<div class="activity-schedule">📅 ${actSchedule}</div>` : ''}
        </div>
      `;
    }).join('');

    const memberName = (memberCardData.name_ar || memberCardData.name || '').split('+').map(n => `<div>${n.trim()}</div>`).join('');
    const origin = window.location.origin;

    const printContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8">
          <title>بطاقة العضوية - ${memberCardData.member_code}</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700&display=swap');
            @page { size: A4; margin: 0mm; }
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { font-family: 'Tajawal', Arial, sans-serif; background: #f3f4f6; direction: rtl; }
            .screen-only { padding: 20px; text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; }
            @media print { .screen-only { display: none !important; } .print-area { display: flex !important; position: absolute; top: 10mm; right: 10mm; gap: 5mm; } }
            @media screen { .print-area { display: none; } }
            .sticker-preview { display: flex; gap: 15px; justify-content: center; margin-bottom: 20px; }
            .card { width: 90mm; height: 60mm; background: white; border-radius: 4mm; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.1); display: flex; flex-direction: column; }
            .card-header { background: linear-gradient(135deg, #F97316, #F59E0B); padding: 1.5mm 2mm; display: flex; justify-content: space-between; align-items: center; color: white; }
            .header-text h2 { font-size: 7pt; font-weight: 700; margin: 0; line-height: 1.3; }
            .header-text p { font-size: 5.5pt; opacity: 0.9; margin: 0; }
            .header-logo { width: 10mm; height: 10mm; border-radius: 50%; background: white; padding: 0.5mm; display: flex; align-items: center; justify-content: center; }
            .header-logo img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }
            .card-body { padding: 2mm; display: flex; gap: 2mm; flex: 1; }
            .info-section { flex: 1; text-align: right; overflow: hidden; }
            .qr-container { display: flex; flex-direction: column; align-items: center; }
            .qr-section { width: 26mm; height: 26mm; background: white; border: 1px solid #eee; border-radius: 2mm; padding: 0.5mm; }
            .qr-section img { width: 100%; height: 100%; }
            .qr-dates { text-align: center; font-size: 8pt; color: #1f2937; margin-top: 1mm; line-height: 1.4; font-weight: 700; }
            .qr-dates span { display: block; }
            .schedule-info { text-align: center; font-size: 6pt; color: #F97316; margin-top: 1mm; font-weight: 600; background: #FFF7ED; padding: 1mm; border-radius: 2mm; }
            .member-name { font-size: 10pt; font-weight: 700; color: #1f2937; margin-bottom: 1mm; line-height: 1.4; }
            .vip-badge { display: inline-block; background: linear-gradient(135deg, #F59E0B, #D97706); color: #fff; font-size: 6.5pt; font-weight: 700; padding: 0.4mm 2mm; border-radius: 2mm; margin-bottom: 1mm; box-shadow: 0 1px 2px rgba(0,0,0,0.15); }
            .info-label { color: #6b7280; font-size: 6pt; }
            .info-row { display: flex; align-items: center; gap: 1mm; margin-bottom: 0.8mm; font-size: 7pt; }
            .member-code { color: #F97316; font-weight: 700; font-size: 10pt; }
            .activities { margin-top: 1mm; padding-top: 1mm; border-top: 1px dashed #e5e7eb; }
            .activities-label { font-size: 6pt; color: #6b7280; margin-bottom: 0.5mm; }
            .activity-item { padding: 1mm 1.5mm; margin-bottom: 0.5mm; border-radius: 1.5mm; font-size: 6pt; }
            .activity-item.active { background: #D1FAE5; border-right: 2px solid #10B981; }
            .activity-item.expired { background: #FEE2E2; border-right: 2px solid #EF4444; }
            .activity-name { font-weight: 600; color: #1f2937; font-size: 7pt; }
            .activity-status { font-size: 6pt; font-weight: 700; }
            .activity-item.active .activity-status { color: #059669; }
            .activity-item.expired .activity-status { color: #DC2626; }
            .activity-dates { font-size: 5.5pt; color: #374151; margin-top: 0.3mm; font-weight: 600; }
            .activity-schedule { font-size: 5.5pt; color: #2563EB; margin-top: 0.3mm; font-weight: 500; }
            .card-footer { text-align: right; padding: 1.5mm 2mm; background: #f9fafb; font-size: 5pt; color: #374151; border-top: 1px dashed #e5e7eb; line-height: 1.4; }
            .card-footer .terms-title { font-weight: 700; color: #1f2937; font-size: 6pt; margin-bottom: 0.5mm; }
            .logo-card { width: 90mm; height: 60mm; background: white; border-radius: 4mm; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.1); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 3mm; }
            .logo-card img { width: 92%; max-width: 92%; max-height: 78%; object-fit: contain; }
            .logo-card .lost-card-notice { font-size: 7pt; color: #DC2626; text-align: center; margin-top: 2mm; font-weight: 700; line-height: 1.5; background: #FEF2F2; padding: 2mm 3mm; border-radius: 2mm; border: 1.5px solid #EF4444; }
            .logo-card .contact-info { font-size: 7pt; color: #374151; text-align: center; margin-top: 2mm; font-weight: 600; line-height: 1.6; }
            .print-btn { margin-top: 20px; padding: 12px 30px; background: linear-gradient(135deg, #F97316, #EA580C); color: white; border: none; border-radius: 10px; cursor: pointer; font-family: 'Tajawal', Arial, sans-serif; font-size: 16px; font-weight: bold; }
            .position-labels { display: flex; gap: 15px; justify-content: center; margin-top: 10px; }
            .position-label { padding: 8px 16px; background: #FEF3C7; border-radius: 8px; color: #92400E; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="screen-only">
            <p style="font-size: 18px; margin-bottom: 20px;">📋 معاينة الطباعة - كرت العضوية + شعار الأكاديمية</p>
            <div class="sticker-preview">
              <div class="card">
                <div class="card-header">
                  <div class="header-text"><h2>شركة اداء الابطال العالمية للرياضة</h2><p>Global Champions Sports Performance</p></div>
                  <div class="header-logo"><img src="${origin}/images/academy-logo.png" alt="logo" /></div>
                </div>
                <div class="card-body">
                  <div class="qr-container">
                    <div class="qr-section"><img src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrData)}" /></div>
                    <div class="qr-dates">
                      <span>من: ${startDate || '----'}</span>
                      <span>إلى: ${endDate || '----'}</span>
                    </div>
                    ${schedule ? `<div class="schedule-info">📅 ${schedule}</div>` : ''}
                  </div>
                  <div class="info-section">
                    <div class="info-label">الاسم</div>
                    ${memberCardData.is_vip ? '<div class="vip-badge">⭐ عضو VIP</div>' : ''}
                    <div class="member-name">${memberName}</div>
                    <div class="info-row"><span class="info-label">رقم العضوية:</span><span class="member-code">${memberCardData.member_code || ''}</span></div>
                    <div class="info-row"><span class="info-label">رقم الجوال:</span><span>${memberCardData.phone || '-'}</span></div>
                    ${(memberCardData.guardian_name_ar || memberCardData.guardian_name) ? `<div class="info-row"><span class="info-label">ولي الأمر:</span><span>${memberCardData.guardian_name_ar || memberCardData.guardian_name}</span></div>` : ''}
                    ${activitiesHtml ? `<div class="activities"><div class="activities-label">الأنشطة المسجلة</div>${activitiesHtml}</div>` : ''}
                  </div>
                </div>
                <div class="card-footer">
                  <div class="terms-title">شروط وأحكام:</div>
                  <div>• الاشتراك محدد البداية والنهاية ولا يتم تعويض حصص غياب المشترك</div>
                  <div>• المبلغ المدفوع لا يسترد بعد مرور أسبوع من الاشتراك</div>
                </div>
              </div>
              <div class="logo-card">
                <img src="${origin}/images/academy-logo.png" alt="شعار الأكاديمية" />
                <div class="contact-info">📞 ${memberCardData.branch_phone || ''}</div>
                <div class="lost-card-notice">⚠️ في حال فقدان كرت العضوية،<br/>يتم إصدار كرت جديد برسوم 10 ر.س</div>
              </div>
            </div>
            <div class="position-labels">
              <div class="position-label">📍 خانة 1: كرت العضوية</div>
              <div class="position-label">📍 خانة 2: شعار الأكاديمية</div>
            </div>
            <p style="margin-top: 10px; color: #6b7280; font-size: 14px;">📐 حجم كل كرت: 9سم × 6سم</p>
            <button class="print-btn" onclick="window.print()">🖨️ طباعة الملصقات</button>
          </div>
          <div class="print-area">
            <div class="card">
              <div class="card-header">
                <div class="header-text"><h2>شركة اداء الابطال العالمية للرياضة</h2><p>Global Champions Sports Performance</p></div>
                <div class="header-logo"><img src="${origin}/images/academy-logo.png" alt="logo" /></div>
              </div>
              <div class="card-body">
                <div class="qr-container">
                  <div class="qr-section"><img src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrData)}" /></div>
                  <div class="qr-dates">
                    <span>من: ${startDate || '----'}</span>
                    <span>إلى: ${endDate || '----'}</span>
                  </div>
                </div>
                <div class="info-section">
                  <div class="info-label">الاسم</div>
                  ${memberCardData.is_vip ? '<div class="vip-badge">⭐ عضو VIP</div>' : ''}
                  <div class="member-name">${memberName}</div>
                  <div class="info-row"><span class="info-label">رقم العضوية:</span><span class="member-code">${memberCardData.member_code || ''}</span></div>
                  <div class="info-row"><span class="info-label">رقم الجوال:</span><span>${memberCardData.phone || '-'}</span></div>
                  ${(memberCardData.guardian_name_ar || memberCardData.guardian_name) ? `<div class="info-row"><span class="info-label">ولي الأمر:</span><span>${memberCardData.guardian_name_ar || memberCardData.guardian_name}</span></div>` : ''}
                  ${activitiesHtml ? `<div class="activities"><div class="activities-label">الأنشطة المسجلة</div>${activitiesHtml}</div>` : ''}
                </div>
              </div>
              <div class="card-footer">
                <div class="terms-title">شروط وأحكام:</div>
                <div>• الاشتراك محدد البداية والنهاية ولا يتم تعويض حصص غياب المشترك</div>
                <div>• المبلغ المدفوع لا يسترد بعد مرور أسبوع من الاشتراك</div>
              </div>
            </div>
            <div class="logo-card">
              <img src="${origin}/images/academy-logo.png" alt="شعار الأكاديمية" />
              <div class="contact-info">📞 ${memberCardData.branch_phone || ''}</div>
              <div class="lost-card-notice">⚠️ في حال فقدان كرت العضوية،<br/>يتم إصدار كرت جديد برسوم 10 ر.س</div>
            </div>
          </div>
        </body>
      </html>
    `;

    printWindow.document.write(printContent);
    printWindow.document.close();
    if (memberCardData.id) {
      membersAPI.markPrinted([memberCardData.id]).catch(() => {});
    }
  };

  const openEditDialog = (member) => {
    setSelectedMember(member);
    setFormData({
      name: member.name || '',
      name_ar: member.name_ar || '',
      age: member.age?.toString() || '',
      guardian_name: member.guardian_name || '',
      guardian_name_ar: member.guardian_name_ar || '',
      phone: member.phone || '',
      email: member.email || '',
      nationality: member.nationality || '',
      notes: member.notes || '',
      preferred_language: member.preferred_language || 'ar',
      is_vip: member.is_vip || false,
      activities: member.activities || []
    });
    setIsAddDialogOpen(true);
    loadLevels();
  };

  const ARABIC_DAY_TO_JS = {
    'الأحد': 0, 'الاحد': 0,
    'الإثنين': 1, 'الاثنين': 1,
    'الثلاثاء': 2,
    'الأربعاء': 3, 'الاربعاء': 3,
    'الخميس': 4,
    'الجمعة': 5,
    'السبت': 6
  };

  const localDateStr = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const generateScheduleDates = (start_date, end_date, schedule_days_arabic) => {
    if (!start_date || !end_date || !schedule_days_arabic?.length) return [];
    const targetDays = schedule_days_arabic
      .map(d => ARABIC_DAY_TO_JS[d])
      .filter(n => n !== undefined);
    if (!targetDays.length) return [];
    const [sy, sm, sd] = start_date.split('-').map(Number);
    const [ey, em, ed] = end_date.split('-').map(Number);
    const end = new Date(ey, em - 1, ed);
    const cur = new Date(sy, sm - 1, sd);
    const dates = [];
    while (cur <= end) {
      if (targetDays.includes(cur.getDay())) {
        dates.push(localDateStr(cur));
      }
      cur.setDate(cur.getDate() + 1);
    }
    return dates;
  };

  const closureMatchesActivity = (closure, activityId) => {
    const scope = closure.scope || 'all';
    if (scope === 'all') return true;
    const ids = Array.isArray(closure.activity_ids) ? closure.activity_ids : [];
    const single = closure.activity_id ? [closure.activity_id] : [];
    const all = [...ids, ...single].filter(Boolean);
    return all.length === 0 || all.includes(activityId);
  };

  const closureMatchesBranch = (closure, memberBranchId) => {
    const cb = closure.branch_id;
    if (!cb || cb === 'all') return true;
    return cb === memberBranchId;
  };

  const computeTransferInfo = (q, member, closures, freezes) => {
    const transferred = new Set();
    const transferredMeta = {};
    const replacementDates = new Set();
    if (!q.schedule_days?.length) {
      return { transferredSet: transferred, transferredMeta, replacementDates: [] };
    }
    const targetDays = q.schedule_days.map(d => ARABIC_DAY_TO_JS[d]).filter(n => n !== undefined);
    if (!targetDays.length) return { transferredSet: transferred, transferredMeta, replacementDates: [] };
    const subStart = q.start_date;
    const subEnd = q.end_date;
    if (Array.isArray(closures)) {
      for (const cl of closures) {
        if (!cl.applied) continue;
        // Applying a branch closure does not mean every member was compensated.
        // Skipped subscriptions must remain visible as unresolved dates.
        if (!closureCompensatedMember(cl, member?.id)) continue;
        if (!closureMatchesActivity(cl, q.activity_id)) continue;
        if (!closureMatchesBranch(cl, member?.branch_id)) continue;
        if (!cl.start_date || !cl.end_date) continue;
        const [csy, csm, csd] = cl.start_date.split('-').map(Number);
        const [cey, cem, ced] = cl.end_date.split('-').map(Number);
        const ce = new Date(cey, cem - 1, ced);
        const cur = new Date(csy, csm - 1, csd);
        while (cur <= ce) {
          if (targetDays.includes(cur.getDay())) {
            const ds = localDateStr(cur);
            if ((!subStart || ds >= subStart) && (!subEnd || ds <= subEnd)) {
              transferred.add(ds);
              transferredMeta[ds] = { title: cl.title_ar || cl.title_en || '', closureId: cl.id };
            }
          }
          cur.setDate(cur.getDate() + 1);
        }
      }
    }
    if (Array.isArray(freezes)) {
      for (const fz of freezes) {
        if (fz.status === 'cancelled') continue;
        if (!fz.start_date || !fz.end_date) continue;
        const records = Array.isArray(fz.extension_records) ? fz.extension_records : [];
        const matchingRecords = records.filter(rec => {
          if (rec.activity_id && rec.activity_id !== q.activity_id) return false;
          if (rec.period_start_date) {
            if (rec.period_start_date !== q.start_date) return false;
            if (rec.source_period_key && q.source_period_key && rec.source_period_key !== q.source_period_key) return false;
            if (rec.source_id && q.source_id && rec.source_id !== q.source_id) return false;
            return true;
          }
          return matchesLegacyFreezePeriod(rec, fz, q);
        });
        if (records.length && !matchingRecords.length) continue;
        for (const rec of matchingRecords) {
          const dates = Array.isArray(rec.replacement_dates) && rec.replacement_dates.length
            ? rec.replacement_dates
            : generateScheduleDates(q.start_date, q.end_date, q.schedule_days)
              .filter(date => date > rec.old_end_date && date <= rec.new_end_date && date > fz.end_date);
          dates.forEach(date => replacementDates.add(date));
        }
        const [fsy, fsm, fsd] = fz.start_date.split('-').map(Number);
        const [fey, fem, fed] = fz.end_date.split('-').map(Number);
        const fe = new Date(fey, fem - 1, fed);
        const cur = new Date(fsy, fsm - 1, fsd);
        while (cur <= fe) {
          if (targetDays.includes(cur.getDay())) {
            const ds = localDateStr(cur);
            if ((!subStart || ds >= subStart) && (!subEnd || ds <= subEnd)) {
              transferred.add(ds);
              if (!transferredMeta[ds]) {
                transferredMeta[ds] = { title: language === 'ar' ? 'تجميد العضوية' : 'Membership Freeze', freezeId: fz.id };
              }
            }
          }
          cur.setDate(cur.getDate() + 1);
        }
      }
    }
    // Replacement dates are already inside the extended subscription window.
    // Label those existing dates without appending another set of sessions.
    return { transferredSet: transferred, transferredMeta, replacementDates: [...replacementDates] };
  };

  const refreshMemberAttendance = async (memberId) => {
    try {
      const [attendanceRes, quotaRes] = await Promise.all([
        attendanceAPI.getMemberReport(memberId),
        attendanceAPI.getSessionQuota(memberId, undefined, true)
      ]);
      // Guard by member id (not generation): the preceding mutation may have
      // been awaited while another member was opened; this refresh must only
      // write if ITS member is still the one on screen.
      if (activeViewMemberIdRef.current !== memberId) return;
      setMemberAttendance(attendanceRes.data);
      setMemberSessionQuota(Array.isArray(quotaRes.data) ? quotaRes.data : []);
    } catch (e) {
      console.error('Failed to refresh attendance:', e);
    }
  };

  const handleRegisterDateAttendance = async (memberId, activityId, date) => {
    if (attendanceRegistrationLock.current) return;
    attendanceRegistrationLock.current = true;
    const key = `${activityId}_${date}`;
    setRegisteringDate(key);
    try {
      await attendanceAPI.record({ member_id: memberId, activity_id: activityId, date, notes: 'تسجيل يدوي' });
      await refreshMemberAttendance(memberId);
      toast.success(language === 'ar' ? 'تم تسجيل الحضور' : 'Attendance recorded');
    } catch (e) {
      const msg = e?.response?.data?.detail || (language === 'ar' ? 'فشل تسجيل الحضور' : 'Failed to record attendance');
      toast.error(msg);
    } finally {
      attendanceRegistrationLock.current = false;
      setRegisteringDate(null);
    }
  };

  const handleReplaceDateAttendance = async (memberId, activityId, oldDate, recordId) => {
    if (!recordId) {
      toast.error(language === 'ar' ? 'تعذر العثور على سجل الحضور' : 'Attendance record not found');
      return;
    }
    const promptMsg = language === 'ar'
      ? `استبدال تاريخ الحضور ${oldDate}\nأدخل التاريخ الجديد بصيغة YYYY-MM-DD:`
      : `Replace attendance date ${oldDate}\nEnter the new date (YYYY-MM-DD):`;
    const newDate = window.prompt(promptMsg, oldDate);
    if (!newDate) return;
    const trimmed = newDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      toast.error(language === 'ar' ? 'صيغة تاريخ غير صحيحة. استخدم YYYY-MM-DD' : 'Invalid date format. Use YYYY-MM-DD');
      return;
    }
    if (trimmed === oldDate) return;
    const key = `${activityId}_${oldDate}`;
    setRegisteringDate(key);
    try {
      await attendanceAPI.updateDate(recordId, trimmed);
      await refreshMemberAttendance(memberId);
      toast.success(language === 'ar'
        ? `تم نقل الحضور من ${oldDate} إلى ${trimmed} (عدد الحصص لم يتغيّر)`
        : `Attendance moved from ${oldDate} to ${trimmed} (session count unchanged)`);
    } catch (e) {
      const msg = e?.response?.data?.detail || (language === 'ar' ? 'فشل استبدال التاريخ' : 'Failed to replace date');
      toast.error(msg);
    } finally {
      setRegisteringDate(null);
    }
  };

  const handleDeleteAttendance = async (record) => {
    if (!selectedMember || !record?.id) {
      toast.error(language === 'ar' ? 'تعذر العثور على سجل الحضور' : 'Attendance record not found');
      return;
    }
    const msg = language === 'ar'
      ? `هل أنت متأكد من حذف سجل الحضور بتاريخ ${record.date}؟\nسيتم إرجاع الحصة للعضو وتصحيح الرصيد تلقائياً.`
      : `Delete the attendance record dated ${record.date}?\nThe session will be returned to the member automatically.`;
    if (!window.confirm(msg)) return;
    try {
      await attendanceAPI.delete(record.id);
      toast.success(language === 'ar' ? 'تم حذف سجل الحضور' : 'Attendance record deleted');
      await refreshMemberAttendance(selectedMember.id);
    } catch (e) {
      const errMsg = e?.response?.data?.detail;
      toast.error(typeof errMsg === 'string' ? errMsg : (language === 'ar' ? 'فشل حذف سجل الحضور' : 'Failed to delete attendance record'));
    }
  };

  const openViewDialog = async (member, initialTab = 'overview') => {
    // Request-generation guard: opening member (A) then quickly member (B)
    // must never let A's late responses overwrite B's displayed data.
    // Every open bumps the generation; closing the dialog bumps it too, so
    // any in-flight response from a stale generation is dropped.
    const gen = ++viewReqGenRef.current;
    const fresh = () => viewReqGenRef.current === gen;
    activeViewMemberIdRef.current = member.id;
    setSelectedMember(member);
    setViewTab(initialTab);
    setMemberReminders([]);
    setExpandedQuotaIdx(new Set());
    setExpandedFutureQuotaIdx(new Set());
    setExpandedOldDatesIdx(new Set());
    setIsViewDialogOpen(true);
    setMemberAttendance(null);
    setMemberInvoices([]);
    setMemberProductPurchases([]);
    setMemberSessionQuota([]);
    setMemberTournaments([]);
    setMemberFreezes([]);
    setMemberFreezeStats(null);
    setMemberAuditLog([]);
    setMemberSessionTransfers([]);
    setMemberTransfersLoading(true);
    setMemberTransfersError(false);
    membersAPI.getSessionTransfers(member.id).then(({ data }) => {
      if (fresh()) setMemberSessionTransfers(Array.isArray(data) ? data : []);
    }).catch(() => {
      if (fresh()) setMemberTransfersError(true);
    }).finally(() => {
      if (fresh()) setMemberTransfersLoading(false);
    });
    {
      const [invoicesRes, attendanceRes, productInvRes, quotaRes, tournamentsRes, closuresRes, fullMemberRes] = await Promise.allSettled([
        invoicesAPI.getAll({ member_id: member.id }),
        attendanceAPI.getMemberReport(member.id),
        productInvoicesAPI.getAll({ member_id: member.id }),
        attendanceAPI.getSessionQuota(member.id, undefined, true),
        tournamentsAPI.getByMember(member.id),
        dayExtensionsAPI.getClosures(),
        // List rows are fetched with exclude_photo — pull the full doc so the
        // header avatar has the photo (falls back to initials on failure).
        membersAPI.getById(member.id)
      ]);
      if (!fresh()) return;
      const data = result => result.status === 'fulfilled' ? result.value?.data : null;
      const fullMember = data(fullMemberRes);
      if (fullMember?.id === member.id) {
        setSelectedMember(prev => (prev && prev.id === member.id ? { ...prev, ...fullMember } : prev));
      }
      setMemberInvoices(Array.isArray(data(invoicesRes)) ? data(invoicesRes) : []);
      setMemberAttendance(data(attendanceRes));
      setMemberProductPurchases(Array.isArray(data(productInvRes)) ? data(productInvRes) : []);
      setMemberSessionQuota(Array.isArray(data(quotaRes)) ? data(quotaRes) : []);
      setMemberTournaments(Array.isArray(data(tournamentsRes)) ? data(tournamentsRes) : []);
      const closuresList = Array.isArray(data(closuresRes)) ? data(closuresRes) : [];
      setAppliedClosures(closuresList.filter(c => c.applied));
      [invoicesRes, attendanceRes, productInvRes, quotaRes].forEach((result, index) => {
        if (result.status === 'rejected') console.error(['Member invoices', 'Member attendance', 'Member purchases', 'Member quota'][index], result.reason);
      });
    }
    try {
      const [freezesRes, statsRes] = await Promise.all([
        freezesAPI.getMemberFreezes(member.id),
        freezesAPI.getMemberStats(member.id)
      ]);
      if (!fresh()) return;
      setMemberFreezes(freezesRes.data);
      setMemberFreezeStats(statsRes.data);
    } catch (e) {}
    if (!fresh()) return;
    setMemberAuditLog([]);
    if (isAdmin) {
      try {
        const auditRes = await membersAPI.getSubscriptionAudit(member.id);
        if (!fresh()) return;
        setMemberAuditLog(Array.isArray(auditRes.data) ? auditRes.data : []);
      } catch (e) { if (fresh()) setMemberAuditLog([]); }
    }
  };

  const closeDialog = () => {
    setIsAddDialogOpen(false);
    setSelectedMember(null);
    setFormData({
      name: '',
      name_ar: '',
      age: '',
      guardian_name: '',
      guardian_name_ar: '',
      phone: '',
      email: '',
      nationality: '',
      notes: '',
      preferred_language: 'ar',
      activities: []
    });
  };

  const openFreezeDialog = (member) => {
    // No standalone freeze modal exists — reuse the member view dialog,
    // landing directly on its freeze tab (which openViewDialog fully loads).
    setFreezeForm({ start_date: new Date().toISOString().split('T')[0], end_date: '', reason: 'personal', activity_id: '' });
    openViewDialog(member, 'freeze');
  };

  const handleCreateFreeze = async () => {
    if (!selectedMember || !freezeForm.start_date || !freezeForm.end_date || !freezeForm.activity_id) {
      toast.error(language === 'ar' ? 'يرجى تعبئة جميع الحقول' : 'Please fill all fields');
      return;
    }
    setFreezeLoading(true);
    const targetId = selectedMember.id;
    try {
      await freezesAPI.create({
        member_id: targetId,
        start_date: freezeForm.start_date,
        end_date: freezeForm.end_date,
        reason: freezeForm.reason,
        activity_id: freezeForm.activity_id === 'all' ? null : freezeForm.activity_id
      });
      toast.success(language === 'ar' ? 'تم تسجيل التجميد بنجاح' : 'Freeze recorded successfully');
      const [freezesRes, statsRes] = await Promise.all([
        freezesAPI.getMemberFreezes(targetId),
        freezesAPI.getMemberStats(targetId)
      ]);
      if (activeViewMemberIdRef.current === targetId) {
        setMemberFreezes(freezesRes.data);
        setMemberFreezeStats(statsRes.data);
      }
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || (language === 'ar' ? 'فشل في تجميد العضوية' : 'Failed to freeze membership'));
    } finally {
      setFreezeLoading(false);
    }
  };

  const handleCancelFreeze = async (freezeId) => {
    try {
      await freezesAPI.cancel(freezeId);
      toast.success(language === 'ar' ? 'تم إلغاء التجميد' : 'Freeze cancelled');
      if (selectedMember) {
        const targetId = selectedMember.id;
        const [freezesRes, statsRes] = await Promise.all([
          freezesAPI.getMemberFreezes(targetId),
          freezesAPI.getMemberStats(targetId)
        ]);
        if (activeViewMemberIdRef.current === targetId) {
          setMemberFreezes(freezesRes.data);
          setMemberFreezeStats(statsRes.data);
        }
      }
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || (language === 'ar' ? 'فشل في إلغاء التجميد' : 'Failed to cancel freeze'));
    }
  };

  const getReasonLabel = (reason) => {
    const reasons = {
      travel: language === 'ar' ? 'سفر' : 'Travel',
      medical: language === 'ar' ? 'ظرف صحي' : 'Medical',
      personal: language === 'ar' ? 'ظرف شخصي' : 'Personal',
      other: language === 'ar' ? 'أخرى' : 'Other'
    };
    return reasons[reason] || reason;
  };

  const getStatusBadge = (status) => {
    const statusMap = {
      active: { label: t('status_active'), class: 'status-active' },
      expired: { label: t('status_expired'), class: 'status-expired' },
      frozen: { label: t('status_frozen'), class: 'status-frozen' },
      pending: { label: t('status_pending'), class: 'status-pending' }
    };
    const { label, class: className } = statusMap[status] || statusMap.active;
    return <Badge className={className}>{label}</Badge>;
  };

  // Get overall member status based on activities and end dates
  const getMemberOverallStatus = (member) => {
    const activities = member.activities || [];
    if (activities.length === 0) {
      return { status: 'no_activity', label: language === 'ar' ? 'بدون نشاط' : 'No Activity', class: 'bg-gray-100 text-gray-600 border-gray-300' };
    }
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Check each activity's end_date to determine status
    const hasActiveActivity = activities.some(a => {
      if (!a.end_date) return a.status === 'active';
      const endDate = new Date(a.end_date);
      endDate.setHours(0, 0, 0, 0);
      return endDate >= today;
    });
    
    const allExpired = activities.every(a => {
      if (!a.end_date) return a.status === 'expired';
      const endDate = new Date(a.end_date);
      endDate.setHours(0, 0, 0, 0);
      return endDate < today;
    });
    
    if (hasActiveActivity) {
      return { status: 'active', label: language === 'ar' ? 'نشط' : 'Active', class: 'bg-green-100 text-green-700 border-green-300' };
    } else if (allExpired) {
      return { status: 'expired', label: language === 'ar' ? 'منتهي' : 'Expired', class: 'bg-red-100 text-red-700 border-red-300' };
    } else {
      return { status: 'inactive', label: language === 'ar' ? 'غير نشط' : 'Inactive', class: 'bg-gray-100 text-gray-600 border-gray-300' };
    }
  };

  // A member "needs renewal" when they have at least one subscription that is
  // already expired OR expiring within the next 7 days.
  // This is a SEPARATE worklist from the "expired" filter:
  // it catches active-but-soon subscriptions (e.g. a swimming sub ending in a
  // few days) AND a single expired activity on an otherwise-active member
  // (e.g. an active member whose karate ended) — cases the "expired" filter
  // (all subscriptions ended) deliberately hides.
  const memberNeedsRenewal = (member) => {
    const acts = member.activities || [];
    if (acts.length === 0) return false;
    return acts.some(a => {
      if (!a.end_date) return false;
      const days = getDaysRemaining(a.end_date);
      return days !== null && days <= 7;
    });
  };

  // Get activity status based on end date
  const getActivityStatusFromDate = (activity) => {
    if (!activity.end_date) return activity.status;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endDate = new Date(activity.end_date);
    endDate.setHours(0, 0, 0, 0);
    return endDate >= today ? 'active' : 'expired';
  };

  // Calculate days remaining for activity
  const getDaysRemaining = (endDate) => {
    if (!endDate) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(0, 0, 0, 0);
    const diffTime = end - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };


  // Permanently delete an activity period from the member (admin only)
  const handleDeleteActivity = async (activity) => {
    if (!selectedMember) return;
    const actName = activity.activity_name || '';
    let msg = language === 'ar'
      ? `هل أنت متأكد من حذف نشاط "${actName}" (${activity.start_date} → ${activity.end_date}) نهائياً من ملف العضو؟\nلا يمكن التراجع عن هذه العملية.`
      : `Permanently delete "${actName}" (${activity.start_date} → ${activity.end_date}) from this member?\nThis cannot be undone.`;
    if (activity.invoice_id || (activity.source === 'invoice' && activity.source_id)) {
      msg += language === 'ar'
        ? '\n\n⚠️ تنبيه: هذا النشاط مرتبط بفاتورة. الفاتورة نفسها لن تُحذف.'
        : '\n\n⚠️ Note: this activity is linked to an invoice. The invoice itself will NOT be deleted.';
    }
    if (!window.confirm(msg)) return;
    try {
      await membersAPI.deleteActivity(selectedMember.id, {
        activity_id: activity.activity_id,
        start_date: activity.start_date || '',
        end_date: activity.end_date || ''
      });
      toast.success(language === 'ar' ? 'تم حذف النشاط' : 'Activity deleted');
      const updatedMember = await membersAPI.getById(selectedMember.id);
      setSelectedMember(updatedMember.data);
      loadData();
    } catch (error) {
      const errorMsg = error.response?.data?.detail;
      toast.error(typeof errorMsg === 'string' ? errorMsg : (language === 'ar' ? 'فشل حذف النشاط' : 'Failed to delete activity'));
    }
  };

  // Extract canonical Arabic weekday names from a schedule string so the
  // renewal end-date can snap to a real training day (mirrors RenewalsPage).
  const RENEWAL_DAY_VARIANTS = {
    'الأحد': ['الأحد', 'الاحد'],
    'الإثنين': ['الإثنين', 'الاثنين'],
    'الثلاثاء': ['الثلاثاء'],
    'الأربعاء': ['الأربعاء', 'الاربعاء'],
    'الخميس': ['الخميس'],
    'الجمعة': ['الجمعة'],
    'السبت': ['السبت'],
  };
  const parseScheduleDays = (schedule) => {
    if (!schedule || typeof schedule !== 'string') return [];
    return Object.keys(RENEWAL_DAY_VARIANTS).filter(canon => RENEWAL_DAY_VARIANTS[canon].some(v => schedule.includes(v)));
  };

  // Open renewal dialog
  const openRenewalDialog = (activity) => {
    const endDate = new Date(activity.end_date);
    const newStartDate = new Date(endDate);
    newStartDate.setDate(newStartDate.getDate() + 1);
    const startStr = newStartDate.toISOString().split('T')[0];

    const trainingDays = (activity.training_days && activity.training_days.length > 0)
      ? activity.training_days
      : parseScheduleDays(activity.schedule);
    const weeks = 4;
    let endStr = calcEndDate(startStr, weeks, trainingDays);
    if (!endStr) {
      const newEndDate = new Date(newStartDate);
      newEndDate.setMonth(newEndDate.getMonth() + 1);
      endStr = newEndDate.toISOString().split('T')[0];
    }

    setRenewalActivity(activity);
    setRenewalForm({
      start_date: startStr,
      end_date: endStr,
      weeks,
      activity_id: activity.activity_id || '',
      activity_name: activity.activity_name || '',
      fee: activity.fee || 0,
      notes: '',
      payment_method: 'card',
      training_days: trainingDays,
      training_time: activity.training_time || '',
      day_times: activity.day_times || {},
      schedule: activity.schedule || '',
      level_id: activity.level_id || ''
    });
    setRenewalLevelSelectorState(null);
    setRenewalCouponCode('');
    setRenewalAppliedCoupon(null);
    setRenewalCouponDiscount(0);
    if (!levels || levels.length === 0) loadLevels();
    setIsRenewalDialogOpen(true);
  };

  const clearRenewalCoupon = () => {
    setRenewalAppliedCoupon(null);
    setRenewalCouponDiscount(0);
  };

  const validateRenewalCoupon = async () => {
    if (!renewalCouponCode.trim()) return;
    const subtotal = parseFloat(renewalForm.fee) || 0;
    if (subtotal <= 0) {
      toast.error(language === 'ar' ? 'أدخل الرسوم أولاً' : 'Enter the fee first');
      return;
    }
    setRenewalValidatingCoupon(true);
    try {
      const couponActivityId = renewalForm.activity_id || renewalActivity?.activity_id;
      const res = await discountsAPI.validate(renewalCouponCode, subtotal, couponActivityId ? [couponActivityId] : []);
      setRenewalAppliedCoupon(res.data.discount);
      setRenewalCouponDiscount(res.data.discount_amount || 0);
      toast.success(language === 'ar' ? 'تم تطبيق كود الخصم' : 'Coupon applied');
    } catch (error) {
      clearRenewalCoupon();
      toast.error(error.response?.data?.detail || (language === 'ar' ? 'كوبون غير صالح' : 'Invalid coupon'));
    } finally {
      setRenewalValidatingCoupon(false);
    }
  };

  // Handle renewal submission
  const handleRenewal = async () => {
    if (!selectedMember || !renewalActivity) return;
    setSaving(true);
    
    try {
      // Use the (possibly edited) activity from the form; fall back to current
      const newActivityId = renewalForm.activity_id || renewalActivity.activity_id || '';
      const newActivityName = renewalForm.activity_name || renewalActivity.activity_name;
      // Rebuild the schedule text when days/time/activity changed so it doesn't go stale
      const scheduleStr = (renewalForm.training_days || []).length > 0
        ? buildMemberSchedule(renewalForm.training_days || [], renewalForm.training_time || '', renewalForm.day_times || {})
        : (renewalForm.schedule || '');
      // Calculate invoice totals
      const subtotal = parseFloat(renewalForm.fee);
      const vatAmount = Math.round(subtotal * 0.15 * 100) / 100;
      const discountAmount = Math.round((renewalCouponDiscount || 0) * 100) / 100;
      const total = Math.max(Math.round((subtotal + vatAmount - discountAmount) * 100) / 100, 0);
      
      // Create invoice for renewal
      const invoiceData = {
        member_id: selectedMember.id,
        customer_name_ar: selectedMember.name_ar,
        customer_name: selectedMember.name,
        customer_phone: selectedMember.phone,
        items: [{
          activity_id: newActivityId,
          activity_name: newActivityName,
          fee: parseFloat(renewalForm.fee),
          period: `${renewalForm.start_date} - ${renewalForm.end_date}`,
          start_date: renewalForm.start_date,
          end_date: renewalForm.end_date,
          schedule: scheduleStr,
          training_days: renewalForm.training_days || [],
          training_time: renewalForm.training_time || '',
          day_times: renewalForm.day_times || {},
          level_id: renewalForm.level_id || '',
          is_product: false
        }],
        subtotal: subtotal,
        vat: vatAmount,
        total: total,
        discount: discountAmount,
        discount_code: renewalAppliedCoupon?.code || null,
        status: 'paid',
        payment_method: renewalForm.payment_method,
        is_renewal: true,
        notes: renewalForm.notes || `تجديد اشتراك ${newActivityName}`
      };
      
      const invoiceRes = await invoicesAPI.create(invoiceData);
      
      // Renew in place (like the Renewals page): update the same activity
      // subdoc with the edited dates/days/times/level instead of stacking a
      // duplicate copy (stacked copies used to leak onto membership cards).
      const renewedActivity = {
        activity_id: newActivityId,
        activity_name: newActivityName,
        start_date: renewalForm.start_date,
        end_date: renewalForm.end_date,
        fee: parseFloat(renewalForm.fee),
        status: 'active',
        coach_id: renewalActivity.coach_id || '',
        level_id: renewalForm.level_id || '',
        schedule: scheduleStr,
        training_days: renewalForm.training_days || [],
        training_time: renewalForm.training_time || '',
        day_times: renewalForm.day_times || {},
        source: 'invoice',
        source_id: invoiceRes.data.id,
        invoice_id: invoiceRes.data.id,
        renewed_from: renewalActivity.end_date
      };

      if (renewalActivity.activity_id) {
        await membersAPI.updateActivity(selectedMember.id, renewalActivity.activity_id, renewedActivity);
      } else {
        // Legacy activity entries without an id can't be targeted in place
        await membersAPI.addActivity(selectedMember.id, renewedActivity);
      }

      // Sync level membership when the level changed during renewal
      const oldLevelId = renewalActivity.level_id || '';
      const newLevelId = renewalForm.level_id || '';
      if (oldLevelId !== newLevelId) {
        // Independent ops: a failed detach must not block the new placement
        if (oldLevelId) {
          try {
            await levelsAPI.removeMember(oldLevelId, selectedMember.id);
          } catch (lvlErr) {
            console.warn('Old level detach warning:', lvlErr);
          }
        }
        if (newLevelId) {
          try {
            await levelsAPI.addMember(newLevelId, selectedMember.id, {
              activityId: newActivityId || undefined,
              activityName: newActivityName || undefined,
              force: true
            });
          } catch (lvlErr) {
            console.warn('Level membership sync warning:', lvlErr);
          }
        }
      }
      
      toast.success(language === 'ar' ? 'تم تجديد الاشتراك بنجاح' : 'Subscription renewed successfully');
      setIsRenewalDialogOpen(false);
      
      // Refresh member data
      const updatedMember = await membersAPI.getById(selectedMember.id);
      setSelectedMember(updatedMember.data);
      
      // Refresh invoices
      const invoicesRes = await invoicesAPI.getAll({ member_id: selectedMember.id });
      setMemberInvoices(invoicesRes.data);
      
      // Refresh members list
      loadData();
      
    } catch (error) {
      console.error('Renewal error:', error);
      const errorMsg = error.response?.data?.detail;
      const displayError = typeof errorMsg === 'string' ? errorMsg : (language === 'ar' ? 'حدث خطأ في التجديد' : 'Renewal failed');
      toast.error(displayError);
    } finally {
      setSaving(false);
    }
  };

  // Get subscription history for an activity
  const getActivityHistory = (activityId) => {
    if (!selectedMember?.activities) return [];
    return selectedMember.activities
      .filter(a => a.activity_id === activityId)
      .sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
  };

  const ACTIVITY_ICON_MAP = {
    'سباح': '🏊', 'swim': '🏊',
    'كرة': '⚽', 'football': '⚽', 'كرة قدم': '⚽',
    'كارات': '🥋', 'karate': '🥋',
    'جمباز': '🤸', 'gymnast': '🤸',
    'تنس': '🎾', 'tennis': '🎾',
    'سلة': '🏀', 'basket': '🏀',
    'طائرة': '🏐', 'volley': '🏐',
    'ملاكمة': '🥊', 'box': '🥊',
    'تايكوندو': '🥋', 'taekwondo': '🥋',
    'جودو': '🥋', 'judo': '🥋',
  };

  const getActivityIcon = (name) => {
    if (!name) return '🏅';
    const lower = name.toLowerCase();
    for (const [key, icon] of Object.entries(ACTIVITY_ICON_MAP)) {
      if (lower.includes(key)) return icon;
    }
    return '🏅';
  };

  const getActivityGroupKey = (name) => {
    if (!name) return 'other';
    const lower = name.toLowerCase();
    if (lower.includes('سباح') || lower.includes('swim')) return 'swimming';
    if (lower.includes('كرة') || lower.includes('football') || lower.includes('كرة قدم')) return 'football';
    if (lower.includes('كارات') || lower.includes('karate')) return 'karate';
    if (lower.includes('جمباز') || lower.includes('gymnast')) return 'gymnastics';
    return 'other';
  };

  const GROUP_INFO = {
    swimming: { label_ar: '🏊 السباحة', label_en: '🏊 Swimming', order: 1 },
    football: { label_ar: '⚽ كرة القدم', label_en: '⚽ Football', order: 2 },
    karate: { label_ar: '🥋 الكاراتيه', label_en: '🥋 Karate', order: 3 },
    gymnastics: { label_ar: '🤸 الجمباز', label_en: '🤸 Gymnastics', order: 4 },
    other: { label_ar: '🏅 أخرى', label_en: '🏅 Other', order: 5 },
  };

  const groupedActivities = useMemo(() => {
    const groups = {};
    const memberSets = {};
    members.forEach(m => {
      const seen = new Set();
      (m.activities || []).forEach(a => {
        if (a.activity_id && !seen.has(a.activity_id)) {
          seen.add(a.activity_id);
          if (!memberSets[a.activity_id]) memberSets[a.activity_id] = 0;
          memberSets[a.activity_id]++;
        }
      });
    });

    activities.forEach(act => {
      const name = act.name_ar || act.name || '';
      const groupKey = getActivityGroupKey(name);
      if (!groups[groupKey]) groups[groupKey] = [];
      groups[groupKey].push({
        ...act,
        icon: getActivityIcon(name),
        memberCount: memberSets[act.id] || 0
      });
    });

    return Object.entries(groups)
      .sort(([a], [b]) => (GROUP_INFO[a]?.order || 99) - (GROUP_INFO[b]?.order || 99))
      .map(([key, items]) => ({
        key,
        label: language === 'ar' ? GROUP_INFO[key]?.label_ar : GROUP_INFO[key]?.label_en,
        items: items.filter(item => {
          if (!activityFilterSearch) return true;
          const s = activityFilterSearch.toLowerCase();
          return (item.name_ar || '').toLowerCase().includes(s) || (item.name || '').toLowerCase().includes(s);
        })
      }))
      .filter(g => g.items.length > 0);
  }, [activities, members, language, activityFilterSearch]);

  const selectedActivityLabel = useMemo(() => {
    if (filterActivity === 'all') return language === 'ar' ? 'الأنشطة' : 'Activities';
    if (filterActivity.startsWith('group:')) {
      const groupKey = filterActivity.replace('group:', '');
      const info = GROUP_INFO[groupKey];
      return info ? (language === 'ar' ? info.label_ar : info.label_en) : filterActivity;
    }
    const act = activities.find(a => a.id === filterActivity);
    if (!act) return language === 'ar' ? 'الأنشطة' : 'Activities';
    const name = language === 'ar' ? (act.name_ar || act.name) : (act.name || act.name_ar);
    const icon = getActivityIcon(act.name_ar || act.name || '');
    return `${icon} ${name}`;
  }, [filterActivity, activities, language]);

  const getActivityColor = (activityName) => {
    const colorMap = {
      'السباحة': 'activity-swimming',
      'Swimming': 'activity-swimming',
      'كرة القدم': 'activity-football',
      'Football': 'activity-football',
      'الكاراتيه': 'activity-karate',
      'Karate': 'activity-karate',
      'الجمباز': 'activity-gymnastics',
      'Gymnastics': 'activity-gymnastics',
    };
    return colorMap[activityName] || '';
  };

  // Build unique schedule options filtered by current activity selection
  const scheduleOptions = useMemo(() => {
    const times = new Set();
    members.forEach(m => {
      (m.activities || []).forEach(a => {
        if (!a.schedule) return;
        if (filterActivity !== 'all') {
          if (filterActivity.startsWith('group:')) {
            const act = activities.find(ac => ac.id === a.activity_id);
            if (!act) return;
            if (getActivityGroupKey(act.name_ar || act.name || '') !== filterActivity.replace('group:', '')) return;
          } else {
            if (a.activity_id !== filterActivity) return;
          }
        }
        times.add(a.schedule);
      });
    });
    return [...times].sort();
  }, [members, filterActivity, activities]);

  const filteredMembers = members.filter(member => {
    const matchesSearch = 
      member.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      member.name_ar?.includes(searchTerm) ||
      member.member_code?.includes(searchTerm) ||
      member.phone?.includes(searchTerm);
    
    const matchesActivity = filterActivity === 'all' || 
      (filterActivity.startsWith('group:') ? 
        member.activities?.some(a => {
          const act = activities.find(ac => ac.id === a.activity_id);
          if (!act) return false;
          return getActivityGroupKey(act.name_ar || act.name || '') === filterActivity.replace('group:', '');
        }) :
        member.activities?.some(a => a.activity_id === filterActivity));
    
    // Match the filter against the member's OVERALL status (same logic as the
    // badge shown next to the name + the red "expired" count card) instead of a
    // per-activity "any matches" rule. This keeps the three consistent: a member
    // counts as "expired" only when ALL of their subscriptions have ended, so a
    // member who still has one active subscription (and just one separate
    // expired/needs-renewal activity) stays under "active", not "expired".
    const matchesStatus = filterStatus === 'all' ||
      (filterStatus === 'needs_renewal'
        ? memberNeedsRenewal(member)
        : getMemberOverallStatus(member).status === filterStatus);

    const matchesSchedule = !filterSchedule ||
      member.activities?.some(a => (a.schedule || '') === filterSchedule);

    const matchesNationality = filterNationality === 'all' ||
      ((member.nationality || '').trim() || '__none__') === filterNationality;

    const matchesVIP = filterVIP === 'all' ||
      (filterVIP === 'vip' ? !!member.is_vip : !member.is_vip);

    const matchesEdited = !filterEditedOnly || !!member.has_edits;

    return matchesSearch && matchesActivity && matchesStatus && matchesSchedule && matchesNationality && matchesVIP && matchesEdited;
  });

  const uniqueNationalities = [...new Set(
    members.map(m => (m.nationality || '').trim()).filter(Boolean)
  )].sort();

  if (loading) {
    return (
      <Layout title={t('members')}>
        <div className="flex items-center justify-center h-64">
          <div className="spinner" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout title={t('members')}>
      <div className="space-y-6" data-testid="members-page">
        {/* Header */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-3 w-full">
            <div className="relative flex-1">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder={t('search')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="ps-10"
                data-testid="search-members-input"
              />
            </div>
            <Popover open={activityFilterOpen} onOpenChange={(open) => { setActivityFilterOpen(open); if (!open) setActivityFilterSearch(''); }}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full sm:w-[200px] justify-between text-sm font-normal"
                  data-testid="filter-activity-select"
                >
                  <span className="truncate">{selectedActivityLabel}</span>
                  <ChevronDown className={`w-4 h-4 ms-1 shrink-0 opacity-50 transition-transform ${activityFilterOpen ? 'rotate-180' : ''}`} />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[280px] p-0" align="start">
                <div className="p-2 border-b">
                  <div className="relative">
                    <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none rtl:right-2.5 ltr:left-2.5 ltr:right-auto" />
                    <Input
                      placeholder={language === 'ar' ? 'بحث في الأنشطة...' : 'Search activities...'}
                      value={activityFilterSearch}
                      onChange={e => setActivityFilterSearch(e.target.value)}
                      className="h-8 ps-8 text-sm"
                      autoFocus
                    />
                  </div>
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  <button
                    className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50 transition-colors ${filterActivity === 'all' ? 'bg-primary/5 text-primary font-medium' : ''}`}
                    onClick={() => { setFilterActivity('all'); setFilterSchedule(''); setActivityFilterOpen(false); setActivityFilterSearch(''); }}
                  >
                    {filterActivity === 'all' && <Check className="w-4 h-4 text-primary shrink-0" />}
                    <Filter className={`w-4 h-4 shrink-0 ${filterActivity === 'all' ? '' : 'ms-6'} opacity-50`} />
                    <span>{language === 'ar' ? 'كل الأنشطة' : 'All Activities'}</span>
                    <Badge variant="secondary" className="ms-auto text-[10px] px-1.5">{activities.length}</Badge>
                  </button>
                  <div className="border-t" />
                  {groupedActivities.map(group => {
                    const groupTotal = group.items.reduce((sum, a) => sum + (a.memberCount || 0), 0);
                    const isGroupSelected = filterActivity === `group:${group.key}`;
                    return (
                    <div key={group.key}>
                      <button
                        className={`w-full flex items-center gap-2 px-3 py-2 text-sm font-bold hover:bg-blue-50 transition-colors sticky top-0 ${isGroupSelected ? 'bg-primary/10 text-primary' : 'bg-gray-50 text-gray-700'}`}
                        onClick={() => { setFilterActivity(`group:${group.key}`); setFilterSchedule(''); setActivityFilterOpen(false); setActivityFilterSearch(''); }}
                      >
                        {isGroupSelected && <Check className="w-4 h-4 text-primary shrink-0" />}
                        <span className={isGroupSelected ? '' : 'ms-6'}>{group.label}</span>
                        <Badge variant="secondary" className="ms-auto text-[10px] px-1.5">{groupTotal}</Badge>
                      </button>
                      {group.items.map(act => (
                        <button
                          key={act.id}
                          className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50 transition-colors ${filterActivity === act.id ? 'bg-primary/5 text-primary font-medium' : ''}`}
                          onClick={() => { setFilterActivity(act.id); setFilterSchedule(''); setActivityFilterOpen(false); setActivityFilterSearch(''); }}
                        >
                          {filterActivity === act.id && <Check className="w-4 h-4 text-primary shrink-0" />}
                          <span className={`text-base ${filterActivity === act.id ? '' : 'ms-6'}`}>{act.icon}</span>
                          <span className="flex-1 text-start truncate">{language === 'ar' ? (act.name_ar || act.name) : (act.name || act.name_ar)}</span>
                          <Badge variant="outline" className="text-[10px] px-1.5 shrink-0">
                            {act.memberCount}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  );})}
                  {groupedActivities.length === 0 && activityFilterSearch && (
                    <div className="p-4 text-center text-sm text-gray-400">
                      {language === 'ar' ? 'لا توجد نتائج' : 'No results'}
                    </div>
                  )}
                </div>
              </PopoverContent>
            </Popover>
            <div className="flex gap-1 items-center border rounded-lg p-1">
              <button
                onClick={() => setFilterStatus('all')}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${filterStatus === 'all' ? 'bg-gray-800 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
              >
                {language === 'ar' ? 'الكل' : 'All'}
              </button>
              <button
                onClick={() => setFilterStatus('active')}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${filterStatus === 'active' ? 'bg-green-600 text-white' : 'text-green-700 hover:bg-green-50'}`}
              >
                {language === 'ar' ? 'ساري' : 'Active'}
              </button>
              <button
                onClick={() => setFilterStatus('needs_renewal')}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${filterStatus === 'needs_renewal' ? 'bg-amber-500 text-white' : 'text-amber-700 hover:bg-amber-50'}`}
              >
                {language === 'ar' ? 'قرب ينتهي' : 'Renew Soon'}
              </button>
              <button
                onClick={() => setFilterStatus('expired')}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${filterStatus === 'expired' ? 'bg-red-600 text-white' : 'text-red-700 hover:bg-red-50'}`}
              >
                {language === 'ar' ? 'منتهي' : 'Expired'}
              </button>
            </div>

            {isAdmin && (
              <button
                onClick={() => setFilterEditedOnly(v => !v)}
                data-testid="filter-edited-only"
                title={language === 'ar' ? 'عرض الأعضاء الذين تم تعديل بياناتهم فقط' : 'Show only members with edited data'}
                className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1 ${filterEditedOnly ? 'bg-violet-600 text-white border-violet-600' : 'text-violet-700 border-violet-300 hover:bg-violet-50'}`}
              >
                <History className="w-3 h-3" />
                {language === 'ar' ? 'المعدَّلون فقط' : 'Edited only'}
              </button>
            )}

            {/* Schedule Combobox */}
            <Popover open={schedulePopoverOpen} onOpenChange={setSchedulePopoverOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 text-xs gap-1 max-w-[180px]">
                  <span className="truncate">{filterSchedule || (language === 'ar' ? 'كل المواعيد' : 'All schedules')}</span>
                  <ChevronDown className="w-3 h-3 opacity-50 flex-shrink-0" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0" align="start">
                <Command>
                  <CommandInput placeholder={language === 'ar' ? 'بحث عن موعد...' : 'Search schedule...'} className="h-8 text-xs" />
                  <CommandList className="max-h-52">
                    <CommandEmpty>{language === 'ar' ? 'لا توجد نتائج' : 'No results'}</CommandEmpty>
                    <CommandGroup>
                      <CommandItem value="__all__" onSelect={() => { setFilterSchedule(''); setSchedulePopoverOpen(false); }}>
                        {language === 'ar' ? 'كل المواعيد' : 'All schedules'}
                      </CommandItem>
                      {scheduleOptions.map(s => (
                        <CommandItem key={s} value={s} onSelect={() => { setFilterSchedule(s); setSchedulePopoverOpen(false); }}>
                          {s}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>

            {/* Nationality filter */}
            <select
              value={filterNationality}
              onChange={(e) => setFilterNationality(e.target.value)}
              className="h-8 text-xs rounded-md border border-input bg-background px-2 max-w-[180px]"
              data-testid="filter-nationality"
            >
              <option value="all">{language === 'ar' ? 'كل الجنسيات' : 'All nationalities'}</option>
              {uniqueNationalities.map(n => (
                <option key={n} value={n}>{n}</option>
              ))}
              <option value="__none__">{language === 'ar' ? 'بدون جنسية' : 'No nationality'}</option>
            </select>

            {/* VIP filter */}
            <select
              value={filterVIP}
              onChange={(e) => setFilterVIP(e.target.value)}
              className="h-8 text-xs rounded-md border border-input bg-background px-2 max-w-[180px]"
              data-testid="filter-vip"
            >
              <option value="all">{language === 'ar' ? 'كل العضويات' : 'All memberships'}</option>
              <option value="vip">{language === 'ar' ? 'VIP فقط' : 'VIP only'}</option>
              <option value="regular">{language === 'ar' ? 'عادي فقط' : 'Regular only'}</option>
            </select>
          </div>
          
          <div className="flex flex-wrap gap-2">
            {isAdmin && (<>
            <Button 
              variant="outline"
              size="sm"
              onClick={() => {
                const token = localStorage.getItem('token');
                const params = filterActivity !== 'all' ? { activity_id: filterActivity } : {};
                const url = exportAPI.members(params) + `&token=${token}`;
                window.open(url, '_blank');
              }}
              data-testid="export-members-btn"
            >
              <Download className="w-4 h-4 me-1" />
              Excel
            </Button>
            <Button 
              variant="outline"
              size="sm"
              onClick={() => {
                const token = localStorage.getItem('token');
                const params = filterActivity !== 'all' ? { activity_id: filterActivity } : {};
                const url = exportAPI.membersPdf(params) + `&token=${token}`;
                window.open(url, '_blank');
              }}
            >
              <Download className="w-4 h-4 me-1" />
              PDF
            </Button>
            </>)}
            <Button 
              variant="outline"
              size="sm"
              onClick={() => setIsPrintRangeOpen(true)}
              data-testid="print-members-btn"
            >
              <Printer className="w-4 h-4 me-1" />
              {language === 'ar' ? 'طباعة' : 'Print'}
            </Button>
            {branchesList.length > 1 && markedMemberIds.size > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1 border-indigo-300 text-indigo-700 hover:bg-indigo-50"
                onClick={() => openTransferDialog('bulk')}
                data-testid="bulk-transfer-btn"
              >
                <ArrowRightLeft className="w-4 h-4 me-1" />
                {language === 'ar' ? `نقل المحددين (${markedMemberIds.size})` : `Transfer Selected (${markedMemberIds.size})`}
              </Button>
            )}
            {canAddMember && (
              <Button size="sm" onClick={() => { setIsAddDialogOpen(true); loadLevels(); }} data-testid="add-member-btn">
                <Plus className="w-4 h-4 me-1" />
                {t('add_member')}
              </Button>
            )}
          </div>
        </div>

        {/* Stats Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-gray-800">{filteredMembers.length}</div>
            <div className="text-xs text-gray-500">{language === 'ar' ? 'إجمالي الأعضاء' : 'Total Members'}</div>
          </div>
          <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-green-700">{filteredMembers.filter(m => m.activities?.some(a => getActivityStatusFromDate(a) === 'active')).length}</div>
            <div className="text-xs text-green-600">{language === 'ar' ? 'اشتراك ساري' : 'Active'}</div>
          </div>
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-red-700">{filteredMembers.filter(m => m.activities?.length > 0 && m.activities.every(a => getActivityStatusFromDate(a) === 'expired')).length}</div>
            <div className="text-xs text-red-600">{language === 'ar' ? 'اشتراك منتهي' : 'Expired'}</div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-amber-700">{filteredMembers.filter(m => m.activities?.some(a => { const d = getDaysRemaining(a.end_date); return getActivityStatusFromDate(a) === 'active' && d !== null && d <= 7; })).length}</div>
            <div className="text-xs text-amber-600">{language === 'ar' ? 'ينتهي خلال أسبوع' : 'Expiring Soon'}</div>
          </div>
        </div>

        {/* Members List */}
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-8"></th>
                    <th className="hidden sm:table-cell">{language === 'ar' ? 'رقم العضوية' : 'Member ID'}</th>
                    <th>{language === 'ar' ? 'اسم العضو / ولي الأمر' : 'Member / Guardian'}</th>
                    <th>{t('phone')}</th>
                    <th className="hidden md:table-cell">{language === 'ar' ? 'الأنشطة وحالتها' : 'Activities & Status'}</th>
                    <th className="hidden lg:table-cell">{language === 'ar' ? 'تاريخ الانتهاء' : 'Expiry Date'}</th>
                    <th className="hidden lg:table-cell">{language === 'ar' ? 'ملاحظات' : 'Notes'}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-muted-foreground">
                        {t('no_data')}
                      </td>
                    </tr>
                  ) : (
                    (() => {
                      const phoneCount = {};
                      members.forEach(m => { if (m.phone) phoneCount[m.phone.trim()] = (phoneCount[m.phone.trim()] || 0) + 1; });
                      return filteredMembers.map(member => {
                      const isSharedPhone = member.phone && (phoneCount[member.phone.trim()] || 0) > 1;
                      return (
                      <tr key={member.id} data-testid={`member-row-${member.id}`} className={member.activities?.some(a => { const d = getDaysRemaining(a.end_date); const s = getActivityStatusFromDate(a); return s === 'active' && d !== null && d <= 7 && d >= 0; }) ? 'bg-amber-50' : member.activities?.every(a => getActivityStatusFromDate(a) === 'expired') && member.activities?.length > 0 ? 'bg-red-50/50' : ''}>
                        <td className="text-center">
                          {(() => {
                            const isMarked = markedMemberIds.has(member.id);
                            const toggle = async () => {
                              const willMark = !isMarked;
                              setMarkedMemberIds(prev => {
                                const next = new Set(prev);
                                if (willMark) next.add(member.id);
                                else next.delete(member.id);
                                return next;
                              });
                              try {
                                await membersAPI.setMarked(member.id, willMark);
                              } catch (e) {
                                setMarkedMemberIds(prev => {
                                  const next = new Set(prev);
                                  if (willMark) next.delete(member.id);
                                  else next.add(member.id);
                                  return next;
                                });
                                toast.error(t('error'));
                              }
                            };
                            const title = isMarked
                              ? (language === 'ar' ? 'تم التحديد - اضغط لإلغاء' : 'Marked - click to unmark')
                              : (language === 'ar' ? 'اضغط للتحديد اليدوي' : 'Click to mark');
                            return (
                              <Button
                                variant="ghost"
                                size="sm"
                                title={title}
                                className={`h-7 w-7 p-0 ${isMarked ? 'text-green-500' : 'text-gray-300 hover:text-gray-500'}`}
                                onClick={toggle}
                              >
                                {isMarked
                                  ? <CheckCircle className="w-5 h-5" />
                                  : <Circle className="w-5 h-5" />}
                              </Button>
                            );
                          })()}
                        </td>
                        <td className="font-mono text-primary font-bold hidden sm:table-cell">
                          {member.member_code || '-'}
                        </td>
                        <td>
                          <div className="flex items-start gap-1.5">
                          <button
                            type="button"
                            onClick={() => openViewDialog(member)}
                            className="text-start w-full hover:text-primary transition-colors"
                            title={language === 'ar' ? 'عرض تفاصيل العضو' : 'View member details'}
                          >
                            <div className="font-medium flex items-center gap-1.5 flex-wrap">
                              <span>{language === 'ar' ? member.name_ar : member.name}</span>
                              {member.is_vip && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold bg-gradient-to-r from-amber-400 to-yellow-500 text-white rounded px-1.5 py-0.5 shadow-sm" data-testid={`vip-badge-${member.id}`}>
                                  <Crown className="w-3 h-3" /> VIP
                                </span>
                              )}
                            </div>
                            {(member.guardian_name_ar || member.guardian_name) && (
                              <div className="text-xs text-gray-500">{language === 'ar' ? member.guardian_name_ar : member.guardian_name}</div>
                            )}
                            {member.member_code && (
                              <div className="sm:hidden text-xs font-mono text-primary font-semibold mt-0.5">#{member.member_code}</div>
                            )}
                            {member.phone && (
                              <div className={`sm:hidden text-xs mt-0.5 ${isSharedPhone ? 'text-amber-600 font-medium' : 'text-gray-500'}`} dir="ltr">
                                {member.phone}{isSharedPhone && <span className="ms-1 text-xs bg-amber-100 text-amber-700 rounded px-1" dir="rtl">مشترك</span>}
                              </div>
                            )}
                          </button>
                          {isAdmin && member.has_edits && (
                            <button
                              type="button"
                              onClick={() => openMemberEditHistory(member)}
                              className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold bg-orange-100 text-orange-700 border border-orange-300 rounded px-1.5 py-0.5 hover:bg-orange-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"
                              data-testid={`edited-badge-${member.id}`}
                              aria-label={language === 'ar' ? `عرض تعديلات ${member.name_ar || member.name || ''}` : `View edits for ${member.name || member.name_ar || ''}`}
                              title={language === 'ar' ? 'عرض ما تغيّر والقيم السابقة والجديدة' : 'View changed fields and their previous and new values'}
                            >
                              <History className="w-3 h-3" /> {language === 'ar' ? 'مُعدَّل' : 'Edited'}
                            </button>
                          )}
                          </div>
                        </td>
                        <td dir="ltr" className="text-start">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openViewDialog(member)}
                              className={`hover:text-primary transition-colors ${isSharedPhone ? 'text-amber-600 font-medium' : ''}`}
                              title={isSharedPhone ? (language === 'ar' ? 'رقم مشترك - اضغط لعرض التفاصيل' : 'Shared phone - click to view details') : (language === 'ar' ? 'عرض تفاصيل العضو' : 'View member details')}
                            >
                              {member.phone}
                              {isSharedPhone && <span className="ms-1 text-xs bg-amber-100 text-amber-700 rounded px-1" dir="rtl">مشترك</span>}
                            </button>
                            {member.phone && canViewPhones && (
                              <a
                                href={whatsappChatUrl(member.phone)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-green-600 hover:text-green-700 p-1 rounded hover:bg-green-50 transition-colors"
                                title={language === 'ar' ? 'واتساب' : 'WhatsApp'}
                              >
                                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                              </a>
                            )}
                            {member.phone && canViewPhones && (
                              <a
                                href={whatsappChatUrl(member.phone, buildWelcomeText(member))}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-emerald-700 hover:text-emerald-800 p-1 rounded hover:bg-emerald-50 transition-colors text-base leading-none"
                                title={language === 'ar' ? 'إرسال رسالة ترحيب' : 'Send welcome message'}
                              >
                                👋
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="hidden md:table-cell">
                          <div className="flex flex-col gap-1">
                            {member.activities?.map((activity, idx) => {
                              const actStatus = getActivityStatusFromDate(activity);
                              const statusLabel = actStatus === 'active' 
                                ? (language === 'ar' ? 'ساري' : 'Active')
                                : (language === 'ar' ? 'منتهي' : 'Expired');
                              const endDateText = activity.end_date 
                                ? new Date(activity.end_date).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-US')
                                : '-';
                              return (
                              <div key={idx} className="flex items-center gap-2 flex-wrap">
                                <Badge 
                                  variant="outline"
                                  className={getActivityColor(activity.activity_name)}
                                >
                                  {activity.activity_name}
                                </Badge>
                                <Badge 
                                  variant="outline"
                                  className={`text-xs ${
                                    actStatus === 'active' 
                                      ? 'bg-green-100 text-green-700 border-green-300' 
                                      : 'bg-red-100 text-red-700 border-red-300'
                                  }`}
                                >
                                  {statusLabel}
                                </Badge>
                                <span className="text-xs text-muted-foreground">
                                  {language === 'ar' ? 'حتى' : 'until'} {endDateText}
                                </span>
                              </div>
                            )})}
                            {(!member.activities || member.activities.length === 0) && (
                              <span className="text-muted-foreground text-sm">{language === 'ar' ? 'لا يوجد أنشطة' : 'No activities'}</span>
                            )}
                          </div>
                        </td>
                        <td className="hidden lg:table-cell">
                          {member.activities?.length > 0 ? (
                            <div className="flex flex-col gap-1">
                              {member.activities.map((activity, idx) => {
                                const endDate = activity.end_date ? new Date(activity.end_date) : null;
                                const daysLeft = getDaysRemaining(activity.end_date);
                                const actStatus = getActivityStatusFromDate(activity);
                                return (
                                  <div key={idx} className={`text-xs font-medium ${actStatus === 'expired' ? 'text-red-600' : daysLeft !== null && daysLeft <= 7 ? 'text-amber-600' : 'text-gray-700'}`}>
                                    {endDate ? endDate.toLocaleDateString('ar-SA') : '-'}
                                    {daysLeft !== null && actStatus === 'active' && (
                                      <span className="text-[10px] text-gray-400 mr-1">({daysLeft} {language === 'ar' ? 'يوم' : 'd'})</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : '-'}
                        </td>
                        <td className="max-w-[150px] hidden lg:table-cell">
                          {member.notes ? (
                            <span className="text-sm text-gray-600 truncate block" title={member.notes}>
                              {member.notes.length > 30 ? member.notes.substring(0, 30) + '...' : member.notes}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-sm">-</span>
                          )}
                        </td>
                        <td>
                          <div className="action-buttons">
                            {isAdmin && (
                              <button
                                type="button"
                                className="action-button"
                                onClick={() => openMemberEditHistory(member)}
                                data-testid={`member-edit-history-${member.id}`}
                                aria-label={language === 'ar' ? 'عرض سجل التعديلات' : 'View edit history'}
                                title={language === 'ar' ? 'عرض سجل التعديلات' : 'View edit history'}
                              >
                                <History className="w-4 h-4" />
                              </button>
                            )}
                            <button 
                              className="action-button"
                              onClick={() => openViewDialog(member)}
                              data-testid={`view-member-${member.id}`}
                              title={language === 'ar' ? 'عرض' : 'View'}
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button 
                              className="action-button"
                              onClick={() => openMemberCardDialog(member)}
                              data-testid={`card-member-${member.id}`}
                              title={language === 'ar' ? 'كرت العضوية' : 'Member Card'}
                            >
                              <CreditCard className="w-4 h-4" />
                            </button>
                            <button 
                              className="action-button"
                              onClick={() => openEditDialog(member)}
                              data-testid={`edit-member-${member.id}`}
                              title={language === 'ar' ? 'تعديل' : 'Edit'}
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button 
                              className="action-button"
                              onClick={() => openFreezeDialog(member)}
                              title={language === 'ar' ? 'تجميد' : 'Freeze'}
                            >
                              <Snowflake className="w-4 h-4 text-blue-500" />
                            </button>
                            {branchesList.length > 1 && (
                              <button 
                                className="action-button"
                                onClick={() => openTransferDialog('single', member)}
                                data-testid={`transfer-member-${member.id}`}
                                title={language === 'ar' ? 'نقل لفرع آخر' : 'Transfer to branch'}
                              >
                                <ArrowRightLeft className="w-4 h-4 text-indigo-500" />
                              </button>
                            )}
                            <button 
                              className="action-button danger"
                              onClick={() => handleDelete(member.id)}
                              data-testid={`delete-member-${member.id}`}
                              title={language === 'ar' ? 'حذف' : 'Delete'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )});
                    })()
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Add/Edit Dialog */}
        <Dialog open={isPrintRangeOpen} onOpenChange={setIsPrintRangeOpen}>
          <DialogContent className="max-w-md" dir="rtl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-orange-500" />
                طباعة الأعضاء حسب التاريخ
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <p className="text-sm text-gray-600">
                اختر مدى التاريخ حسب تاريخ تسجيل العضو. اتركه فارغاً لطباعة الكل.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>من تاريخ</Label>
                  <Input type="date" value={printFromDate} onChange={(e) => setPrintFromDate(e.target.value)} />
                </div>
                <div>
                  <Label>إلى تاريخ</Label>
                  <Input type="date" value={printToDate} onChange={(e) => setPrintToDate(e.target.value)} />
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  const today = new Date().toISOString().split('T')[0];
                  setPrintFromDate(today); setPrintToDate(today);
                }}>اليوم</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  const now = new Date();
                  const start = new Date(now.getFullYear(), now.getMonth(), 1);
                  setPrintFromDate(start.toISOString().split('T')[0]);
                  setPrintToDate(now.toISOString().split('T')[0]);
                }}>هذا الشهر</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  setPrintFromDate(''); setPrintToDate('');
                }}>الكل</Button>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsPrintRangeOpen(false)}>إلغاء</Button>
              <Button className="bg-orange-500 hover:bg-orange-600" onClick={handlePrintMembersRange}>
                <Printer className="w-4 h-4 me-1" /> طباعة
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Transfer to Branch Dialog */}
        <Dialog open={!!transferDialog} onOpenChange={(o) => { if (!o) setTransferDialog(null); }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-indigo-600" />
                {language === 'ar' ? 'نقل لفرع آخر' : 'Transfer to another branch'}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <p className="text-sm text-gray-600">
                {transferDialog?.mode === 'bulk'
                  ? (language === 'ar'
                      ? `سيتم نقل ${transferDialog?.memberIds?.length || 0} عضو للفرع الجديد. سيحتفظ كل عضو بأيام ومواعيد التدريب والاشتراك، ويُعاد توزيعه على المستويات في الفرع الجديد.`
                      : `${transferDialog?.memberIds?.length || 0} member(s) will move to the new branch. Training days/times and subscription are kept; members are re-assigned to levels at the new branch.`)
                  : (language === 'ar'
                      ? `سيتم نقل "${transferDialog?.member?.name_ar || transferDialog?.member?.name || ''}" للفرع الجديد مع الاحتفاظ بأيام ومواعيد التدريب والاشتراك، وإعادة التوزيع على المستويات.`
                      : `"${transferDialog?.member?.name || transferDialog?.member?.name_ar || ''}" will move to the new branch. Training days/times and subscription are kept; level re-assignment will be needed.`)}
              </p>
              <div>
                <Label>{language === 'ar' ? 'الفرع الجديد' : 'New branch'}</Label>
                <Select value={transferBranchId} onValueChange={setTransferBranchId}>
                  <SelectTrigger data-testid="transfer-branch-select">
                    <SelectValue placeholder={language === 'ar' ? 'اختر الفرع' : 'Select branch'} />
                  </SelectTrigger>
                  <SelectContent>
                    {branchesList
                      .filter(b => transferDialog?.mode === 'single' ? b.id !== transferDialog?.member?.branch_id : true)
                      .map(b => (
                        <SelectItem key={b.id} value={b.id}>
                          {language === 'ar' ? (b.name_ar || b.name) : (b.name || b.name_ar)}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{language === 'ar' ? 'تاريخ النقل' : 'Transfer date'}</Label>
                <Input type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTransferDialog(null)} disabled={transferring}>
                {language === 'ar' ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button
                className="bg-indigo-600 hover:bg-indigo-700"
                onClick={handleConfirmTransfer}
                disabled={transferring || !transferBranchId}
                data-testid="confirm-transfer-btn"
              >
                {transferring
                  ? <Loader2 className="w-4 h-4 me-1 animate-spin" />
                  : <ArrowRightLeft className="w-4 h-4 me-1" />}
                {language === 'ar' ? 'تأكيد النقل' : 'Confirm transfer'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {selectedMember ? t('edit_member') : t('add_member')}
              </DialogTitle>
            </DialogHeader>
            
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Name - Required */}
                <div className="space-y-2 sm:col-span-2">
                  <Label>{language === 'ar' ? 'الاسم' : 'Name'} <span className="text-red-500">*</span></Label>
                  <Input
                    value={formData.name_ar}
                    onChange={(e) => setFormData({...formData, name_ar: e.target.value, name: e.target.value})}
                    required
                    placeholder={language === 'ar' ? 'أدخل اسم العضو' : 'Enter member name'}
                    data-testid="member-name-ar-input"
                  />
                </div>
                
                {/* Phone - Required */}
                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'رقم الجوال' : 'Phone'} <span className="text-red-500">*</span></Label>
                  <Input
                    value={formData.phone}
                    onChange={(e) => setFormData({...formData, phone: e.target.value})}
                    type="tel"
                    dir="ltr"
                    required
                    placeholder="05xxxxxxxx"
                    data-testid="member-phone-input"
                    className={(() => {
                      if (!selectedMember && formData.phone.length >= 7) {
                        const dups = members.filter(m => m.phone && m.phone.trim() === formData.phone.trim());
                        if (dups.length) return 'border-orange-500 focus-visible:ring-orange-400';
                      }
                      return '';
                    })()}
                  />
                  {/* Duplicate phone warning */}
                  {(() => {
                    if (!selectedMember && formData.phone.length >= 7) {
                      const dups = members.filter(m => m.phone && m.phone.trim() === formData.phone.trim());
                      if (dups.length) {
                        return (
                          <div className="bg-orange-50 border border-orange-300 rounded-md px-3 py-2 text-sm text-orange-800" dir="rtl">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-lg">⚠️</span>
                              <span className="font-semibold">
                                {language === 'ar' ? `الرقم مسجّل مسبقاً لـ ${dups.length} عضو:` : `Number already used by ${dups.length} member(s):`}
                              </span>
                            </div>
                            <ul className="space-y-0.5 ps-7">
                              {dups.map(d => (
                                <li key={d.id} className="flex items-center gap-1">
                                  <span className="font-mono text-primary font-bold text-xs">#{d.member_code || d.member_id || d.id}</span>
                                  <strong>{d.name_ar || d.name}</strong>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      }
                    }
                    return null;
                  })()}
                </div>
                
                {/* Age - Optional */}
                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'العمر' : 'Age'} <span className="text-gray-400 text-xs">({language === 'ar' ? 'اختياري' : 'optional'})</span></Label>
                  <Input
                    value={formData.age}
                    onChange={(e) => setFormData({...formData, age: e.target.value})}
                    type="number"
                    min="1"
                    max="100"
                    placeholder={language === 'ar' ? 'العمر' : 'Age'}
                    data-testid="member-age-input"
                  />
                </div>
                
                {/* Nationality */}
                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'الجنسية' : 'Nationality'}</Label>
                  <NationalitySelect
                    value={formData.nationality || ''}
                    onChange={(val) => setFormData({ ...formData, nationality: val })}
                    language={language}
                    placeholder={language === 'ar' ? 'ابحث واختر الجنسية' : 'Search nationality'}
                    data-testid="member-nationality-input"
                  />
                </div>
                
                {/* VIP membership toggle */}
                <div className="sm:col-span-2">
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 cursor-pointer" data-testid="member-vip-toggle">
                    <div className="flex items-center gap-2">
                      <Crown className="w-5 h-5 text-amber-500" />
                      <div>
                        <div className="text-sm font-semibold text-amber-800">{language === 'ar' ? 'عضوية VIP' : 'VIP membership'}</div>
                        <div className="text-xs text-amber-700/80">{language === 'ar' ? 'يسمح للعضو بالحضور في أي فرع' : 'Lets the member attend any branch'}</div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!!formData.is_vip}
                      onChange={(e) => setFormData({ ...formData, is_vip: e.target.checked })}
                      className="w-5 h-5 accent-amber-500"
                    />
                  </label>
                </div>

                {/* Notes - Optional */}
                <div className="space-y-2 sm:col-span-2">
                  <Label>{language === 'ar' ? 'الملاحظات' : 'Notes'}</Label>
                  <Textarea
                    value={formData.notes}
                    onChange={(e) => setFormData({...formData, notes: e.target.value})}
                    placeholder={language === 'ar' ? 'أضف ملاحظات...' : 'Add notes...'}
                    data-testid="member-notes-input"
                  />
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label>{language === 'ar' ? 'لغة التواصل (الفواتير والرسائل)' : 'Communication language (invoices & messages)'}</Label>
                  <select
                    value={formData.preferred_language || 'ar'}
                    onChange={(e) => setFormData({...formData, preferred_language: e.target.value})}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    data-testid="member-preferred-language-select"
                  >
                    <option value="ar">{language === 'ar' ? 'العربية' : 'Arabic'}</option>
                    <option value="en">{language === 'ar' ? 'الإنجليزية' : 'English'}</option>
                  </select>
                </div>
                
                {/* Activity Section - Only for new members */}
                {!selectedMember && (
                  <div className="sm:col-span-2 border-t pt-4 mt-4">
                    <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                      <Activity className="w-5 h-5 text-primary" />
                      {language === 'ar' ? 'النشاط (اختياري)' : 'Activity (Optional)'}
                    </h3>
                    
                    {/* Activity Selection Dropdown */}
                    <div className="space-y-2 mb-4">
                      <Label>{language === 'ar' ? 'اختر النشاط' : 'Select Activity'}</Label>
                      <Select 
                        value={activityForm.activity_id || 'none'} 
                        onValueChange={(value) => {
                          const activity = activities.find(a => a.id === value);
                          if (value === 'none') {
                            setActivityForm({
                              ...activityForm,
                              activity_id: '',
                              training_days: [],
                              training_time: '',
                              day_times: {},
                              schedule: '',
                              level_id: ''
                            });
                          } else {
                            setActivityForm({
                              ...activityForm,
                              activity_id: value
                            });
                          }
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={language === 'ar' ? '+ اختر نشاط لإضافته' : '+ Select activity to add'} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">{language === 'ar' ? '-- بدون نشاط --' : '-- No Activity --'}</SelectItem>
                          {scopeActivitiesToBranch(activities, activityPickerBranch).map(activity => (
                            <SelectItem key={activity.id} value={activity.id}>
                              {language === 'ar' ? activity.name_ar : activity.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    
                    {/* Activity Details - Show only when activity is selected */}
                    {activityForm.activity_id && (
                      <div className="p-4 bg-muted/50 rounded-lg border space-y-4">
                        <div className="flex items-center justify-between">
                          <p className="font-medium">
                            {(() => {
                              const activity = activities.find(a => a.id === activityForm.activity_id);
                              return language === 'ar' ? activity?.name_ar : activity?.name;
                            })()}
                          </p>
                          <Button 
                            type="button" 
                            variant="ghost" 
                            size="icon" 
                            onClick={() => setActivityForm({...activityForm, activity_id: '', training_days: [], training_time: '', day_times: {}, schedule: '', level_id: ''})} 
                            className="text-destructive h-8 w-8"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                        
                        {/* Dates Row */}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-2">
                            <Label className="text-sm font-medium">{language === 'ar' ? 'تاريخ البداية' : 'Start Date'}</Label>
                            <Input
                              type="date"
                              value={activityForm.start_date}
                              onChange={(e) => setActivityForm({...activityForm, start_date: e.target.value})}
                              className="h-12 text-base"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label className="text-sm font-medium">{language === 'ar' ? 'تاريخ النهاية' : 'End Date'}</Label>
                            <Input
                              type="date"
                              value={activityForm.end_date}
                              onChange={(e) => setActivityForm({...activityForm, end_date: e.target.value})}
                              className="h-12 text-base"
                            />
                          </div>
                        </div>
                        
                        {/* Training schedule: days + per-day times */}
                        <ScheduleDaysTimeEditor
                          value={activityForm}
                          onChange={(patch) => setActivityForm({ ...activityForm, ...patch })}
                          language={language}
                        />
                        
                        {/* Level Selection - Cascading like Invoices */}
                        <div className="space-y-2">
                          <Label className="text-xs">{language === 'ar' ? 'المستوى' : 'Level'}</Label>
                          
                          {!memberLevelSelectorState ? (
                            <div>
                              {activityForm.level_id ? (
                                <div className="flex items-center justify-between p-2 border rounded-lg bg-gray-50">
                                  <span className="text-sm">
                                    {(() => {
                                      const level = levels.find(l => l.id === activityForm.level_id);
                                      if (!level) return '';
                                      const label = level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`);
                                      return level.activity_name ? `${label} - ${level.activity_name}` : label;
                                    })()}
                                  </span>
                                  <div className="flex gap-1">
                                    <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })}>
                                      {language === 'ar' ? 'تغيير' : 'Change'}
                                    </Button>
                                    <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-red-500" onClick={() => setActivityForm({...activityForm, level_id: ''})}>
                                      ✕
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <Button 
                                  type="button" 
                                  variant="outline" 
                                  className="w-full h-8 text-sm justify-start gap-2"
                                  onClick={() => setMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })}
                                >
                                  <span>🎯</span>
                                  {language === 'ar' ? 'اختر المستوى' : 'Select Level'}
                                </Button>
                              )}
                            </div>
                          ) : (
                            <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
                              <div className="flex items-center justify-between p-2 bg-gray-100 border-b">
                                <div className="flex items-center gap-2">
                                  {memberLevelSelectorState.step !== 'activity' && (
                                    <Button type="button" variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => {
                                      if (memberLevelSelectorState.step === 'level') {
                                        setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'time', selectedTime: '' });
                                      } else if (memberLevelSelectorState.step === 'time') {
                                        setMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' });
                                      }
                                    }}>
                                      {language === 'ar' ? '→' : '←'}
                                    </Button>
                                  )}
                                  <span className="text-xs font-medium text-gray-600">
                                    {memberLevelSelectorState.step === 'activity' && (language === 'ar' ? 'اختر النشاط' : 'Select Activity')}
                                    {memberLevelSelectorState.step === 'time' && (language === 'ar' ? 'اختر الساعة' : 'Select Time')}
                                    {memberLevelSelectorState.step === 'level' && (language === 'ar' ? 'اختر المستوى' : 'Select Level')}
                                  </span>
                                </div>
                                <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setMemberLevelSelectorState(null)}>
                                  ✕
                                </Button>
                              </div>
                              
                              {memberLevelSelectorState.step === 'activity' && (
                                <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                                  {MAIN_ACTIVITIES_FOR_LEVELS.map(activity => {
                                    const activityLevels = addPickerGrouped[activity.id] || {};
                                    const timeCount = Object.keys(activityLevels).length;
                                    if (timeCount === 0) return null;
                                    return (
                                      <button
                                        key={activity.id}
                                        type="button"
                                        className={`w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors ${activity.color} bg-opacity-10`}
                                        onClick={() => setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'time', selectedActivity: activity.id })}
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="text-xl">{activity.icon}</span>
                                          <span className="font-medium">{language === 'ar' ? activity.name_ar : activity.name_en}</span>
                                        </div>
                                        <div className="flex items-center gap-1 text-gray-500">
                                          <span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span>
                                          <span>{language === 'ar' ? '←' : '→'}</span>
                                        </div>
                                      </button>
                                    );
                                  })}
                                  {Object.keys(addPickerGrouped).filter(k => k !== 'other' && !MAIN_ACTIVITIES_FOR_LEVELS.some(a => a.id === k)).sort((a, b) => a.localeCompare(b, 'ar')).map(customKey => {
                                    const timeCount = Object.keys(addPickerGrouped[customKey] || {}).length;
                                    if (timeCount === 0) return null;
                                    return (
                                      <button key={customKey} type="button" className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors bg-purple-500 bg-opacity-10"
                                        onClick={() => setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'time', selectedActivity: customKey })}>
                                        <div className="flex items-center gap-2"><span className="text-xl">🎽</span><span className="font-medium">{customKey}</span></div>
                                        <div className="flex items-center gap-1 text-gray-500"><span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span><span>{language === 'ar' ? '←' : '→'}</span></div>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              
                              {memberLevelSelectorState.step === 'time' && (
                                <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                                  {Object.entries(addPickerGrouped[memberLevelSelectorState.selectedActivity] || {}).filter(([ts]) => sameScheduledTime(ts, activityForm.training_time)).sort(([a], [b]) => (parseInt(hourFromTime(a)) || 0) - (parseInt(hourFromTime(b)) || 0)).map(([timeSlot, timeLevels]) => {
                                    const totalMembers = timeLevels.reduce((sum, l) => sum + countLevelMembersForForm(l, activityForm.training_days || [], activityForm.start_date || ''), 0);
                                    const totalCapacity = timeLevels.reduce((sum, l) => sum + (l.capacity || 10), 0);
                                    return (
                                      <button
                                        key={timeSlot}
                                        type="button"
                                        className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-blue-50 transition-colors border"
                                        onClick={() => setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'level', selectedTime: timeSlot })}
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="text-lg">🕐</span>
                                          <span className="font-medium text-sm">{timeSlot}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <span className="text-xs text-gray-500">
                                            {timeLevels.length} {language === 'ar' ? 'مستويات' : 'levels'} • {totalMembers}/{totalCapacity}
                                          </span>
                                          <span className="text-gray-400">{language === 'ar' ? '←' : '→'}</span>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              
                              {memberLevelSelectorState.step === 'level' && (
                                <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                                  {(addPickerGrouped[memberLevelSelectorState.selectedActivity]?.[memberLevelSelectorState.selectedTime] || [])
                                    .sort((a, b) => a.level_number - b.level_number)
                                    .map(level => {
                                      const memberCount = countLevelMembersForForm(level, activityForm.training_days || [], activityForm.start_date || '');
                                      const maxCapacity = level.capacity || 10;
                                      const isFull = memberCount >= maxCapacity;
                                      const fillPercent = Math.round((memberCount / maxCapacity) * 100);
                                      const levelCoach = level.coach_id ? (coaches || []).find(c => c.id === level.coach_id) : null;
                                      const coachName = levelCoach ? (levelCoach.name_ar || levelCoach.name) : null;
                                      return (
                                        <button
                                          key={level.id}
                                          type="button"
                                          className={`w-full p-2 rounded-lg transition-colors border ${isFull ? 'bg-red-50 border-red-200 hover:bg-red-100' : 'hover:bg-green-50 border-gray-200'}`}
                                          onClick={() => {
                                            setActivityForm({...activityForm, level_id: level.id});
                                            setMemberLevelSelectorState(null);
                                          }}
                                        >
                                          <div className="flex items-center justify-between mb-1">
                                            <span className={`font-bold ${isFull ? 'text-red-600' : 'text-gray-800'}`}>
                                              {level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`)}
                                            </span>
                                            <span className={`text-sm ${isFull ? 'text-red-600' : 'text-gray-600'}`}>
                                              {memberCount}/{maxCapacity} {isFull && '⚠️'}
                                            </span>
                                          </div>
                                          {(level.time_slot || level.schedule || memberLevelSelectorState.selectedTime) && (
                                            <div className="text-xs font-bold text-amber-700 mb-1 text-right flex items-center justify-end gap-1">
                                              <span>🕐</span><span>{level.time_slot || level.schedule || memberLevelSelectorState.selectedTime}</span>
                                            </div>
                                          )}
                                          {coachName && (
                                            <div className="text-xs text-blue-600 mb-1 text-right">
                                              👤 {language === 'ar' ? 'المدرب: ' : 'Coach: '}{coachName}
                                            </div>
                                          )}
                                          <div className="w-full bg-gray-200 rounded-full h-1.5">
                                            <div 
                                              className={`h-1.5 rounded-full ${isFull ? 'bg-red-500' : 'bg-green-500'}`}
                                              style={{ width: `${Math.min(fillPercent, 100)}%` }}
                                            />
                                          </div>
                                        </button>
                                      );
                                    })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  {t('cancel')}
                </Button>
                <Button type="submit" disabled={saving} data-testid="save-member-btn">
                  {saving && <Loader2 className="w-4 h-4 me-2 animate-spin" />}
                  {t('save')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {isAdmin && (
          <MemberEditHistoryDialog
            key={editHistoryScope}
            open={Boolean(editHistoryTarget && editHistoryTarget.scope === editHistoryScope)}
            onOpenChange={(open) => { if (!open) setEditHistoryTarget(null); }}
            member={editHistoryTarget?.scope === editHistoryScope ? editHistoryTarget.member : null}
            language={language}
            isAdmin={isAdmin}
            activeBranchId={selectedBranchId}
          />
        )}

        {/* View Member Dialog */}
        <Dialog open={isViewDialogOpen} onOpenChange={(open) => {
          setIsViewDialogOpen(open);
          if (!open) {
            // Invalidate any still-pending member-data requests.
            viewReqGenRef.current++;
            activeViewMemberIdRef.current = null;
            // When the dialog was opened via a ?focus= link from another page
            // (today-attendance, levels board, renewals, global search, ...),
            // closing it should land the admin back on the page they came
            // from instead of leaving them stranded on the members list.
            const focusParam = searchParams.get('focus');
            const fromParam = searchParams.get('from');
            if (focusParam || fromParam) {
              const idx = window.history.state?.idx;
              if (typeof idx === 'number' && idx > 0) {
                navigate(-1);
              } else if (fromParam === 'renewals') {
                navigate('/admin/renewals');
              } else {
                // Direct link with no in-app history: just clear the params
                // so the dialog does not re-open on the next members reload.
                navigate('/admin/members', { replace: true });
              }
            }
          }
        }}>
          <DialogContent className="h-[96dvh] max-h-[96dvh] w-[98vw] max-w-[1600px] min-w-0 content-start overflow-x-hidden overflow-y-auto p-3 sm:w-[96vw] sm:p-5">
            <DialogHeader>
              <DialogTitle className="flex min-w-0 flex-wrap items-center gap-2 pr-8 leading-normal">
                <MemberAvatar photo={selectedMember?.photo} name={language === 'ar' ? (selectedMember?.name_ar || selectedMember?.name) : (selectedMember?.name || selectedMember?.name_ar)} size="md" className="w-10 h-10" />
                <span className="min-w-0 flex-[1_1_12rem] break-words">{language === 'ar' ? selectedMember?.name_ar : selectedMember?.name}</span>
                {selectedMember && (
                  <>
                    {isAdmin && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        onClick={() => openMemberEditHistory(selectedMember)}
                        data-testid="view-dialog-edit-history"
                      >
                        <History className="w-4 h-4" />
                        {language === 'ar' ? 'سجل التعديلات' : 'Edit History'}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      onClick={() => { setIsViewDialogOpen(false); openMemberCardDialog(selectedMember); }}
                      title={language === 'ar' ? 'طباعة كارت العضوية' : 'Print Membership Card'}
                    >
                      <CreditCard className="w-4 h-4" />
                      {language === 'ar' ? 'طباعة الكارت' : 'Print Card'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      onClick={() => handlePrintMemberSubscriptions(selectedMember)}
                      title={language === 'ar' ? 'طباعة كشف بكل اشتراكات العضو' : 'Print all subscriptions'}
                    >
                      <Printer className="w-4 h-4" />
                      {language === 'ar' ? 'طباعة الاشتراكات' : 'Print Subscriptions'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      onClick={() => { setIsViewDialogOpen(false); openEditDialog(selectedMember); }}
                      title={language === 'ar' ? 'تعديل بيانات العضو (الاسم، الجوال، العمر...)' : 'Edit member info'}
                    >
                      <Edit className="w-4 h-4" />
                      {language === 'ar' ? 'تعديل البيانات' : 'Edit Info'}
                    </Button>
                    {branchesList.length > 1 && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        onClick={() => { setIsViewDialogOpen(false); openTransferDialog('single', selectedMember); }}
                        title={language === 'ar' ? 'نقل لفرع آخر' : 'Transfer to branch'}
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                        {language === 'ar' ? 'نقل لفرع' : 'Transfer'}
                      </Button>
                    )}
                  </>
                )}
              </DialogTitle>
            </DialogHeader>
            
            {selectedMember && (
              <div className="min-w-0 space-y-6">
                {/* Tabs */}
                <div className="flex min-w-0 max-w-full gap-2 overflow-x-auto whitespace-nowrap border-b pb-px [-webkit-overflow-scrolling:touch] [&>button]:shrink-0">
                  <button onClick={() => setViewTab('overview')} className={`shrink-0 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewTab === 'overview' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <Eye className="w-4 h-4 inline me-1" />{language === 'ar' ? 'نظرة عامة' : 'Overview'}
                  </button>
                  <button
                    onClick={() => setViewTab('info')}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'info' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <User className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'البيانات' : 'Info'}
                  </button>
                  <button
                    onClick={() => setViewTab('activities')}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'activities' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Activity className="w-4 h-4 inline me-1" />
                    {t('activities')} ({selectedMember.activities?.length || 0})
                  </button>
                  <button
                    onClick={() => setViewTab('invoices')}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'invoices' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Receipt className="w-4 h-4 inline me-1" />
                    {t('invoices')} ({memberInvoices.length})
                  </button>
                  <button
                    onClick={() => setViewTab('history')}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'history' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <History className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'سجل التجديدات' : 'Renewal History'}
                  </button>
                  <button
                    onClick={() => setViewTab('attendance')}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'attendance' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Calendar className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'الحضور' : 'Attendance'}
                    {memberAttendance?.summary && (
                      <span className="ms-1 text-xs bg-red-100 text-red-700 px-1.5 py-0.5 rounded">
                        {memberAttendance.summary.absent_count}
                      </span>
                    )}
                  </button>
                  <button onClick={() => setViewTab('session-transfers')} className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewTab === 'session-transfers' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <ArrowRightLeft className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'الحصص المنقولة' : 'Transferred sessions'}
                    {memberSessionTransfers.length > 0 && <span className="ms-1 rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-700">{memberSessionTransfers.length}</span>}
                  </button>
                  <button
                    onClick={() => setViewTab('purchases')}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'purchases' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <ShoppingBag className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'المشتريات' : 'Purchases'}
                    {memberProductPurchases.length > 0 && (
                      <span className="ms-1 text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded">
                        {memberProductPurchases.length}
                      </span>
                    )}
                  </button>
                  {memberTournaments.length > 0 && (
                    <button
                      onClick={() => setViewTab('tournaments')}
                      className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                        viewTab === 'tournaments'
                          ? 'border-primary text-primary'
                          : 'border-transparent text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Trophy className="w-4 h-4 inline me-1" />
                      {language === 'ar' ? 'البطولات' : 'Tournaments'}
                      <span className="ms-1 text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                        {memberTournaments.length}
                      </span>
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      setViewTab('reminders');
                      if (selectedMember) {
                        const memberId = selectedMember.id;
                        setMemberRemindersLoading(true);
                        try {
                          const r = await whatsappAPI.getReminderHistory({
                            member_id: memberId,
                            limit: 200,
                          });
                          if (activeViewMemberIdRef.current !== memberId) return;
                          setMemberReminders(r.data?.rows || []);
                        } catch (e) {
                          console.error('Failed to load reminder history:', e);
                          if (activeViewMemberIdRef.current === memberId) setMemberReminders([]);
                        } finally {
                          if (activeViewMemberIdRef.current === memberId) setMemberRemindersLoading(false);
                        }
                      }
                    }}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'reminders'
                        ? 'border-primary text-primary'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Bell className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'سجل التذكيرات' : 'Reminders'}
                  </button>
                  <button
                    onClick={() => {
                      setViewTab('freeze');
                      if (selectedMember) {
                        const memberId = selectedMember.id;
                        freezesAPI.getMemberFreezes(memberId).then(r => {
                          if (activeViewMemberIdRef.current === memberId) setMemberFreezes(r.data);
                        });
                        freezesAPI.getMemberStats(memberId).then(r => {
                          if (activeViewMemberIdRef.current === memberId) setMemberFreezeStats(r.data);
                        });
                      }
                    }}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      viewTab === 'freeze' 
                        ? 'border-primary text-primary' 
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Snowflake className="w-4 h-4 inline me-1" />
                    {language === 'ar' ? 'التجميد' : 'Freeze'}
                  </button>
                  <button onClick={() => setViewTab('timeline')} className={`shrink-0 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewTab === 'timeline' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <Clock className="w-4 h-4 inline me-1" />{language === 'ar' ? 'الخط الزمني' : 'Timeline'}
                  </button>
                  <button onClick={() => { setIsViewDialogOpen(false); navigate(`/admin/performance/${encodeURIComponent(selectedMember.id)}`); }} className="shrink-0 px-4 py-2 text-sm font-medium border-b-2 border-transparent text-muted-foreground transition-colors hover:text-foreground">
                    <PlayCircle className="w-4 h-4 inline me-1" />{language === 'ar' ? 'تحليل الأداء ↗' : 'Performance review ↗'}
                  </button>
                  {canViewProfileMessages && <button onClick={() => setViewTab('messages')} className={`shrink-0 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewTab === 'messages' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <Bell className="w-4 h-4 inline me-1" />{language === 'ar' ? 'رسائل وطلبات' : 'Messages & requests'}
                  </button>}
                </div>

                {viewTab === 'overview' && <ProfileOverview key={`overview-${selectedMember.id}-${selectedBranchId}-${user?.id || ''}`} member={selectedMember} attendance={memberAttendance} canViewFinancial={canViewOverviewFinancials} canViewAttendance={canViewOverviewAttendance} language={language} onTab={setViewTab} scopeKey={`${selectedBranchId}-${user?.id || ''}`} />}
                {viewTab === 'session-transfers' && <MemberSessionTransfers memberId={selectedMember.id} transfers={memberSessionTransfers} loading={memberTransfersLoading} error={memberTransfersError} language={language} />}
                {viewTab === 'timeline' && <ProfileFeed key={`history-${selectedMember.id}-${selectedBranchId}-${user?.id || ''}`} memberId={selectedMember.id} kind="history" language={language} scopeKey={`${selectedBranchId}-${user?.id || ''}`} onTab={setViewTab} />}
                {viewTab === 'messages' && canViewProfileMessages && <div className="space-y-4">
                  <ProfileFeed key={`messages-${selectedMember.id}-${selectedBranchId}-${user?.id || ''}`} memberId={selectedMember.id} kind="messages" language={language} scopeKey={`${selectedBranchId}-${user?.id || ''}`} />
                  <div className="border-t pt-3 text-sm text-muted-foreground">
                    {language === 'ar' ? 'لعرض المحادثة الكاملة وإدارة الطلبات، افتح صفحة التواصل.' : 'Open the communications page to view a full conversation and manage requests.'}
                    <Button type="button" variant="link" className="px-2" onClick={() => navigate('/admin/whatsapp')}>{language === 'ar' ? 'فتح التواصل' : 'Open communications'}</Button>
                  </div>
                </div>}

                {/* Tab Content: Info */}
                {viewTab === 'info' && (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 bg-muted/50 rounded-lg">
                      <div>
                        <p className="text-sm text-muted-foreground">{language === 'ar' ? 'رقم العضوية' : 'Member ID'}</p>
                        <p className="font-bold text-orange-600">{selectedMember.member_code || '-'}</p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">{t('guardian_name')}</p>
                        <p className="font-medium">
                          {(language === 'ar'
                            ? selectedMember.guardian_name_ar || selectedMember.guardian_name
                            : selectedMember.guardian_name || selectedMember.guardian_name_ar) || '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">{t('phone')}</p>
                        <div className="flex items-center gap-2">
                          <p className="font-medium" dir="ltr">{selectedMember.phone}</p>
                          {selectedMember.phone && canViewPhones && (
                            <a
                              href={whatsappChatUrl(selectedMember.phone)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-green-600 hover:text-green-700 p-1 rounded hover:bg-green-50 transition-colors"
                              title={language === 'ar' ? 'واتساب' : 'WhatsApp'}
                            >
                              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                            </a>
                          )}
                          {selectedMember.phone && canViewPhones && (
                            <a
                              href={whatsappChatUrl(selectedMember.phone, buildWelcomeText(selectedMember))}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-700 hover:text-emerald-800 p-1 rounded hover:bg-emerald-50 transition-colors text-base leading-none"
                              title={language === 'ar' ? 'إرسال رسالة ترحيب' : 'Send welcome message'}
                            >
                              👋
                            </a>
                          )}
                        </div>
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">{t('age')}</p>
                        <p className="font-medium">{selectedMember.age}</p>
                      </div>
                      {selectedMember.email && (
                        <div className="col-span-2">
                          <p className="text-sm text-muted-foreground">{t('email')}</p>
                          <p className="font-medium" dir="ltr">{selectedMember.email}</p>
                        </div>
                      )}
                    </div>
                    {/* Notes section - always visible with edit capability */}
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-sm font-medium text-amber-800 flex items-center gap-1">
                          📝 {language === 'ar' ? 'ملاحظات العضو' : 'Member Notes'}
                        </p>
                        {!editingNotes && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-amber-700 hover:bg-amber-100"
                            onClick={() => { setNotesValue(''); setEditingNotes(true); }}
                          >
                            <Edit className="w-3.5 h-3.5 me-1" />
                            {language === 'ar' ? 'إضافة ملاحظة' : 'Add note'}
                          </Button>
                        )}
                      </div>
                      {editingNotes ? (
                        <div className="space-y-2">
                          <Textarea
                            value={notesValue}
                            onChange={e => setNotesValue(e.target.value)}
                            placeholder={language === 'ar' ? 'اكتب ملاحظة جديدة...' : 'Write a new note...'}
                            className="min-h-[80px] text-sm bg-white"
                            autoFocus
                          />
                          <div className="flex gap-2 justify-end">
                            <Button size="sm" variant="outline" onClick={() => setEditingNotes(false)}>
                              {language === 'ar' ? 'إلغاء' : 'Cancel'}
                            </Button>
                            <Button size="sm" onClick={handleSaveNotes} disabled={notesSaving || !notesValue.trim()} className="bg-amber-600 hover:bg-amber-700 text-white">
                              {notesSaving ? (language === 'ar' ? 'جاري الحفظ...' : 'Saving...') : (language === 'ar' ? 'إضافة للسجل' : 'Add to history')}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                      {(() => {
                        const history = selectedMember.notes_history?.length
                          ? selectedMember.notes_history
                          : selectedMember.notes ? [{ id: 'legacy', text: selectedMember.notes, created_at: null, archived: false }] : [];
                        const active = history.filter(note => !note.archived).slice().reverse();
                        const archived = history.filter(note => note.archived).slice().reverse();
                        const noteDate = value => value ? new Date(value).toLocaleString(language === 'ar' ? 'ar-SA' : 'en-US') : (language === 'ar' ? 'ملاحظة سابقة — تاريخها غير متاح' : 'Earlier note — date unavailable');
                        return <div className="space-y-2 mt-3">
                          {active.length ? active.map(note => <div key={note.id} className="rounded-md border border-amber-200 bg-white p-3">
                            <p className="text-sm text-amber-900 whitespace-pre-wrap break-words">{note.text}</p>
                            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span>{noteDate(note.created_at)}{note.created_by ? ` · ${note.created_by}` : ''}</span>
                              <Button size="sm" variant="ghost" disabled={notesSaving} onClick={() => handleArchiveNote(note.id)}>{language === 'ar' ? 'أرشفة' : 'Archive'}</Button>
                            </div>
                          </div>) : <p className="text-sm text-amber-700">{language === 'ar' ? 'لا توجد ملاحظات نشطة' : 'No active notes'}</p>}
                          {archived.length > 0 && <details className="text-sm text-amber-900"><summary className="cursor-pointer">{language === 'ar' ? `سجل الملاحظات المؤرشفة (${archived.length})` : `Archived notes (${archived.length})`}</summary>
                            <div className="mt-2 space-y-2">{archived.map(note => <div key={note.id} className="rounded-md border bg-white/70 p-3"><p className="whitespace-pre-wrap break-words">{note.text}</p><p className="mt-1 text-xs text-muted-foreground">{noteDate(note.created_at)}{note.created_by ? ` · ${note.created_by}` : ''}{note.archived_at ? ` · ${language === 'ar' ? 'أُرشفت' : 'Archived'}: ${noteDate(note.archived_at)}` : ''}</p></div>)}</div>
                          </details>}
                        </div>;
                      })()}
                    </div>
                  </>
                )}

                {/* Tab Content: Activities */}
                {viewTab === 'activities' && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-semibold flex items-center gap-2">
                        <Activity className="w-5 h-5 text-primary" />
                        {t('member_activities')}
                      </h3>
                      {canAddActivity && (
                        <Button 
                          size="sm" 
                          onClick={() => { setIsActivityDialogOpen(true); if (!levelsLoaded) loadLevels(); }}
                          data-testid="add-activity-btn"
                        >
                          <Plus className="w-4 h-4 me-1" />
                          {t('add_activity')}
                        </Button>
                      )}
                    </div>
                    
                    {selectedMember.activities?.length > 0 ? (
                      <div className="space-y-3">
                        {/* Group activities by activity_id and show only the latest */}
                        {(() => {
                          const latestActivities = {};
                          selectedMember.activities.forEach(act => {
                            const existing = latestActivities[act.activity_id];
                            if (!existing || new Date(act.end_date) > new Date(existing.end_date)) {
                              latestActivities[act.activity_id] = act;
                            }
                          });
                          return Object.values(latestActivities);
                        })().map((activity, idx) => {
                          const daysRemaining = getDaysRemaining(activity.end_date);
                          // Renewal is allowed at ANY time (early renewal chains the new
                          // period after the current end date via openRenewalDialog).
                          const showRenewalBtn = true;
                          const isExpired = daysRemaining !== null && daysRemaining <= 0;
                          const isNearExpiry = daysRemaining !== null && daysRemaining > 0 && daysRemaining <= 7;
                          
                          const isEditing = editingActivityId === activity.activity_id;
                          return (
                            <Card key={idx} className={`p-4 ${isNearExpiry ? 'border-amber-400 bg-amber-50/50' : ''} ${isExpired ? 'border-red-400 bg-red-50/50' : ''} ${isEditing ? 'border-blue-400 bg-blue-50/30' : ''}`}>
                              <div className="flex items-start justify-between">
                                <div className="flex-1">
                                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                                    <Badge className={getActivityColor(activity.activity_name)}>
                                      {activity.activity_name}
                                    </Badge>
                                    {getStatusBadge(getActivityStatusFromDate(activity))}
                                    
                                    {/* Days remaining badge */}
                                    {daysRemaining !== null && (
                                      <Badge 
                                        variant="outline" 
                                        className={`${
                                          daysRemaining <= 0 
                                            ? 'bg-red-100 text-red-700 border-red-300' 
                                            : daysRemaining <= 3 
                                              ? 'bg-red-100 text-red-600 border-red-300'
                                              : daysRemaining <= 7 
                                                ? 'bg-amber-100 text-amber-700 border-amber-300' 
                                                : 'bg-green-100 text-green-700 border-green-300'
                                        }`}
                                      >
                                        <Clock className="w-3 h-3 me-1" />
                                        {daysRemaining <= 0 
                                          ? (language === 'ar' ? 'منتهي' : 'Expired')
                                          : (language === 'ar' 
                                              ? `${daysRemaining} يوم متبقي` 
                                              : `${daysRemaining} days left`)}
                                      </Badge>
                                    )}
                                  </div>
                                  
                                  {!isEditing && (
                                    <div className="grid grid-cols-2 gap-4 text-sm">
                                      <div>
                                        <span className="text-muted-foreground">{t('start_date')}: </span>
                                        <span>{activity.start_date}</span>
                                      </div>
                                      <div>
                                        <span className="text-muted-foreground">{t('end_date')}: </span>
                                        <span>{activity.end_date}</span>
                                      </div>
                                      <div>
                                        <span className="text-muted-foreground">{t('monthly_fee')}: </span>
                                        <span>{activity.fee} {t('sar')}</span>
                                      </div>
                                      {activity.schedule && (
                                        <div>
                                          <span className="text-muted-foreground">{language === 'ar' ? 'الموعد' : 'Schedule'}: </span>
                                          <span>{activity.schedule}</span>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                                
                                <div className="flex flex-col gap-1 ms-3">
                                  {/* Edit button */}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="border-blue-400 text-blue-600 hover:bg-blue-50 h-8 px-2"
                                    data-testid={`edit-member-activity-${activity.activity_id}`}
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingActivityId(null);
                                        setEditActivityForm({});
                                        setEditMemberLevelSelectorState(null);
                                        setScheduleChangeReview(null);
                                      } else {
                                        if (!levelsLoaded) loadLevels();
                                        setEditingActivityId(activity.activity_id);
                                        setEditActivityForm({
                                          ...activity,
                                          activity_id: activity.activity_id,
                                          activity_name: activity.activity_name,
                                          start_date: activity.start_date || '',
                                          end_date: activity.end_date || '',
                                          fee: activity.fee || 0,
                                          status: activity.status || 'active',
                                          coach_id: activity.coach_id || '',
                                          level_id: activity.level_id || '',
                                          schedule: activity.schedule || '',
                                          training_days: activity.training_days || [],
                                          training_time: activity.training_time || '',
                                          day_times: activity.day_times || {},
                                          source: activity.source || '',
                                          source_id: activity.source_id || ''
                                        });
                                        setScheduleChangeMode('future_only');
                                        setScheduleChangeReason('');
                                        setEditNotifyWhatsapp(true);
                                      }
                                    }}
                                  >
                                    {isEditing ? <X className="w-3.5 h-3.5" /> : <Edit className="w-3.5 h-3.5" />}
                                  </Button>
                                  {/* Renewal button */}
                                  {canRenewActivity && showRenewalBtn && !isEditing && (
                                    <Button
                                      size="sm"
                                      variant={isExpired ? "default" : "outline"}
                                      className={`${isExpired ? 'bg-red-500 hover:bg-red-600 text-white' : 'border-amber-500 text-amber-600 hover:bg-amber-50'} h-8 px-2`}
                                      onClick={() => openRenewalDialog(activity)}
                                      data-testid={`renew-activity-${activity.activity_id}`}
                                    >
                                      <RefreshCcw className="w-3.5 h-3.5" />
                                    </Button>
                                  )}
                                  {/* Delete button (admin only) */}
                                  {(isAdmin || (user?.permissions || []).includes('members-edit')) && !isEditing && (
                                    <Button size="sm" variant="outline" className="h-auto min-h-8 px-2 border-blue-300 text-blue-700"
                                      onClick={() => setSessionTransferActivity(activity)} data-testid={`transfer-sessions-${activity.activity_id}`}>
                                      <ArrowRightLeft className="w-3.5 h-3.5 me-1" />
                                      {language === 'ar' ? 'نقل حصص لمشترك آخر' : 'Transfer sessions'}
                                    </Button>
                                  )}
                                  {isAdmin && !isEditing && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="border-red-400 text-red-600 hover:bg-red-50 h-8 px-2"
                                      onClick={() => handleDeleteActivity(activity)}
                                      title={language === 'ar' ? 'حذف النشاط نهائياً' : 'Delete activity'}
                                      data-testid={`delete-activity-${activity.activity_id}`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                  )}
                                </div>
                              </div>

                              {/* Inline Edit Form */}
                              {isEditing && (
                                <div className="mt-3 pt-3 border-t border-blue-200 space-y-3">
                                  {/* Activity selector */}
                                  <div className="space-y-1">
                                    <Label className="text-xs">{language === 'ar' ? 'النشاط' : 'Activity'}</Label>
                                    <select
                                      value={editActivityForm.activity_id || ''}
                                      aria-label={language === 'ar' ? 'النشاط' : 'Activity'}
                                      onChange={e => {
                                        const act = activities.find(a => a.id === e.target.value);
                                        setEditActivityForm({
                                          ...editActivityForm,
                                          activity_id: e.target.value,
                                          activity_name: act ? (language === 'ar' ? act.name_ar : act.name) : editActivityForm.activity_name,
                                          level_id: ''
                                        });
                                      }}
                                      className="w-full h-9 text-sm border rounded-md px-2 bg-white"
                                    >
                                      <option value="">{language === 'ar' ? '-- اختر النشاط --' : '-- Select Activity --'}</option>
                                      {(() => {
                                        const scoped = scopeActivitiesToBranch(activities, selectedMember?.branch_id || activityPickerBranch);
                                        const currentId = editActivityForm.activity_id;
                                        if (currentId && !scoped.some(a => a.id === currentId)) {
                                          const current = (activities || []).find(a => a.id === currentId);
                                          scoped.unshift({
                                            id: currentId,
                                            name_ar: `${current?.name_ar || editActivityForm.activity_name || currentId} (${language === 'ar' ? 'نشاط حالي' : 'current'})`,
                                            name: `${current?.name || editActivityForm.activity_name || currentId} (current)`
                                          });
                                        }
                                        return scoped.map(act => (
                                          <option key={act.id} value={act.id}>
                                            {language === 'ar' ? act.name_ar : act.name}
                                          </option>
                                        ));
                                      })()}
                                    </select>
                                  </div>
                                  {/* Level selector - cascading */}
                                  <div className="space-y-1">
                                    <Label className="text-xs">{language === 'ar' ? 'المستوى' : 'Level'}</Label>
                                    {!editMemberLevelSelectorState ? (
                                      <div>
                                        {editActivityForm.level_id ? (
                                          <div className="flex items-center justify-between p-2 border rounded-lg bg-gray-50">
                                            <span className="text-sm">
                                              {(() => {
                                                const level = levels.find(l => l.id === editActivityForm.level_id);
                                                if (!level) return editActivityForm.level_id;
                                                const label = level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`);
                                                return level.activity_name ? `${label} - ${level.activity_name}` : label;
                                              })()}
                                            </span>
                                            <div className="flex gap-1">
                                              <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setEditMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })}>
                                                {language === 'ar' ? 'تغيير' : 'Change'}
                                              </Button>
                                              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-red-500" onClick={() => setEditActivityForm({...editActivityForm, level_id: ''})}>✕</Button>
                                            </div>
                                          </div>
                                        ) : (
                                          <Button type="button" variant="outline" className="w-full h-8 text-sm justify-start gap-2" onClick={() => setEditMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })}>
                                            <span>🎯</span>
                                            {language === 'ar' ? 'اختر المستوى' : 'Select Level'}
                                          </Button>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
                                        <div className="flex items-center justify-between p-2 bg-gray-100 border-b">
                                          <div className="flex items-center gap-2">
                                            {editMemberLevelSelectorState.step !== 'activity' && (
                                              <Button type="button" variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => {
                                                if (editMemberLevelSelectorState.step === 'level') {
                                                  setEditMemberLevelSelectorState({ ...editMemberLevelSelectorState, step: 'time', selectedTime: '' });
                                                } else if (editMemberLevelSelectorState.step === 'time') {
                                                  setEditMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' });
                                                }
                                              }}>{language === 'ar' ? '→' : '←'}</Button>
                                            )}
                                            <span className="text-xs font-medium text-gray-600">
                                              {editMemberLevelSelectorState.step === 'activity' && (language === 'ar' ? 'اختر النشاط' : 'Select Activity')}
                                              {editMemberLevelSelectorState.step === 'time' && (language === 'ar' ? 'اختر الساعة' : 'Select Time')}
                                              {editMemberLevelSelectorState.step === 'level' && (language === 'ar' ? 'اختر المستوى' : 'Select Level')}
                                            </span>
                                          </div>
                                          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setEditMemberLevelSelectorState(null)}>✕</Button>
                                        </div>
                                        {editMemberLevelSelectorState.step === 'activity' && (
                                          <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                                            {MAIN_ACTIVITIES_FOR_LEVELS.map(activity => {
                                              const activityLevels = editPickerGrouped[activity.id] || {};
                                              const timeCount = Object.keys(activityLevels).length;
                                              if (timeCount === 0) return null;
                                              return (
                                                <button key={activity.id} type="button" className={`w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors ${activity.color} bg-opacity-10`}
                                                  onClick={() => setEditMemberLevelSelectorState({ ...editMemberLevelSelectorState, step: 'time', selectedActivity: activity.id })}>
                                                  <div className="flex items-center gap-2"><span className="text-xl">{activity.icon}</span><span className="font-medium">{language === 'ar' ? activity.name_ar : activity.name_en}</span></div>
                                                  <div className="flex items-center gap-1 text-gray-500"><span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span><span>{language === 'ar' ? '←' : '→'}</span></div>
                                                </button>
                                              );
                                            })}
                                            {Object.keys(editPickerGrouped).filter(k => k !== 'other' && !MAIN_ACTIVITIES_FOR_LEVELS.some(a => a.id === k)).sort((a, b) => a.localeCompare(b, 'ar')).map(customKey => {
                                              const timeCount = Object.keys(editPickerGrouped[customKey] || {}).length;
                                              if (timeCount === 0) return null;
                                              return (
                                                <button key={customKey} type="button" className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors bg-purple-500 bg-opacity-10"
                                                  onClick={() => setEditMemberLevelSelectorState({ ...editMemberLevelSelectorState, step: 'time', selectedActivity: customKey })}>
                                                  <div className="flex items-center gap-2"><span className="text-xl">🎽</span><span className="font-medium">{customKey}</span></div>
                                                  <div className="flex items-center gap-1 text-gray-500"><span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span><span>{language === 'ar' ? '←' : '→'}</span></div>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                        {editMemberLevelSelectorState.step === 'time' && (
                                          <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                                            {Object.entries(editPickerGrouped[editMemberLevelSelectorState.selectedActivity] || {}).filter(([ts]) => sameScheduledTime(ts, editActivityForm.training_time)).sort(([a], [b]) => (parseInt(hourFromTime(a)) || 0) - (parseInt(hourFromTime(b)) || 0)).map(([timeSlot, timeLevels]) => {
                                              const totalMembers = timeLevels.reduce((sum, l) => sum + countLevelMembersForForm(l, editActivityForm.training_days || [], editActivityForm.start_date || ''), 0);
                                              const totalCapacity = timeLevels.reduce((sum, l) => sum + (l.capacity || 10), 0);
                                              return (
                                                <button key={timeSlot} type="button" className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-blue-50 transition-colors border"
                                                  onClick={() => setEditMemberLevelSelectorState({ ...editMemberLevelSelectorState, step: 'level', selectedTime: timeSlot })}>
                                                  <div className="flex items-center gap-2"><span className="text-lg">🕐</span><span className="font-medium text-sm">{timeSlot}</span></div>
                                                  <div className="flex items-center gap-2">
                                                    <span className="text-xs text-gray-500">{timeLevels.length} {language === 'ar' ? 'مستويات' : 'levels'} • {totalMembers}/{totalCapacity}</span>
                                                    <span className="text-gray-400">{language === 'ar' ? '←' : '→'}</span>
                                                  </div>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                        {editMemberLevelSelectorState.step === 'level' && (
                                          <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                                            {(editPickerGrouped[editMemberLevelSelectorState.selectedActivity]?.[editMemberLevelSelectorState.selectedTime] || [])
                                              .sort((a, b) => a.level_number - b.level_number)
                                              .map(level => {
                                                const memberCount = countLevelMembersForForm(level, editActivityForm.training_days || [], editActivityForm.start_date || '');
                                                const maxCapacity = level.capacity || 10;
                                                const isFull = memberCount >= maxCapacity;
                                                const fillPercent = Math.round((memberCount / maxCapacity) * 100);
                                                const levelCoach = level.coach_id ? (coaches || []).find(c => c.id === level.coach_id) : null;
                                                const coachName = levelCoach ? (levelCoach.name_ar || levelCoach.name) : null;
                                                return (
                                                  <button key={level.id} type="button"
                                                    className={`w-full p-2 rounded-lg transition-colors border ${isFull ? 'bg-red-50 border-red-200 hover:bg-red-100' : 'hover:bg-green-50 border-gray-200'}`}
                                                    onClick={() => { setEditActivityForm({...editActivityForm, level_id: level.id}); setEditMemberLevelSelectorState(null); }}>
                                                    <div className="flex items-center justify-between mb-1">
                                                      <span className={`font-bold ${isFull ? 'text-red-600' : 'text-gray-800'}`}>
                                                        {level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`)}
                                                      </span>
                                                      <span className={`text-sm ${isFull ? 'text-red-600' : 'text-gray-600'}`}>{memberCount}/{maxCapacity} {isFull && '⚠️'}</span>
                                                    </div>
                                                    {(level.time_slot || level.schedule || editMemberLevelSelectorState.selectedTime) && (
                                                      <div className="text-xs font-bold text-amber-700 mb-1 text-right flex items-center justify-end gap-1">
                                                        <span>🕐</span><span>{level.time_slot || level.schedule || editMemberLevelSelectorState.selectedTime}</span>
                                                      </div>
                                                    )}
                                                    {coachName && (
                                                      <div className="text-xs text-blue-600 mb-1 text-right">
                                                        👤 {language === 'ar' ? 'المدرب: ' : 'Coach: '}{coachName}
                                                      </div>
                                                    )}
                                                    <div className="w-full bg-gray-200 rounded-full h-1.5">
                                                      <div className={`h-1.5 rounded-full ${isFull ? 'bg-red-500' : 'bg-green-500'}`} style={{ width: `${Math.min(fillPercent, 100)}%` }} />
                                                    </div>
                                                  </button>
                                                );
                                              })}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-1">
                                      <Label className="text-xs">{t('start_date')}</Label>
                                      <Input type="date" aria-label={language === 'ar' ? 'تاريخ البداية' : 'Start date'} value={editActivityForm.start_date || ''} onChange={e => setEditActivityForm({...editActivityForm, start_date: e.target.value})} className="h-9 text-sm" />
                                    </div>
                                    <div className="space-y-1">
                                      <Label className="text-xs">{t('end_date')}</Label>
                                      <Input type="date" aria-label={language === 'ar' ? 'تاريخ الانتهاء' : 'End date'} value={editActivityForm.end_date || ''} onChange={e => setEditActivityForm({...editActivityForm, end_date: e.target.value})} className="h-9 text-sm" />
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-1">
                                      <Label className="text-xs">{t('monthly_fee')} ({t('sar')})</Label>
                                      <Input type="number" value={editActivityForm.fee || ''} onChange={e => setEditActivityForm({...editActivityForm, fee: e.target.value})} className="h-9 text-sm" />
                                    </div>
                                    <div className="space-y-1">
                                      <Label className="text-xs">{language === 'ar' ? 'الحالة' : 'Status'}</Label>
                                      <select
                                        value={editActivityForm.status || 'active'}
                                        onChange={e => setEditActivityForm({...editActivityForm, status: e.target.value})}
                                        className="w-full h-9 text-sm border rounded-md px-2 bg-white"
                                      >
                                        <option value="active">{language === 'ar' ? 'نشط' : 'Active'}</option>
                                        <option value="inactive">{language === 'ar' ? 'غير نشط' : 'Inactive'}</option>
                                        <option value="expired">{language === 'ar' ? 'منتهي' : 'Expired'}</option>
                                      </select>
                                    </div>
                                  </div>
                                  <ScheduleDaysTimeEditor
                                    value={editActivityForm}
                                    onChange={(patch) => setEditActivityForm({ ...editActivityForm, ...patch })}
                                    language={language}
                                  />
                                  {!activityWeekdaysChanged(activity, editActivityForm) && (
                                    <label className="flex items-center gap-2 text-sm">
                                      <input
                                        type="checkbox"
                                        checked={scheduleChangeMode === 'retrospective_correction'}
                                        onChange={e => setScheduleChangeMode(e.target.checked ? 'retrospective_correction' : 'future_only')}
                                        data-testid="correct-existing-schedule"
                                      />
                                      {language === 'ar'
                                        ? 'تصحيح خصم حصص خارج الموعد بعد تغيير أيام التدريب سابقاً'
                                        : 'Correct old off-schedule deductions after a previous weekday change'}
                                    </label>
                                  )}
                                  {(activityWeekdaysChanged(activity, editActivityForm) || scheduleChangeMode === 'retrospective_correction') && (
                                    <fieldset className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm" data-testid="schedule-change-options">
                                      <legend className="font-semibold">{language === 'ar' ? 'طريقة تغيير أيام التدريب' : 'How to change training days'}</legend>
                                      <label className="flex gap-2 items-start">
                                        <input type="radio" name="schedule-change-mode" value="future_only" checked={scheduleChangeMode === 'future_only'} onChange={() => setScheduleChangeMode('future_only')} />
                                        <span>{language === 'ar' ? 'تغيير من اليوم — لا أعيد تصنيف الحضور السابق' : 'Change from today — keep past attendance classification'}</span>
                                      </label>
                                      <label className="flex gap-2 items-start">
                                        <input type="radio" name="schedule-change-mode" value="retrospective_correction" checked={scheduleChangeMode === 'retrospective_correction'} onChange={() => setScheduleChangeMode('retrospective_correction')} />
                                        <span>{language === 'ar' ? 'تصحيح موعد سابق كان مسجلاً بالخطأ — راجع خصوماته' : 'Correct a previously incorrect schedule — review past deductions'}</span>
                                      </label>
                                      {scheduleChangeMode === 'retrospective_correction' && (
                                        <Input
                                          value={scheduleChangeReason}
                                          onChange={e => setScheduleChangeReason(e.target.value)}
                                          placeholder={language === 'ar' ? 'سبب تصحيح الموعد السابق (مطلوب)' : 'Reason for correcting the previous schedule (required)'}
                                          aria-label={language === 'ar' ? 'سبب تصحيح الموعد' : 'Correction reason'}
                                        />
                                      )}
                                      <p className="text-xs text-amber-800">{language === 'ar'
                                        ? 'يُراجع الخصم القديم حتى إذا لم تتغير الأيام الحالية. ستظهر معاينة لتاريخ الانتهاء والحصص قبل الحفظ؛ الغياب لا يمنح تمديداً تلقائياً.'
                                        : 'Old deductions can be reviewed even if weekdays are unchanged. Preview expiry and sessions before saving; missed sessions are not automatically extended.'}</p>
                                    </fieldset>
                                  )}
                                  <label className="flex items-center gap-2 text-xs">
                                    <input type="checkbox" checked={editNotifyWhatsapp} onChange={e => setEditNotifyWhatsapp(e.target.checked)} />
                                    {language === 'ar' ? 'إرسال إشعار واتساب بتغيير الموعد' : 'Send WhatsApp schedule notification'}
                                  </label>
                                  <div className="flex gap-2 justify-end pt-1">
                                    <Button size="sm" variant="outline" onClick={() => { setEditingActivityId(null); setEditActivityForm({}); setScheduleChangeReview(null); }}>
                                      {language === 'ar' ? 'إلغاء' : 'Cancel'}
                                    </Button>
                                    <Button size="sm" onClick={handleSaveEditActivity} disabled={editActivitySaving} className="bg-blue-600 hover:bg-blue-700 text-white">
                                      {editActivitySaving ? (language === 'ar' ? 'جاري المراجعة...' : 'Reviewing...') : (language === 'ar' ? 'مراجعة التعديل' : 'Review change')}
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </Card>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        {t('no_data')}
                      </div>
                    )}

                    {/* Immutable subscription edit history (append-only audit log) — admins only */}
                    {isAdmin && (
                    <div className="mt-6 border-t pt-4" data-testid="member-subscription-audit">
                      <h4 className="font-semibold flex items-center gap-2 mb-3 text-sm">
                        <History className="w-4 h-4 text-primary" />
                        {language === 'ar' ? 'سجل التعديلات (غير قابل للمسح)' : 'Edit History (permanent)'}
                      </h4>
                      {memberAuditLog.length > 0 ? (
                        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                          {memberAuditLog.map((log) => {
                            const ACTION_LABELS = {
                              'subscription.session_transfer': language === 'ar' ? 'نقل حصص' : 'Sessions transferred',
                              'subscription.add': language === 'ar' ? 'إضافة نشاط' : 'Activity added',
                              'subscription.update': language === 'ar' ? 'تعديل نشاط' : 'Activity edited',
                              'subscription.delete': language === 'ar' ? 'حذف نشاط' : 'Activity deleted',
                              'member.update': language === 'ar' ? 'تعديل بيانات العضو' : 'Member data edited',
                              'member.transfer': language === 'ar' ? 'نقل فرع' : 'Branch transfer',
                              'day_extension.manual': language === 'ar' ? 'تمديد أيام' : 'Days extension',
                            };
                            const FIELD_LABELS = {
                              remaining_sessions: language === 'ar' ? 'رصيد الحصص' : 'Session balance',
                              transfer_reason: language === 'ar' ? 'سبب النقل' : 'Transfer reason',
                              transfer_member: language === 'ar' ? 'المشترك الآخر' : 'Other member',
                              start_date: language === 'ar' ? 'تاريخ البداية' : 'Start date',
                              end_date: language === 'ar' ? 'تاريخ النهاية' : 'End date',
                              fee: language === 'ar' ? 'الرسوم' : 'Fee',
                              status: language === 'ar' ? 'الحالة' : 'Status',
                              schedule: language === 'ar' ? 'الموعد' : 'Schedule',
                              training_days: language === 'ar' ? 'أيام التدريب' : 'Training days',
                              training_time: language === 'ar' ? 'وقت التدريب' : 'Training time',
                              activity_name: language === 'ar' ? 'النشاط' : 'Activity',
                              day_times: language === 'ar' ? 'مواعيد الأيام' : 'Day times',
                              level_id: language === 'ar' ? 'المستوى' : 'Level',
                              coach_id: language === 'ar' ? 'المدرب' : 'Coach',
                            };
                            const fmtVal = (v) => {
                              if (v === null || v === undefined || v === '') return '—';
                              if (Array.isArray(v)) return v.join('، ');
                              if (typeof v === 'object') return JSON.stringify(v);
                              return String(v);
                            };
                            const diffEntries = Object.entries(log.diff || {}).filter(([k]) => FIELD_LABELS[k]);
                            const when = (log.created_at || '').replace('T', ' ').substring(0, 16);
                            const isDelete = log.action === 'subscription.delete';
                            const isAdd = log.action === 'subscription.add';
                            return (
                              <div key={log.id} className={`rounded-lg border p-2.5 text-xs ${isDelete ? 'border-red-200 bg-red-50/50' : isAdd ? 'border-green-200 bg-green-50/50' : 'border-slate-200 bg-slate-50/50'}`}>
                                <div className="flex items-center justify-between flex-wrap gap-1">
                                  <span className="font-semibold">
                                    {ACTION_LABELS[log.action] || log.action}
                                    {log.entity_name ? ` — ${log.entity_name}` : ''}
                                  </span>
                                  <span className="text-muted-foreground" dir="ltr">{when}</span>
                                </div>
                                <div className="text-muted-foreground mt-0.5">
                                  {(language === 'ar' ? 'بواسطة: ' : 'By: ') + (log.actor_username || '—')}
                                </div>
                                {diffEntries.length > 0 && (
                                  <div className="mt-1.5 space-y-0.5">
                                    {diffEntries.map(([field, ch]) => (
                                      <div key={field} className="flex flex-wrap items-center gap-1">
                                        <span className="font-medium">{FIELD_LABELS[field]}:</span>
                                        <span className="line-through text-red-600/80">{fmtVal(ch.before)}</span>
                                        <span>←</span>
                                        <span className="text-green-700 font-medium">{fmtVal(ch.after)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-center py-4 text-muted-foreground text-xs">
                          {language === 'ar' ? 'لا توجد تعديلات مسجلة بعد — سيتم تسجيل أي تعديل قادم تلقائياً' : 'No recorded edits yet — future edits are logged automatically'}
                        </div>
                      )}
                    </div>
                    )}
                  </div>
                )}

                {/* Tab Content: Invoices */}
                {viewTab === 'invoices' && (
                  <div>
                    <h3 className="font-semibold flex items-center gap-2 mb-4">
                      <Receipt className="w-5 h-5 text-primary" />
                      {t('invoices')}
                    </h3>
                    {memberInvoices.some(i => ['pending', 'partial'].includes(i.status)) && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
                      <span>{language === 'ar' ? 'إجمالي المبالغ المتبقية على العضو' : 'Outstanding balance'}</span>
                      <strong className="block text-xl text-amber-800">{memberInvoices.filter(i => ['pending', 'partial'].includes(i.status)).reduce((sum, i) => sum + Math.max(0, (i.total || 0) - (i.paid_amount || 0)), 0).toFixed(2)} {t('sar')}</strong>
                    </div>}
                    
                    {memberInvoices.length > 0 ? (
                      <div className="space-y-2">
                        {memberInvoices.map((invoice) => (
                          <Card
                            key={invoice.id}
                            className="p-3 cursor-pointer hover:bg-muted/50 transition-colors"
                            onClick={() => navigate(`/admin/invoices?view=${invoice.id}`)}
                            title={language === 'ar' ? 'فتح الفاتورة' : 'Open invoice'}
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="font-mono text-sm">#{invoice.id.slice(0, 8)}</p>
                                <p className="text-sm text-muted-foreground">
                                  {new Date(invoice.created_at).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-US')}
                                </p>
                              </div>
                              <div className="text-end">
                                <p className="font-bold text-primary">{invoice.total} {t('sar')}</p>
                                {['pending', 'partial'].includes(invoice.status) && <p className="text-xs text-amber-700">{language === 'ar' ? 'المتبقي' : 'Remaining'}: {Math.max(0, (invoice.total || 0) - (invoice.paid_amount || 0)).toFixed(2)} {t('sar')}</p>}
                                {invoice.payment_due_date && <p className="text-xs text-muted-foreground">{language === 'ar' ? 'الاستحقاق' : 'Due'}: {invoice.payment_due_date}</p>}
                                <Badge 
                                  variant="outline" 
                                  className={invoice.status === 'paid' ? 'bg-green-500/15 text-green-600' : 'bg-amber-500/15 text-amber-600'}
                                >
                                  {invoice.status === 'paid' ? t('paid') : invoice.status === 'partial' ? (language === 'ar' ? 'مدفوعة جزئيًا' : 'Partially paid') : t('unpaid')}
                                </Badge>
                              </div>
                            </div>
                          </Card>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        {t('no_data')}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab Content: History */}
                {viewTab === 'history' && (
                  <div>
                    <h3 className="font-semibold flex items-center gap-2 mb-4">
                      <History className="w-5 h-5 text-primary" />
                      {language === 'ar' ? 'سجل التجديدات' : 'Renewal History'}
                    </h3>
                    
                    {selectedMember.activities?.length > 0 ? (
                      <div className="space-y-4">
                        {/* Group by activity_id */}
                        {(() => {
                          const grouped = {};
                          selectedMember.activities.forEach(act => {
                            if (!grouped[act.activity_id]) {
                              grouped[act.activity_id] = [];
                            }
                            grouped[act.activity_id].push(act);
                          });
                          return Object.entries(grouped);
                        })().map(([activityId, periods]) => (
                          <Card key={activityId} className="p-4">
                            <h4 className="font-semibold mb-3 flex items-center gap-2">
                              <Badge className={getActivityColor(periods[0]?.activity_name)}>
                                {periods[0]?.activity_name}
                              </Badge>
                              <span className="text-sm text-muted-foreground">
                                ({periods.length} {language === 'ar' ? 'فترة' : 'period(s)'})
                              </span>
                            </h4>
                            <div className="space-y-2">
                              {periods
                                .sort((a, b) => new Date(b.start_date) - new Date(a.start_date))
                                .map((period, idx) => {
                                  const daysRemaining = getDaysRemaining(period.end_date);
                                  const isActive = daysRemaining !== null && daysRemaining > 0;
                                  
                                  return (
                                    <div 
                                      key={idx} 
                                      className={`p-3 rounded-lg border ${isActive ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}
                                    >
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <Calendar className="w-4 h-4 text-muted-foreground" />
                                          <span className="text-sm">
                                            {period.start_date} → {period.end_date}
                                          </span>
                                          {period.renewed_from && (
                                            <Badge variant="outline" className="text-xs bg-blue-50 text-blue-600 border-blue-200">
                                              {language === 'ar' ? 'تجديد' : 'Renewal'}
                                            </Badge>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <span className="font-medium text-primary">{period.fee} {t('sar')}</span>
                                          {isActive ? (
                                            <Badge className="bg-green-100 text-green-700 border-green-300">
                                              {language === 'ar' ? 'نشط' : 'Active'}
                                            </Badge>
                                          ) : (
                                            <Badge className="bg-gray-100 text-gray-600 border-gray-300">
                                              {language === 'ar' ? 'منتهي' : 'Expired'}
                                            </Badge>
                                          )}
                                        </div>
                                      </div>
                                      {period.invoice_id && (
                                        <p className="text-xs text-muted-foreground mt-1">
                                          {language === 'ar' ? 'رقم الفاتورة: ' : 'Invoice: '}
                                          #{period.invoice_id.slice(0, 8)}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          </Card>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        {t('no_data')}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab Content: Attendance */}
                {viewTab === 'attendance' && (
                  <div>
                    <h3 className="font-semibold flex items-center gap-2 mb-4">
                      <Calendar className="w-5 h-5 text-primary" />
                      {language === 'ar' ? 'سجل الحضور' : 'Attendance Record'}
                      <span className="flex items-center gap-2 ms-2 text-sm text-muted-foreground" data-testid="attendance-history-member">
                        <MemberAvatar photo={selectedMember?.photo} name={language === 'ar' ? (selectedMember?.name_ar || selectedMember?.name) : (selectedMember?.name || selectedMember?.name_ar)} size="sm" />
                        {language === 'ar' ? (selectedMember?.name_ar || selectedMember?.name) : (selectedMember?.name || selectedMember?.name_ar)}
                      </span>
                    </h3>
                    
                    {memberSessionQuota.length > 0 && (
                      <div className="mb-4">
                        <h4 className="font-medium text-sm text-gray-600 mb-2 flex items-center gap-1">
                          <AlertTriangle className="w-4 h-4 text-amber-500" />
                          {language === 'ar' ? 'حصص الاشتراك' : 'Session Quota'}
                        </h4>
                        {memberSessionQuota.some((period, index) => period.source_id && memberSessionQuota.slice(0, index).some(previous => previous.source_id === period.source_id)) && (
                          <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                            {language === 'ar'
                              ? 'فاتورة واحدة تشمل أكثر من فترة اشتراك. لكل فترة مواعيدها وحصصها المستقلة.'
                              : 'One invoice covers multiple subscription periods. Each period has its own schedule and sessions.'}
                          </div>
                        )}
                        <div className="space-y-2">
                          {sortAttendancePeriods(memberSessionQuota, localDateStr(new Date())).map((q, idx, periods) => {
                            const isExpanded = expandedQuotaIdx.has(idx);
                            const showFutureDetails = !q.upcoming || expandedFutureQuotaIdx.has(idx);
                            const sharesEarlierInvoice = q.source_id && periods.slice(0, idx).some(period => period.source_id === q.source_id);
                            const baseDates = generateScheduleDates(q.start_date, q.end_date, q.schedule_days);
                            const transferInfo = computeTransferInfo(q, selectedMember, appliedClosures, memberFreezes);
                            const scheduleDates = [...new Set([...baseDates, ...transferInfo.replacementDates])]
                              .filter(date => !q.attendance_before || date < q.attendance_before);
                            const replacementSet = new Set(transferInfo.replacementDates);
                            const receivedTransferSet = new Set(q.transferred_session_dates || []);
                            const attendedRecords = attendanceForPeriod(memberAttendance?.records || [], q);
                            const attendedDates = new Set(attendedRecords.map(r => r.date));
                            const attendedTransferredDates = [...attendedDates]
                              .filter(date => transferInfo.transferredSet.has(date));
                            const attendedRecordIdByDate = {};
                            attendedRecords.forEach(r => { attendedRecordIdByDate[r.date] = r.id; });
                            // Off-schedule attendances (member attended on a day not in their
                            // schedule) have a real date that is NOT one of the generated
                            // schedule chips. Surface them as their own green chips so the
                            // consumed session is visible on its actual attendance date.
                            const allOffScheduleDates = [...attendedDates].filter(d => !scheduleDates.includes(d));
                            // Attendance dated BEFORE the current subscription window belongs
                            // to an older subscription — show it in a separate collapsed list
                            // instead of mixing it with the current quota chips.
                            const oldSubDates = allOffScheduleDates.filter(d => q.start_date && d < q.start_date).sort();
                            const offScheduleDates = allOffScheduleDates.filter(d => !(q.start_date && d < q.start_date));
                            const offScheduleSet = new Set(offScheduleDates);
                            const displayDates = [...new Set([...scheduleDates, ...offScheduleDates])]
                              .filter(date => !q.attendance_before || date < q.attendance_before).sort();
                            const isOldExpanded = expandedOldDatesIdx.has(idx);
                            const todayStr = localDateStr(new Date());
                            const readOnly = periodIsReadOnly(q, todayStr);
                            const todayAttended = attendedDates.has(todayStr);
                            const todayAvailable = canRecordToday(q, todayStr) && !transferInfo.transferredSet.has(todayStr);
                            return (
                              <div key={idx} className={`rounded-lg border ${q.expired ? 'bg-gray-100 border-gray-300 text-gray-700' : q.exceeded ? 'bg-red-50 border-red-300' : q.remaining <= 2 ? 'bg-amber-50 border-amber-300' : 'bg-green-50 border-green-300'}`}>
                                <div className="p-3">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="font-medium text-sm">{q.activity_name}</span>
                                    <span className="flex items-center gap-1">
                                      <Badge className={q.expired ? 'bg-gray-200 text-gray-700' : 'bg-blue-100 text-blue-700'}>
                                        {q.upcoming ? (language === 'ar' ? 'قادم' : 'Upcoming')
                                          : q.expired ? (language === 'ar' ? 'سابق' : 'Previous')
                                          : (language === 'ar' ? 'الفترة الحالية' : 'Current period')}
                                      </Badge>
                                      {q.expired && (
                                        <Badge className="bg-gray-200 text-gray-700">
                                          {language === 'ar' ? 'اشتراك منتهي' : 'Expired'}
                                        </Badge>
                                      )}
                                      <Badge className={q.expired ? 'bg-gray-200 text-gray-700' : q.exceeded ? 'bg-red-100 text-red-700' : q.remaining <= 2 ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}>
                                        {q.exceeded ? (language === 'ar' ? 'استنفدت' : 'Exceeded') : `${q.remaining} ${language === 'ar' ? 'متبقي' : 'left'}`}
                                      </Badge>
                                    </span>
                                  </div>
                                  <div className="text-xs text-gray-600 mb-2" dir="ltr">
                                    {q.start_date} — {q.end_date}{q.invoice_number
                                      ? ` · ${sharesEarlierInvoice
                                        ? (language === 'ar' ? 'فترة أخرى ضمن الفاتورة نفسها' : 'Another period on the same invoice')
                                        : `#${q.invoice_number}`}`
                                      : ''}
                                  </div>
                                  {q.invoice_number && q.source_id && !sharesEarlierInvoice && (
                                    <button
                                      type="button"
                                      className="mb-2 rounded-md border border-blue-200 bg-white px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                                      onClick={() => navigate(`/admin/invoices?view=${encodeURIComponent(q.source_id)}`)}
                                    >
                                      {language === 'ar' ? `عرض الفاتورة #${q.invoice_number}` : `View invoice #${q.invoice_number}`}
                                    </button>
                                  )}
                                  {q.upcoming && (
                                    <button
                                      type="button"
                                      aria-expanded={showFutureDetails}
                                      className="mb-2 text-xs font-medium text-blue-700 hover:text-blue-900"
                                      onClick={() => setExpandedFutureQuotaIdx(previous => {
                                        const next = new Set(previous);
                                        if (next.has(idx)) next.delete(idx); else next.add(idx);
                                        return next;
                                      })}
                                    >
                                      {showFutureDetails
                                        ? (language === 'ar' ? 'إخفاء تفاصيل الفترة القادمة ▲' : 'Hide upcoming period details ▲')
                                        : (language === 'ar' ? 'عرض تفاصيل الفترة القادمة ▼' : 'Show upcoming period details ▼')}
                                    </button>
                                  )}
                                  {showFutureDetails && <>
                                  <div className="text-xs text-gray-500 mb-1">
                                    {q.profile_subscription
                                      ? (language === 'ar' ? 'اشتراك الملف الشخصي' : 'Profile subscription')
                                      : (language === 'ar' ? 'فترة اشتراك مشتراة' : 'Purchased period')}
                                  </div>
                                  {!q.expired && (todayAvailable || todayAttended) && (
                                    <Button size="sm" className="mb-2" disabled={todayAttended || !!registeringDate}
                                      onClick={() => {
                                        if (window.confirm(language === 'ar' ? `تسجيل حضور اليوم ${todayStr} لنشاط ${q.activity_name}؟` : `Record today's attendance (${todayStr}) for ${q.activity_name}?`)) {
                                          handleRegisterDateAttendance(selectedMember.id, q.activity_id, todayStr);
                                        }
                                      }}>
                                      {todayAttended ? (language === 'ar' ? 'تم تحضير اليوم ✓' : 'Present today ✓')
                                        : (language === 'ar' ? 'تحضير اليوم' : 'Record today')}
                                    </Button>
                                  )}
                                  <div className="flex items-center gap-3 text-xs text-gray-600">
                                    <span>{language === 'ar' ? `${q.days_per_week} أيام/أسبوع` : `${q.days_per_week} days/week`}</span>
                                    <span>{language === 'ar' ? `${q.used_sessions}/${q.total_allowed} حصة` : `${q.used_sessions}/${q.total_allowed} sessions`}</span>
                                    <span>{q.schedule_days?.join(' - ')}</span>
                                  </div>
                                  {attendedTransferredDates.length > 0 && (
                                    <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
                                      {language === 'ar'
                                        ? `تنبيه: يوجد حضور مسجّل في ${attendedTransferredDates.length} ${attendedTransferredDates.length === 1 ? 'تاريخ مُرحّل' : 'تواريخ مُرحّلة'} (${attendedTransferredDates.join('، ')}). يُحتسب الحضور في السجل؛ راجع الترحيل قبل تعديل الرصيد.`
                                        : `Attention: attendance was recorded on ${attendedTransferredDates.length} transferred date(s) (${attendedTransferredDates.join(', ')}). It remains counted; review the transfer before adjusting the balance.`}
                                    </p>
                                  )}
                                  <div className="mt-2 w-full bg-gray-200 rounded-full h-2">
                                    <div className={`h-2 rounded-full ${q.expired ? 'bg-gray-400' : q.exceeded ? 'bg-red-500' : q.remaining <= 2 ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${Math.min(100, (q.used_sessions / q.total_allowed) * 100)}%` }}></div>
                                  </div>
                                  {displayDates.length > 0 && (
                                    <button
                                      onClick={() => setExpandedQuotaIdx(prev => {
                                        const next = new Set(prev);
                                        if (next.has(idx)) next.delete(idx); else next.add(idx);
                                        return next;
                                      })}
                                      className={`mt-2 text-xs flex items-center gap-1 font-medium ${q.expired ? 'text-gray-600 hover:text-gray-800' : 'text-blue-600 hover:text-blue-800'}`}
                                    >
                                      <Calendar className="w-3 h-3" />
                                      {isExpanded
                                        ? (language === 'ar' ? 'إخفاء التواريخ' : 'Hide Dates')
                                        : (language === 'ar' ? `عرض التواريخ (${displayDates.length})` : `Show Dates (${displayDates.length})`)}
                                    </button>
                                  )}
                                  </>}
                                </div>

                                {isExpanded && showFutureDetails && (
                                  <div className="border-t px-3 pb-3 pt-2">
                                    <p className="text-xs text-gray-500 mb-2">
                                      {readOnly ? (todayAvailable ? (language === 'ar' ? 'اضغط على تاريخ اليوم لتحضير العضو؛ باقي التواريخ للعرض فقط' : 'Click today to record attendance; other dates are view only') : (language === 'ar' ? 'للعرض فقط' : 'View only')) : language === 'ar'
                                        ? 'اضغط على تاريخ غير مسجّل لتسجيل الحضور'
                                        : 'Click an unregistered date to record attendance'}
                                    </p>
                                    {(() => {
                                      const availableCount = scheduleDates.filter(d => !transferInfo.transferredSet.has(d)).length;
                                      const extraDates = availableCount - q.total_allowed;
                                      if (extraDates <= 0) return null;
                                      return (
                                        <p className={`text-xs border rounded-md px-2 py-1.5 mb-2 flex items-start gap-1 ${q.expired ? 'text-gray-600 bg-gray-50 border-gray-300' : 'text-amber-700 bg-amber-50 border-amber-200'}`}>
                                          <span>ℹ️</span>
                                          <span>
                                            {language === 'ar'
                                              ? `الاشتراك يشمل ${q.total_allowed} حصة مدفوعة، بينما المواعيد المتاحة ${availableCount} — التواريخ الزائدة (${extraDates}) مواعيد بديلة يحضر منها العضو حتى اكتمال حصصه.`
                                              : `The subscription includes ${q.total_allowed} paid sessions while ${availableCount} dates are available — the extra ${extraDates} date(s) are alternatives the member can attend until the quota is used up.`}
                                          </span>
                                        </p>
                                      );
                                    })()}
                                    <div className="flex flex-wrap gap-1.5">
                                      {displayDates.map(date => {
                                        const attended = attendedDates.has(date);
                                        const isOffSchedule = offScheduleSet.has(date);
                                        const isFuture = date > todayStr;
                                        const isToday = date === todayStr;
                                        const isTransferred = transferInfo.transferredSet.has(date);
                                        const isReplacement = replacementSet.has(date);
                                        const isReceivedTransfer = receivedTransferSet.has(date);
                                        const transferMeta = transferInfo.transferredMeta[date];
                                        const key = `${q.activity_id}_${date}`;
                                        const isRegistering = registeringDate === key;
                                        const recordId = attendedRecordIdByDate[date];
                                        // Expired subscription card = read-only reference: no
                                        // registering, replacing, or removing dates.
                                        const removable = !readOnly && attended && !isRegistering && !isTransferred && !!recordId;
                                        const todayClickable = isToday && todayAvailable && !attended && !registeringDate;
                                        const clickable = todayClickable || (!readOnly && ((!attended && !isRegistering && !isFuture && !isTransferred) || removable));
                                        return (
                                          <button
                                            key={date + (isReplacement ? '_r' : '')}
                                            disabled={!clickable}
                                            onClick={() => {
                                              if ((readOnly && !todayClickable) || isRegistering || isTransferred) return;
                                              if (attended) {
                                                if (!recordId) return;
                                                handleReplaceDateAttendance(selectedMember.id, q.activity_id, date, recordId);
                                              } else if (!isFuture) {
                                                if (window.confirm(language === 'ar'
                                                  ? `تسجيل حضور بتاريخ ${date}؟`
                                                  : `Record attendance for ${date}?`)) {
                                                  handleRegisterDateAttendance(selectedMember.id, q.activity_id, date);
                                                }
                                              }
                                            }}
                                            title={attended && isTransferred
                                              ? (language === 'ar' ? 'حضور مسجّل في تاريخ مُرحّل — راجع الترحيل' : 'Attendance recorded on a transferred date — review the transfer')
                                              : todayClickable ? (language === 'ar' ? 'اضغط لتحضير اليوم' : 'Click to record today') : readOnly
                                              ? (q.upcoming ? (language === 'ar' ? 'اشتراك قادم — للعرض فقط' : 'Upcoming subscription — view only')
                                                : (language === 'ar' ? 'للعرض فقط' : 'View only'))
                                              : isTransferred
                                              ? (language === 'ar' ? `مُرحَّل (${transferMeta?.title || ''}) — تم التعويض بمدّ تاريخ نهاية الاشتراك` : `Transferred (${transferMeta?.title || ''}) — compensated by extending the subscription end date`)
                                              : isReceivedTransfer
                                                ? (language === 'ar' ? 'حصة واردة من نقل مشترك آخر' : 'Session received from another member')
                                              : isReplacement
                                                ? (language === 'ar' ? 'حصة بديلة (تعويض ترحيل)' : 'Replacement session (make-up)')
                                                : isOffSchedule
                                                  ? (language === 'ar' ? 'حضور خارج الموعد — تم خصم حصة' : 'Off-schedule attendance — session deducted')
                                                : attended
                                                  ? (language === 'ar' ? 'تم التسجيل — اضغط لاستبدال التاريخ' : 'Attended — click to replace the date')
                                                  : isFuture
                                                    ? (language === 'ar' ? 'موعد مستقبلي' : 'Future date')
                                                    : (language === 'ar' ? 'اضغط للتسجيل' : 'Click to register')}
                                            className={`text-xs px-2 py-1 rounded-full border font-medium transition-all ${
                                              q.expired
                                                ? 'bg-gray-200 border-gray-300 text-gray-600 cursor-not-allowed'
                                                : attended && isTransferred
                                                  ? 'bg-green-100 border-amber-400 text-green-800 cursor-not-allowed ring-2 ring-amber-200'
                                                : isTransferred
                                                ? 'bg-orange-100 border-orange-400 text-orange-800 line-through decoration-orange-600 cursor-not-allowed'
                                                : isReplacement
                                                  ? attended
                                                    ? 'bg-green-100 border-green-400 text-green-700 cursor-default ring-2 ring-purple-300'
                                                    : isFuture
                                                      ? 'bg-purple-50 border-purple-300 text-purple-600 cursor-not-allowed'
                                                      : 'bg-purple-50 border-purple-400 text-purple-800 cursor-pointer hover:bg-purple-100'
                                                  : attended
                                                    ? 'bg-green-100 border-green-400 text-green-700 cursor-pointer hover:bg-blue-100 hover:border-blue-400 hover:text-blue-700'
                                                    : isRegistering
                                                      ? 'bg-blue-100 border-blue-300 text-blue-500 cursor-wait'
                                                      : isFuture
                                                        ? 'bg-gray-100 border-gray-300 text-gray-400 cursor-not-allowed'
                                                        : isToday
                                                          ? 'bg-blue-500 border-blue-600 text-white cursor-pointer hover:bg-blue-600 shadow-sm'
                                                          : 'bg-white border-blue-300 text-blue-700 cursor-pointer hover:bg-blue-50'
                                            }`}
                                          >
                                            {attended && isTransferred ? (
                                              <span className="inline-flex items-center gap-1">
                                                <span>✓ {date}</span>
                                                <span className="rounded bg-green-200 px-1 text-[10px] text-green-900">{language === 'ar' ? 'حضر' : 'Present'}</span>
                                                <span className="rounded bg-amber-200 px-1 text-[10px] text-amber-900">{language === 'ar' ? 'مُرحّل أيضًا' : 'Also transferred'}</span>
                                              </span>
                                            ) : isTransferred ? (
                                              <span className="inline-flex items-center gap-1">
                                                <span>{date}</span>
                                                <span className={`text-[10px] px-1 rounded ${q.expired ? 'bg-gray-300 text-gray-700' : 'bg-orange-200 text-orange-900'}`}>{language === 'ar' ? 'مُرحَّل' : 'Transferred'}</span>
                                              </span>
                                            ) : isReceivedTransfer ? (
                                              <span className="inline-flex items-center gap-1">
                                                {attended && <span>✓</span>}
                                                <span>{date}</span>
                                                <span className="rounded bg-sky-100 px-1 text-[10px] text-sky-800">{language === 'ar' ? 'حصة منقولة' : 'Received'}</span>
                                              </span>
                                            ) : isReplacement ? (
                                              <span className="inline-flex items-center gap-1">
                                                {attended && <span>✓</span>}
                                                <span>{date}</span>
                                                <span className={`text-[10px] px-1 rounded ${q.expired ? 'bg-gray-300 text-gray-700' : 'bg-purple-200 text-purple-900'}`}>{language === 'ar' ? 'بديل' : 'Make-up'}</span>
                                              </span>
                                            ) : isOffSchedule ? (
                                              <span className="inline-flex items-center gap-1">
                                                {attended && <span>✓</span>}
                                                <span>{date}</span>
                                                <span className={`text-[10px] px-1 rounded ${q.expired ? 'bg-gray-300 text-gray-700' : 'bg-amber-200 text-amber-900'}`}>{language === 'ar' ? 'خارج الموعد' : 'Off-day'}</span>
                                              </span>
                                            ) : (
                                              isRegistering ? '...' : attended ? `✓ ${date}` : date
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {oldSubDates.length > 0 && (
                                      <div className="mt-3 rounded-md border border-gray-200 bg-gray-50">
                                        <button
                                          onClick={() => setExpandedOldDatesIdx(prev => {
                                            const next = new Set(prev);
                                            if (next.has(idx)) next.delete(idx); else next.add(idx);
                                            return next;
                                          })}
                                          className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-gray-600 hover:text-gray-800"
                                        >
                                          <span className="flex items-center gap-1">
                                            <Calendar className="w-3 h-3" />
                                            {language === 'ar'
                                              ? `حضور اشتراك سابق (${oldSubDates.length})`
                                              : `Previous subscription attendance (${oldSubDates.length})`}
                                          </span>
                                          <span>{isOldExpanded ? '▲' : '▼'}</span>
                                        </button>
                                        {isOldExpanded && (
                                          <div className="px-3 pb-3">
                                            <p className="text-[11px] text-gray-400 mb-2">
                                              {language === 'ar'
                                                ? 'تواريخ حضور قبل بداية الاشتراك الحالي — لا تُحسب من حصص هذا الاشتراك'
                                                : 'Attendance before the current subscription started — not counted against this quota'}
                                            </p>
                                            <div className="flex flex-wrap gap-1.5">
                                              {oldSubDates.map(date => (
                                                <span
                                                  key={date}
                                                  title={language === 'ar' ? 'حضور من اشتراك سابق' : 'Attendance from a previous subscription'}
                                                  className="text-xs px-2 py-1 rounded-full border font-medium bg-gray-100 border-gray-300 text-gray-500 inline-flex items-center gap-1"
                                                >
                                                  <span>✓</span>
                                                  <span>{date}</span>
                                                  <span className="text-[10px] bg-gray-200 text-gray-600 px-1 rounded">{language === 'ar' ? 'اشتراك سابق' : 'Previous'}</span>
                                                </span>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-500">
                                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-green-400 inline-block"></span>{language === 'ar' ? 'حضر' : 'Attended'}</span>
                                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block"></span>{language === 'ar' ? 'اليوم' : 'Today'}</span>
                                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-white border border-blue-300 inline-block"></span>{language === 'ar' ? 'غائب (اضغط للتسجيل)' : 'Missed (click to register)'}</span>
                                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-gray-200 inline-block"></span>{language === 'ar' ? 'مستقبلي' : 'Future'}</span>
                                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-orange-200 border border-orange-400 inline-block"></span>{language === 'ar' ? 'مُرحَّل' : 'Transferred'}</span>
                                      <span className="flex items-center gap-1"><span className="text-[10px] bg-amber-200 text-amber-900 px-1 rounded">{language === 'ar' ? 'خارج الموعد' : 'Off-day'}</span>{language === 'ar' ? 'حضور خارج الموعد (تم خصم حصة)' : 'Off-schedule (session deducted)'}</span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {memberAttendance ? (
                      <div className="space-y-4">
                        {/* Each purchased period owns its own attendance summary and records. */}
                        {memberSessionQuota.length > 0 ? (
                          <div className="space-y-3">
                            {sortAttendancePeriods(memberSessionQuota, localDateStr(new Date())).map((period, periodIndex) => {
                              const records = attendanceRecordsForPeriod(memberAttendance.records || [], period);
                              const presentCount = records.filter(r => r.status === 'present' || !r.status).length;
                              const absentCount = records.length - presentCount;
                              return (
                                <div key={`${period.source_period_key || period.source_id || period.activity_id}-${period.start_date}-${periodIndex}`} className="border rounded-lg overflow-hidden">
                                  <div className="bg-gray-100 px-4 py-2 font-semibold text-sm flex items-center justify-between gap-2">
                                    <span className="truncate">{period.activity_name} · {period.start_date} — {period.end_date}{period.invoice_number ? ` · #${period.invoice_number}` : ''}</span>
                                    <span className="text-xs font-normal text-gray-500 whitespace-nowrap">
                                      {language === 'ar'
                                        ? `${records.length} سجل · ${presentCount} حضور · ${absentCount} غياب`
                                        : `${records.length} records · ${presentCount} present · ${absentCount} absent`}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 text-center text-xs">
                                    <div className="rounded bg-blue-50 p-2"><strong className="block text-lg text-blue-700">{records.length}</strong>{language === 'ar' ? 'إجمالي السجلات' : 'Total records'}</div>
                                    <div className="rounded bg-green-50 p-2"><strong className="block text-lg text-green-700">{presentCount}</strong>{language === 'ar' ? 'حضور' : 'Present'}</div>
                                    <div className="rounded bg-red-50 p-2"><strong className="block text-lg text-red-700">{absentCount}</strong>{language === 'ar' ? 'غياب' : 'Absent'}</div>
                                    <div className="rounded bg-purple-50 p-2"><strong className="block text-lg text-purple-700">{records.length ? Math.round(presentCount * 100 / records.length) : 0}%</strong>{language === 'ar' ? 'من السجلات' : 'Of records'}</div>
                                  </div>
                                  <div className="max-h-[300px] overflow-y-auto">
                                    {records.slice(0, 20).map((record, idx) => (
                                      <div 
                                        key={idx} 
                                        className={`px-4 py-2 border-b border-gray-300 last:border-b-0 flex items-center justify-between ${
                                          (record.status === 'present' || !record.status) ? 'bg-green-50' : 'bg-red-50'
                                        }`}
                                      >
                                        <div className="flex items-center gap-3">
                                          <span className={`w-2 h-2 rounded-full ${
                                            (record.status === 'present' || !record.status) ? 'bg-green-500' : 'bg-red-500'
                                          }`}></span>
                                          <div className="font-medium text-sm">{record.date}</div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                          {record.check_in_method === 'bulk' && (
                                            <Badge className="bg-orange-100 text-orange-700 border border-orange-200">
                                              {language === 'ar' ? 'تحضير جماعي' : 'Bulk'}
                                            </Badge>
                                          )}
                                          {record.check_in_time && (
                                            <span className="text-xs text-gray-500">{record.check_in_time}</span>
                                          )}
                                          <Badge className={
                                            (record.status === 'present' || !record.status)
                                              ? 'bg-green-100 text-green-700' 
                                              : 'bg-red-100 text-red-700'
                                          }>
                                            {(record.status === 'present' || !record.status)
                                              ? (language === 'ar' ? 'حاضر' : 'Present')
                                              : (language === 'ar' ? 'غائب' : 'Absent')
                                            }
                                          </Badge>
                                          {canDeleteAttendance && (
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-100"
                                              onClick={() => handleDeleteAttendance(record)}
                                              title={language === 'ar' ? 'حذف سجل الحضور' : 'Delete attendance record'}
                                              data-testid={`delete-attendance-${record.id}`}
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </Button>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="text-center py-6 text-muted-foreground bg-gray-50 rounded-lg">
                            {language === 'ar' ? 'لا توجد فترة اشتراك لعرض حضورها' : 'No subscription period to show attendance for'}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        <Calendar className="w-12 h-12 mx-auto mb-3 opacity-30" />
                        {language === 'ar' ? 'جاري تحميل بيانات الحضور...' : 'Loading attendance data...'}
                      </div>
                    )}
                  </div>
                )}

                {viewTab === 'purchases' && (
                  <div>
                    <h3 className="font-semibold flex items-center gap-2 mb-4">
                      <ShoppingBag className="w-5 h-5 text-green-600" />
                      {language === 'ar' ? 'مشتريات المنتجات' : 'Product Purchases'}
                    </h3>

                    {memberProductPurchases.length > 0 ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                          <div className="bg-green-50 p-3 rounded-lg text-center">
                            <div className="text-2xl font-bold text-green-600">
                              {memberProductPurchases.length}
                            </div>
                            <div className="text-xs text-gray-600">
                              {language === 'ar' ? 'عدد الفواتير' : 'Total Invoices'}
                            </div>
                          </div>
                          <div className="bg-blue-50 p-3 rounded-lg text-center">
                            <div className="text-2xl font-bold text-blue-600">
                              {memberProductPurchases.reduce((sum, inv) => sum + (inv.items || []).reduce((s, i) => s + (i.quantity || 0), 0), 0)}
                            </div>
                            <div className="text-xs text-gray-600">
                              {language === 'ar' ? 'عدد المنتجات' : 'Total Items'}
                            </div>
                          </div>
                          <div className="bg-purple-50 p-3 rounded-lg text-center">
                            <div className="text-2xl font-bold text-purple-600">
                              {memberProductPurchases.filter(i => i.status === 'paid').reduce((sum, inv) => sum + (inv.total || 0), 0).toFixed(2)}
                            </div>
                            <div className="text-xs text-gray-600">
                              {language === 'ar' ? 'إجمالي المدفوع (ر.س)' : 'Total Paid (SAR)'}
                            </div>
                          </div>
                        </div>

                        {memberProductPurchases.map((invoice) => (
                          <Card key={invoice.id} className="p-3">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <Receipt className="w-4 h-4 text-green-600" />
                                <span className="font-mono text-sm">{invoice.invoice_number || `#${(invoice.id || '').slice(0, 8)}`}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge className={invoice.status === 'paid' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}>
                                  {invoice.status === 'paid' ? (language === 'ar' ? 'مدفوعة' : 'Paid') : (language === 'ar' ? 'مسودة' : 'Draft')}
                                </Badge>
                              </div>
                            </div>
                            <div className="space-y-1">
                              {(invoice.items || []).map((item, idx) => (
                                <div key={idx} className="flex items-center justify-between text-sm bg-gray-50 p-2 rounded">
                                  <div className="flex items-center gap-2">
                                    <Package className="w-3 h-3 text-gray-400" />
                                    <span>{item.name}</span>
                                    <span className="text-muted-foreground">x{item.quantity}</span>
                                  </div>
                                  <span className="font-medium">{item.total} {language === 'ar' ? 'ر.س' : 'SAR'}</span>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-between mt-2 pt-2 border-t">
                              <span className="text-xs text-muted-foreground">
                                {new Date(invoice.created_at).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-US')}
                              </span>
                              <span className="font-bold text-green-700">{invoice.total} {language === 'ar' ? 'ر.س' : 'SAR'}</span>
                            </div>
                          </Card>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        <ShoppingBag className="w-12 h-12 mx-auto mb-3 opacity-30" />
                        {language === 'ar' ? 'لا توجد مشتريات منتجات لهذا العضو' : 'No product purchases for this member'}
                      </div>
                    )}
                  </div>
                )}

                {viewTab === 'tournaments' && (
                  <div className="space-y-3">
                    {memberTournaments.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        <Trophy className="w-12 h-12 mx-auto mb-3 opacity-30" />
                        {language === 'ar' ? 'لم يشارك في أي بطولة بعد' : 'No tournament history yet'}
                      </div>
                    ) : (
                      memberTournaments.map((tn) => {
                        const posMeta = {
                          '1': { icon: '🥇', label: language === 'ar' ? 'المركز الأول' : '1st Place', color: 'bg-yellow-100 text-yellow-800 border-yellow-300' },
                          '2': { icon: '🥈', label: language === 'ar' ? 'المركز الثاني' : '2nd Place', color: 'bg-gray-100 text-gray-800 border-gray-300' },
                          '3': { icon: '🥉', label: language === 'ar' ? 'المركز الثالث' : '3rd Place', color: 'bg-amber-100 text-amber-800 border-amber-400' },
                          'participation': { icon: '🎖️', label: language === 'ar' ? 'مشاركة' : 'Participation', color: 'bg-blue-100 text-blue-800 border-blue-300' },
                        };
                        const pm = tn.position ? posMeta[tn.position] : null;
                        return (
                          <Card
                            key={tn.id}
                            className="cursor-pointer hover:shadow-md transition border-2 hover:border-orange-400"
                            onClick={() => navigate(`/admin/tournaments?tid=${tn.id}`)}
                          >
                            <CardContent className="p-4">
                              <div className="flex items-start justify-between gap-3 flex-wrap">
                                <div className="flex-1 min-w-[200px]">
                                  <div className="flex items-center gap-2 mb-2">
                                    <Trophy className="w-4 h-4 text-orange-500" />
                                    <h4 className="font-bold text-base">{tn.name}</h4>
                                  </div>
                                  <div className="text-sm text-muted-foreground space-y-1">
                                    {tn.date && (
                                      <div className="flex items-center gap-2">
                                        <Calendar className="w-3.5 h-3.5" />
                                        {tn.date}
                                      </div>
                                    )}
                                    {tn.place && (
                                      <div className="flex items-center gap-2">
                                        <span className="inline-block w-3.5">📍</span>
                                        {tn.place}
                                      </div>
                                    )}
                                    {tn.level_label && (
                                      <div className="flex items-center gap-2">
                                        <Activity className="w-3.5 h-3.5" />
                                        {tn.level_label}
                                      </div>
                                    )}
                                    {(tn.age || tn.weight) && (
                                      <div className="flex items-center gap-3 text-xs">
                                        {tn.age && <span>{language === 'ar' ? 'العمر:' : 'Age:'} {tn.age}</span>}
                                        {tn.weight && <span>{language === 'ar' ? 'الوزن:' : 'Weight:'} {tn.weight}</span>}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {pm && (
                                  <div className={`px-3 py-2 rounded-lg border-2 ${pm.color} text-center min-w-[110px]`}>
                                    <div className="text-2xl leading-none">{pm.icon}</div>
                                    <div className="text-xs font-semibold mt-1">{pm.label}</div>
                                  </div>
                                )}
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })
                    )}
                  </div>
                )}

                {viewTab === 'reminders' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold flex items-center gap-2">
                        <Bell className="w-4 h-4" />
                        {language === 'ar' ? 'سجل تذكيرات التجديد' : 'Renewal Reminders Log'}
                      </h4>
                      <Badge variant="outline">
                        {language === 'ar'
                          ? `${memberReminders.length} سجل`
                          : `${memberReminders.length} record(s)`}
                      </Badge>
                    </div>
                    {memberRemindersLoading ? (
                      <div className="text-center py-8 text-sm text-muted-foreground">
                        {language === 'ar' ? 'جارٍ التحميل...' : 'Loading...'}
                      </div>
                    ) : memberReminders.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        {language === 'ar' ? 'لم يتم إرسال أي تذكيرات لهذا العضو بعد.' : 'No reminders have been sent to this member yet.'}
                      </p>
                    ) : (
                      <div className="border rounded-lg overflow-hidden">
                        <table className="w-full text-sm">
                          <thead className="bg-muted/40 text-xs">
                            <tr>
                              <th className="px-2 py-1.5 text-start">{language === 'ar' ? 'التاريخ' : 'When'}</th>
                              <th className="px-2 py-1.5 text-start">{language === 'ar' ? 'النشاط' : 'Activity'}</th>
                              <th className="px-2 py-1.5 text-center">{language === 'ar' ? 'القناة' : 'Channel'}</th>
                              <th className="px-2 py-1.5 text-center">{language === 'ar' ? 'النوع' : 'Type'}</th>
                              <th className="px-2 py-1.5 text-center">{language === 'ar' ? 'النتيجة' : 'Result'}</th>
                              <th className="px-2 py-1.5 text-start">{language === 'ar' ? 'بواسطة' : 'By'}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {memberReminders.map((r, idx) => {
                              const sentBy = r.sent_by || {};
                              const sender = sentBy.system
                                ? (language === 'ar' ? 'النظام' : 'System')
                                : (sentBy.name || sentBy.username || '—');
                              const ts = r.timestamp ? new Date(r.timestamp) : null;
                              const tsLabel = ts && !isNaN(ts.getTime())
                                ? ts.toLocaleString(language === 'ar' ? 'ar-SA' : 'en-GB', {
                                    year: 'numeric', month: '2-digit', day: '2-digit',
                                    hour: '2-digit', minute: '2-digit',
                                  })
                                : (r.timestamp || '—');
                              return (
                                <tr key={idx} className="border-t">
                                  <td className="px-2 py-1.5 whitespace-nowrap text-xs">{tsLabel}</td>
                                  <td className="px-2 py-1.5">{r.activity_name || '—'}</td>
                                  <td className="px-2 py-1.5 text-center">
                                    <Badge variant="secondary" className="text-[10px]">{r.channel || '—'}</Badge>
                                  </td>
                                  <td className="px-2 py-1.5 text-center">
                                    <Badge variant={r.manual ? 'default' : 'outline'} className="text-[10px]">
                                      {r.manual ? (language === 'ar' ? 'يدوي' : 'Manual') : (language === 'ar' ? 'تلقائي' : 'Auto')}
                                    </Badge>
                                  </td>
                                  <td className="px-2 py-1.5 text-center">
                                    {r.success ? (
                                      <span className="text-green-600 text-xs">{language === 'ar' ? 'نجح' : 'Sent'}</span>
                                    ) : (
                                      <span className="text-red-600 text-xs">{language === 'ar' ? 'فشل' : 'Failed'}</span>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 text-xs">{sender}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {viewTab === 'freeze' && (
                  <div className="space-y-4">
                    {memberFreezeStats && (
                      <div className="grid grid-cols-3 gap-3">
                        <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3 text-center">
                          <div className="text-2xl font-bold text-blue-600">{memberFreezeStats.total_days_frozen}</div>
                          <div className="text-xs text-muted-foreground">{language === 'ar' ? 'أيام مستخدمة' : 'Days Used'}</div>
                        </div>
                        <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3 text-center">
                          <div className="text-2xl font-bold text-green-600">{memberFreezeStats.remaining_days}</div>
                          <div className="text-xs text-muted-foreground">{language === 'ar' ? 'أيام متبقية' : 'Days Left'}</div>
                        </div>
                        <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-3 text-center">
                          <div className="text-2xl font-bold text-amber-600">{memberFreezeStats.freezes_count}</div>
                          <div className="text-xs text-muted-foreground">{language === 'ar' ? 'عدد التجميدات' : 'Freezes'}</div>
                        </div>
                      </div>
                    )}

                    {(memberFreezeStats?.active_freezes || (memberFreezeStats?.active_freeze ? [memberFreezeStats.active_freeze] : [])).map((activeFreeze) => (
                      <div key={activeFreeze.id} className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-semibold text-blue-700 dark:text-blue-300 flex items-center gap-2">
                              <Snowflake className="w-4 h-4" />
                              {language === 'ar' ? `تجميد نشط: ${activeFreeze.activity_name || 'كل الأنشطة'}` : `Active freeze: ${activeFreeze.activity_name || 'All activities'}`}
                            </div>
                            <div className="text-sm text-blue-600 dark:text-blue-400 mt-1">
                              {activeFreeze.start_date} → {activeFreeze.end_date} · {activeFreeze.total_extension_days ?? 0} {language === 'ar' ? 'حصة متأثرة' : 'affected sessions'}
                            </div>
                          </div>
                          <Button variant="outline" size="sm" className="text-red-600 border-red-300" onClick={() => handleCancelFreeze(activeFreeze.id)}>
                            <PlayCircle className="w-4 h-4 me-1" />
                            {language === 'ar' ? 'إلغاء التجميد' : 'Unfreeze'}
                          </Button>
                        </div>
                      </div>
                    ))}

                    {memberFreezeStats?.remaining_days > 0 && (
                      <div className="border rounded-lg p-4 space-y-3">
                        <h4 className="font-semibold">{language === 'ar' ? 'تجميد جديد' : 'New Freeze'}</h4>
                        <div>
                          <Label>{language === 'ar' ? 'النشاط الذي تريد تجميده' : 'Activity to freeze'}</Label>
                          <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={freezeForm.activity_id} onChange={(e) => setFreezeForm({...freezeForm, activity_id: e.target.value})}>
                            <option value="">{language === 'ar' ? 'اختر النشاط' : 'Choose an activity'}</option>
                            {[...new Map((selectedMember?.activities || []).filter(a => a.activity_id && (!a.status || a.status === 'active')).map(a => [a.activity_id, a])).values()].map(a => (
                              <option key={a.activity_id} value={a.activity_id}>{a.activity_name || a.activity_id}</option>
                            ))}
                            <option value="all">{language === 'ar' ? 'كل الأنشطة' : 'All activities'}</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label>{language === 'ar' ? 'تاريخ البداية' : 'Start Date'}</Label>
                            <Input type="date" value={freezeForm.start_date} onChange={(e) => setFreezeForm({...freezeForm, start_date: e.target.value})} />
                          </div>
                          <div>
                            <Label>{language === 'ar' ? 'تاريخ النهاية' : 'End Date'}</Label>
                            <Input type="date" value={freezeForm.end_date} onChange={(e) => setFreezeForm({...freezeForm, end_date: e.target.value})} />
                          </div>
                        </div>
                        <div>
                          <Label>{language === 'ar' ? 'السبب' : 'Reason'}</Label>
                          <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={freezeForm.reason} onChange={(e) => setFreezeForm({...freezeForm, reason: e.target.value})}>
                            <option value="travel">{language === 'ar' ? 'سفر' : 'Travel'}</option>
                            <option value="medical">{language === 'ar' ? 'ظرف صحي' : 'Medical'}</option>
                            <option value="personal">{language === 'ar' ? 'ظرف شخصي' : 'Personal'}</option>
                            <option value="other">{language === 'ar' ? 'أخرى' : 'Other'}</option>
                          </select>
                        </div>
                        <Button onClick={handleCreateFreeze} disabled={freezeLoading} className="w-full">
                          {freezeLoading ? <Loader2 className="w-4 h-4 animate-spin me-2" /> : <Snowflake className="w-4 h-4 me-2" />}
                          {language === 'ar' ? 'تسجيل التجميد' : 'Record Freeze'}
                        </Button>
                      </div>
                    )}

                    <div>
                      <h4 className="font-semibold mb-2">{language === 'ar' ? 'سجل التجميد' : 'Freeze History'}</h4>
                      {memberFreezes.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-4">{language === 'ar' ? 'لا يوجد سجل تجميد' : 'No freeze history'}</p>
                      ) : (
                        <div className="space-y-2">
                          {memberFreezes.map((f) => (
                            <div key={f.id} className={`border rounded-lg p-3 ${f.status === 'active' ? 'border-blue-300 bg-blue-50/50 dark:bg-blue-900/10' : 'border-gray-200'}`}>
                              <div className="flex items-center justify-between">
                                <div>
                                  <span className="text-sm font-medium">{f.start_date} → {f.end_date}</span>
                                  <span className="text-xs text-muted-foreground ms-2">{f.activity_name || (language === 'ar' ? 'كل الأنشطة' : 'All activities')} · {f.total_extension_days ?? 0} {language === 'ar' ? 'حصة متأثرة' : 'affected sessions'}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Badge className={f.status === 'active' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}>
                                    {f.status === 'active' ? (language === 'ar' ? 'نشط' : 'Active') : (language === 'ar' ? 'ملغي' : 'Cancelled')}
                                  </Badge>
                                  {f.status === 'active' && (
                                    <Button variant="ghost" size="sm" className="text-red-500 h-7 px-2" onClick={() => handleCancelFreeze(f.id)}>
                                      <X className="w-3 h-3" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                              <div className="text-xs text-muted-foreground mt-1">
                                {getReasonLabel(f.reason)} • {language === 'ar' ? 'بواسطة' : 'by'} {f.created_by}
                              </div>
                              {f.status === 'cancelled' ? (
                                <div className="mt-2 text-xs px-2 py-1 rounded bg-gray-100 text-gray-600 inline-block">
                                  {language === 'ar' ? 'ملغى — تم استرجاع الأيام المضافة' : 'Cancelled — extension days reverted'}
                                </div>
                              ) : (f.total_extension_days > 0 || (Array.isArray(f.extensions) && f.extensions.length > 0)) ? (
                                <div className="mt-2">
                                  <div className="text-xs px-2 py-1 rounded bg-green-100 text-green-700 inline-flex items-center gap-1 font-medium">
                                    <span>✓</span>
                                    {language === 'ar'
                                      ? `تم ترحيل ${f.total_extension_days || 0} حصة تدريبية إلى نهاية الاشتراك`
                                      : `${f.total_extension_days || 0} training session(s) moved to subscription end`}
                                  </div>
                                  {Array.isArray(f.extensions) && f.extensions.length > 0 && (
                                    <ul className="mt-1.5 text-[11px] text-muted-foreground space-y-0.5 ps-3">
                                      {f.extensions.map((ext, idx) => (
                                        <li key={idx}>
                                          • {ext.activity_name || ext.activity_id}: +{ext.days} {language === 'ar' ? 'حصة' : 'session(s)'} {ext.new_end_date ? `→ ${ext.new_end_date}` : ''}
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              ) : (
                                <div className="mt-2 text-xs px-2 py-1 rounded bg-amber-50 text-amber-700 inline-block">
                                  {language === 'ar' ? 'لم يتم ترحيل أيام (تجميد قديم بدون تمديد)' : 'No days carried over (legacy freeze)'}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Renewal Dialog */}
        <Dialog open={isRenewalDialogOpen} onOpenChange={(open) => {
          setIsRenewalDialogOpen(open);
          if (!open) setRenewalLevelSelectorState(null);
        }}>
          <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <RefreshCcw className="w-5 h-5 text-primary" />
                {language === 'ar' ? 'تجديد الاشتراك' : 'Renew Subscription'}
              </DialogTitle>
            </DialogHeader>
            
            {renewalActivity && (
              <div className="space-y-4">
                {/* Activity info */}
                <div className="p-4 bg-muted/50 rounded-lg">
                  <div className="flex items-center gap-2 mb-2">
                    <Badge className={getActivityColor(renewalActivity.activity_name)}>
                      {renewalActivity.activity_name}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {language === 'ar' ? 'العضو: ' : 'Member: '}
                    <span className="font-medium text-foreground">
                      {language === 'ar' ? selectedMember?.name_ar : selectedMember?.name}
                    </span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {(getDaysRemaining(renewalActivity.end_date) ?? 0) > 0
                      ? (language === 'ar' ? 'الاشتراك الحالي ينتهي في: ' : 'Current subscription ends: ')
                      : (language === 'ar' ? 'الاشتراك السابق انتهى في: ' : 'Previous subscription ended: ')}
                    <span className="font-medium text-foreground">{renewalActivity.end_date}</span>
                  </p>
                  {(getDaysRemaining(renewalActivity.end_date) ?? 0) > 0 && (
                    <p className="text-xs text-emerald-600 font-medium">
                      {language === 'ar'
                        ? 'تجديد مبكر: الفترة الجديدة تبدأ بعد نهاية الاشتراك الحالي'
                        : 'Early renewal: the new period starts after the current subscription ends'}
                    </p>
                  )}
                </div>

                {/* Activity selector — allows switching the subscription activity on renewal */}
                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'النشاط' : 'Activity'}</Label>
                  <Select
                    value={renewalForm.activity_id || '__current__'}
                    onValueChange={(val) => {
                      if (val === '__current__') return;
                      const act = (activities || []).find(a => a.id === val);
                      if (!act) return;
                      setRenewalForm(prev => ({
                        ...prev,
                        activity_id: act.id,
                        activity_name: act.name_ar || act.name,
                        fee: (act.monthly_fee ?? act.fee) ?? prev.fee,
                        level_id: ''
                      }));
                      clearRenewalCoupon();
                    }}
                  >
                    <SelectTrigger data-testid="renewal-activity-select">
                      <SelectValue placeholder={renewalActivity.activity_name} />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        // Only offer activities from the member's own branch, plus
                        // shared (no-branch) activities — each branch stays separate.
                        const memberBranch = selectedMember?.branch_id || '';
                        const visibleActs = (activities || []).filter(a => !a.branch_id || a.branch_id === memberBranch);
                        const items = [];
                        if (!visibleActs.some(a => a.id === renewalForm.activity_id)) {
                          items.push(
                            <SelectItem key="__current__" value={renewalForm.activity_id || '__current__'}>
                              {renewalForm.activity_name || renewalActivity.activity_name}
                            </SelectItem>
                          );
                        }
                        visibleActs.forEach(a => {
                          items.push(
                            <SelectItem key={a.id} value={a.id}>
                              {a.name_ar || a.name}{(a.monthly_fee ?? a.fee) ? ` — ${a.monthly_fee ?? a.fee} ${t('sar')}` : ''}
                            </SelectItem>
                          );
                        });
                        return items;
                      })()}
                    </SelectContent>
                  </Select>
                  {renewalForm.activity_id !== (renewalActivity.activity_id || '') && (
                    <p className="text-xs text-amber-600">
                      {language === 'ar'
                        ? 'سيتم تحويل الاشتراك إلى النشاط الجديد عند التجديد'
                        : 'The subscription will switch to the new activity on renewal'}
                    </p>
                  )}
                </div>

                {/* Renewal form */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>{language === 'ar' ? 'تاريخ البداية' : 'Start Date'}</Label>
                    <Input
                      type="date"
                      value={renewalForm.start_date}
                      onChange={(e) => {
                        const start = e.target.value;
                        const end = start ? (calcEndDate(start, renewalForm.weeks || 4, renewalForm.training_days || []) || renewalForm.end_date) : renewalForm.end_date;
                        setRenewalForm({...renewalForm, start_date: start, end_date: end});
                      }}
                      className="h-12"
                      data-testid="renewal-start-date"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      {language === 'ar' ? 'تاريخ النهاية' : 'End Date'}
                      <span className="flex items-center gap-1 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">
                        <input
                          type="number"
                          min="1"
                          max="52"
                          value={renewalForm.weeks || 4}
                          onChange={(e) => {
                            const weeks = parseInt(e.target.value, 10) || 4;
                            const end = renewalForm.start_date ? (calcEndDate(renewalForm.start_date, weeks, renewalForm.training_days || []) || renewalForm.end_date) : renewalForm.end_date;
                            setRenewalForm({ ...renewalForm, weeks, end_date: end });
                          }}
                          className="w-8 text-xs text-center bg-transparent outline-none font-semibold text-blue-700"
                          title={language === 'ar' ? 'عدد الأسابيع' : 'Weeks'}
                          data-testid="renewal-weeks-input"
                        />
                        <span className="text-xs text-blue-600">{language === 'ar' ? 'أسبوع' : 'wks'}</span>
                      </span>
                    </Label>
                    <Input
                      type="date"
                      value={renewalForm.end_date}
                      onChange={(e) => setRenewalForm({...renewalForm, end_date: e.target.value})}
                      className="h-12"
                      data-testid="renewal-end-date"
                    />
                  </div>
                </div>

                {/* Training days & times editor */}
                <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg space-y-2">
                  <Label className="text-blue-800">{language === 'ar' ? 'أيام ومواعيد التدريب' : 'Training Days & Times'}</Label>
                  <ScheduleDaysTimeEditor
                    value={{
                      training_days: renewalForm.training_days || [],
                      training_time: renewalForm.training_time || '',
                      day_times: renewalForm.day_times || {}
                    }}
                    onChange={(patch) => {
                      setRenewalForm(prev => {
                        const next = { ...prev, ...patch };
                        if (patch.training_days && prev.start_date) {
                          next.end_date = calcEndDate(prev.start_date, prev.weeks || 4, patch.training_days) || prev.end_date;
                        }
                        return next;
                      });
                    }}
                    language={language}
                  />
                </div>

                {/* Level selector - cascading (same UX as activity edit) */}
                <div className="space-y-1">
                  <Label>{language === 'ar' ? 'المستوى' : 'Level'}</Label>
                  {!renewalLevelSelectorState ? (
                    <div>
                      {renewalForm.level_id ? (
                        <div className="flex items-center justify-between p-2 border rounded-lg bg-gray-50">
                          <span className="text-sm">
                            {(() => {
                              const level = levels.find(l => l.id === renewalForm.level_id);
                              if (!level) return renewalForm.level_id;
                              const label = level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`);
                              return level.activity_name ? `${label} - ${level.activity_name}` : label;
                            })()}
                          </span>
                          <div className="flex gap-1">
                            <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setRenewalLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })} data-testid="renewal-change-level-btn">
                              {language === 'ar' ? 'تغيير' : 'Change'}
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-red-500" onClick={() => setRenewalForm({...renewalForm, level_id: ''})}>✕</Button>
                          </div>
                        </div>
                      ) : (
                        <Button type="button" variant="outline" className="w-full h-9 text-sm justify-start gap-2" onClick={() => setRenewalLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })} data-testid="renewal-select-level-btn">
                          <span>🎯</span>
                          {language === 'ar' ? 'اختر المستوى (اختياري)' : 'Select Level (optional)'}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
                      <div className="flex items-center justify-between p-2 bg-gray-100 border-b">
                        <div className="flex items-center gap-2">
                          {renewalLevelSelectorState.step !== 'activity' && (
                            <Button type="button" variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => {
                              if (renewalLevelSelectorState.step === 'level') {
                                setRenewalLevelSelectorState({ ...renewalLevelSelectorState, step: 'time', selectedTime: '' });
                              } else if (renewalLevelSelectorState.step === 'time') {
                                setRenewalLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' });
                              }
                            }}>{language === 'ar' ? '→' : '←'}</Button>
                          )}
                          <span className="text-xs font-medium text-gray-600">
                            {renewalLevelSelectorState.step === 'activity' && (language === 'ar' ? 'اختر النشاط' : 'Select Activity')}
                            {renewalLevelSelectorState.step === 'time' && (language === 'ar' ? 'اختر الساعة' : 'Select Time')}
                            {renewalLevelSelectorState.step === 'level' && (language === 'ar' ? 'اختر المستوى' : 'Select Level')}
                          </span>
                        </div>
                        <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setRenewalLevelSelectorState(null)}>✕</Button>
                      </div>
                      {renewalLevelSelectorState.step === 'activity' && (
                        <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                          {MAIN_ACTIVITIES_FOR_LEVELS.map(activity => {
                            const activityLevels = renewalPickerGrouped[activity.id] || {};
                            const timeCount = Object.keys(activityLevels).length;
                            if (timeCount === 0) return null;
                            return (
                              <button key={activity.id} type="button" className={`w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors ${activity.color} bg-opacity-10`}
                                onClick={() => setRenewalLevelSelectorState({ ...renewalLevelSelectorState, step: 'time', selectedActivity: activity.id })}>
                                <div className="flex items-center gap-2"><span className="text-xl">{activity.icon}</span><span className="font-medium">{language === 'ar' ? activity.name_ar : activity.name_en}</span></div>
                                <div className="flex items-center gap-1 text-gray-500"><span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span><span>{language === 'ar' ? '←' : '→'}</span></div>
                              </button>
                            );
                          })}
                          {Object.keys(renewalPickerGrouped).filter(k => k !== 'other' && !MAIN_ACTIVITIES_FOR_LEVELS.some(a => a.id === k)).sort((a, b) => a.localeCompare(b, 'ar')).map(customKey => {
                            const timeCount = Object.keys(renewalPickerGrouped[customKey] || {}).length;
                            if (timeCount === 0) return null;
                            return (
                              <button key={customKey} type="button" className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors bg-purple-500 bg-opacity-10"
                                onClick={() => setRenewalLevelSelectorState({ ...renewalLevelSelectorState, step: 'time', selectedActivity: customKey })}>
                                <div className="flex items-center gap-2"><span className="text-xl">🎽</span><span className="font-medium">{customKey}</span></div>
                                <div className="flex items-center gap-1 text-gray-500"><span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span><span>{language === 'ar' ? '←' : '→'}</span></div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {renewalLevelSelectorState.step === 'time' && (
                        <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                          {Object.entries(renewalPickerGrouped[renewalLevelSelectorState.selectedActivity] || {}).filter(([ts]) => sameScheduledTime(ts, renewalForm.training_time)).sort(([a], [b]) => (parseInt(hourFromTime(a)) || 0) - (parseInt(hourFromTime(b)) || 0)).map(([timeSlot, timeLevels]) => {
                            const totalMembers = timeLevels.reduce((sum, l) => sum + countLevelMembersForForm(l, renewalForm.training_days || [], renewalForm.start_date || ''), 0);
                            const totalCapacity = timeLevels.reduce((sum, l) => sum + (l.capacity || 10), 0);
                            return (
                              <button key={timeSlot} type="button" className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-blue-50 transition-colors border"
                                onClick={() => setRenewalLevelSelectorState({ ...renewalLevelSelectorState, step: 'level', selectedTime: timeSlot })}>
                                <div className="flex items-center gap-2"><span className="text-lg">🕐</span><span className="font-medium text-sm">{timeSlot}</span></div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-gray-500">{timeLevels.length} {language === 'ar' ? 'مستويات' : 'levels'} • {totalMembers}/{totalCapacity}</span>
                                  <span className="text-gray-400">{language === 'ar' ? '←' : '→'}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {renewalLevelSelectorState.step === 'level' && (
                        <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                          {(renewalPickerGrouped[renewalLevelSelectorState.selectedActivity]?.[renewalLevelSelectorState.selectedTime] || [])
                            .sort((a, b) => a.level_number - b.level_number)
                            .map(level => {
                              const memberCount = countLevelMembersForForm(level, renewalForm.training_days || [], renewalForm.start_date || '');
                              const maxCapacity = level.capacity || 10;
                              const isFull = memberCount >= maxCapacity;
                              const fillPercent = Math.round((memberCount / maxCapacity) * 100);
                              const levelCoach = level.coach_id ? (coaches || []).find(c => c.id === level.coach_id) : null;
                              const coachName = levelCoach ? (levelCoach.name_ar || levelCoach.name) : null;
                              return (
                                <button key={level.id} type="button"
                                  className={`w-full p-2 rounded-lg transition-colors border ${isFull ? 'bg-red-50 border-red-200 hover:bg-red-100' : 'hover:bg-green-50 border-gray-200'}`}
                                  onClick={() => { setRenewalForm({...renewalForm, level_id: level.id}); setRenewalLevelSelectorState(null); }}>
                                  <div className="flex items-center justify-between mb-1">
                                    <span className={`font-bold ${isFull ? 'text-red-600' : 'text-gray-800'}`}>
                                      {level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`)}
                                    </span>
                                    <span className={`text-sm ${isFull ? 'text-red-600' : 'text-gray-600'}`}>{memberCount}/{maxCapacity} {isFull && '⚠️'}</span>
                                  </div>
                                  {(level.time_slot || level.schedule || renewalLevelSelectorState.selectedTime) && (
                                    <div className="text-xs font-bold text-amber-700 mb-1 text-right flex items-center justify-end gap-1">
                                      <span>🕐</span><span>{level.time_slot || level.schedule || renewalLevelSelectorState.selectedTime}</span>
                                    </div>
                                  )}
                                  {coachName && (
                                    <div className="text-xs text-blue-600 mb-1 text-right">
                                      👤 {language === 'ar' ? 'المدرب: ' : 'Coach: '}{coachName}
                                    </div>
                                  )}
                                  <div className="w-full bg-gray-200 rounded-full h-1.5">
                                    <div className={`h-1.5 rounded-full ${isFull ? 'bg-red-500' : 'bg-green-500'}`} style={{ width: `${Math.min(fillPercent, 100)}%` }} />
                                  </div>
                                </button>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'الرسوم' : 'Fee'} ({t('sar')})</Label>
                  <Input
                    type="number"
                    value={renewalForm.fee}
                    onChange={(e) => {
                      setRenewalForm({...renewalForm, fee: parseFloat(e.target.value) || 0});
                      if (renewalAppliedCoupon) clearRenewalCoupon();
                    }}
                    data-testid="renewal-fee"
                  />
                </div>

                <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg space-y-1">
                  <Label className="text-purple-700">{language === 'ar' ? 'كود الخصم (اختياري)' : 'Discount Coupon (optional)'}</Label>
                  {renewalAppliedCoupon ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-purple-800 font-semibold">
                        {renewalAppliedCoupon.code} — {renewalCouponDiscount.toFixed(2)} {t('sar')} {language === 'ar' ? 'خصم' : 'off'}
                      </span>
                      <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:text-red-700 h-7 px-2"
                        onClick={() => { clearRenewalCoupon(); setRenewalCouponCode(''); }}>
                        {language === 'ar' ? 'إزالة' : 'Remove'}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Input
                        value={renewalCouponCode}
                        onChange={(e) => setRenewalCouponCode(e.target.value.toUpperCase())}
                        placeholder={language === 'ar' ? 'أدخل كود الخصم...' : 'Enter coupon code...'}
                        className="flex-1"
                        data-testid="renewal-coupon-input"
                      />
                      <Button type="button" variant="outline" onClick={validateRenewalCoupon}
                        disabled={!renewalCouponCode.trim() || renewalValidatingCoupon}
                        className="border-purple-400 text-purple-700 hover:bg-purple-100"
                        data-testid="renewal-apply-coupon-btn">
                        {renewalValidatingCoupon ? <Loader2 className="w-4 h-4 animate-spin" /> : (language === 'ar' ? 'تطبيق' : 'Apply')}
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'طريقة الدفع' : 'Payment Method'}</Label>
                  <Select 
                    value={renewalForm.payment_method} 
                    onValueChange={(value) => setRenewalForm({...renewalForm, payment_method: value})}
                  >
                    <SelectTrigger data-testid="renewal-payment-method">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">{language === 'ar' ? 'نقداً' : 'Cash'}</SelectItem>
                      <SelectItem value="card">{language === 'ar' ? 'بطاقة' : 'Card'}</SelectItem>
                      <SelectItem value="transfer">{language === 'ar' ? 'تحويل بنكي' : 'Transfer'}</SelectItem>
                      <SelectItem value="tabby">Tabby</SelectItem>
                      <SelectItem value="tamara">Tamara</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>{language === 'ar' ? 'ملاحظات' : 'Notes'}</Label>
                  <Textarea
                    value={renewalForm.notes}
                    onChange={(e) => setRenewalForm({...renewalForm, notes: e.target.value})}
                    placeholder={language === 'ar' ? 'ملاحظات اختيارية...' : 'Optional notes...'}
                    data-testid="renewal-notes"
                  />
                </div>

                {/* Total calculation */}
                <div className="p-4 bg-primary/5 rounded-lg border border-primary/20">
                  <div className="flex justify-between text-sm mb-1">
                    <span>{language === 'ar' ? 'المبلغ' : 'Amount'}</span>
                    <span>{renewalForm.fee} {t('sar')}</span>
                  </div>
                  <div className="flex justify-between text-sm mb-1">
                    <span>{language === 'ar' ? 'الضريبة (15%)' : 'VAT (15%)'}</span>
                    <span>{(renewalForm.fee * 0.15).toFixed(2)} {t('sar')}</span>
                  </div>
                  {renewalCouponDiscount > 0 && (
                    <div className="flex justify-between text-sm mb-1 text-purple-700">
                      <span>{language === 'ar' ? `خصم الكوبون (${renewalAppliedCoupon?.code})` : `Coupon (${renewalAppliedCoupon?.code})`}</span>
                      <span>- {renewalCouponDiscount.toFixed(2)} {t('sar')}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-lg border-t pt-2 mt-2">
                    <span>{language === 'ar' ? 'الإجمالي' : 'Total'}</span>
                    <span className="text-primary">{Math.max(renewalForm.fee * 1.15 - (renewalCouponDiscount || 0), 0).toFixed(2)} {t('sar')}</span>
                  </div>
                </div>
              </div>
            )}
            
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsRenewalDialogOpen(false)}>
                {t('cancel')}
              </Button>
              <Button onClick={handleRenewal} disabled={saving} data-testid="confirm-renewal-btn">
                {saving && <Loader2 className="w-4 h-4 me-2 animate-spin" />}
                {language === 'ar' ? 'تأكيد التجديد وإنشاء فاتورة' : 'Confirm Renewal & Create Invoice'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Add Activity Dialog */}
        <Dialog open={isActivityDialogOpen} onOpenChange={(open) => {
          setIsActivityDialogOpen(open);
          if (!open) {
            setMemberLevelSelectorState(null);
            setActivityForm({
              activity_id: '', start_date: '', end_date: '', fee: '',
              status: 'active', coach_id: '', training_days: [],
              training_time: '', day_times: {}, level_id: '', schedule: ''
            });
          }
        }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('add_activity')}</DialogTitle>
            </DialogHeader>
            
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>{t('activity_name')}</Label>
                <Select 
                  value={activityForm.activity_id} 
                  onValueChange={(value) => {
                    const activity = activities.find(a => a.id === value);
                    setActivityForm({
                      ...activityForm, 
                      activity_id: value,
                      fee: activity?.monthly_fee?.toString() || ''
                    });
                  }}
                >
                  <SelectTrigger data-testid="select-activity">
                    <SelectValue placeholder={t('activity_name')} />
                  </SelectTrigger>
                  <SelectContent>
                    {scopeActivitiesToBranch(activities, selectedMember?.branch_id || activityPickerBranch).map(activity => (
                      <SelectItem key={activity.id} value={activity.id}>
                        {language === 'ar' ? activity.name_ar : activity.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>{t('start_date')}</Label>
                  <Input
                    type="date"
                    value={activityForm.start_date}
                    onChange={(e) => setActivityForm({...activityForm, start_date: e.target.value})}
                    data-testid="activity-start-date"
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t('end_date')}</Label>
                  <Input
                    type="date"
                    value={activityForm.end_date}
                    onChange={(e) => setActivityForm({...activityForm, end_date: e.target.value})}
                    data-testid="activity-end-date"
                  />
                </div>
              </div>
              
              {/* Training schedule: days + per-day times */}
              <ScheduleDaysTimeEditor
                value={activityForm}
                onChange={(patch) => setActivityForm({ ...activityForm, ...patch })}
                language={language}
              />

              {/* Level Selection - Cascading */}
              <div className="space-y-2">
                <Label className="text-xs">{language === 'ar' ? 'المستوى' : 'Level'}</Label>
                {!memberLevelSelectorState ? (
                  <div>
                    {activityForm.level_id ? (
                      <div className="flex items-center justify-between p-2 border rounded-lg bg-gray-50">
                        <span className="text-sm">
                          {(() => {
                            const level = levels.find(l => l.id === activityForm.level_id);
                            if (!level) return '';
                            const label = level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`);
                            return level.activity_name ? `${label} - ${level.activity_name}` : label;
                          })()}
                        </span>
                        <div className="flex gap-1">
                          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })}>
                            {language === 'ar' ? 'تغيير' : 'Change'}
                          </Button>
                          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-red-500" onClick={() => setActivityForm({...activityForm, level_id: ''})}>
                            ✕
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button 
                        type="button" 
                        variant="outline" 
                        className="w-full h-9 text-sm justify-start gap-2"
                        onClick={() => setMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' })}
                      >
                        <span>🎯</span>
                        {language === 'ar' ? 'اختر المستوى' : 'Select Level'}
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
                    <div className="flex items-center justify-between p-2 bg-gray-100 border-b">
                      <div className="flex items-center gap-2">
                        {memberLevelSelectorState.step !== 'activity' && (
                          <Button type="button" variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => {
                            if (memberLevelSelectorState.step === 'level') {
                              setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'time', selectedTime: '' });
                            } else if (memberLevelSelectorState.step === 'time') {
                              setMemberLevelSelectorState({ step: 'activity', selectedActivity: '', selectedTime: '' });
                            }
                          }}>
                            {language === 'ar' ? '→' : '←'}
                          </Button>
                        )}
                        <span className="text-xs font-medium text-gray-600">
                          {memberLevelSelectorState.step === 'activity' && (language === 'ar' ? 'اختر النشاط' : 'Select Activity')}
                          {memberLevelSelectorState.step === 'time' && (language === 'ar' ? 'اختر الساعة' : 'Select Time')}
                          {memberLevelSelectorState.step === 'level' && (language === 'ar' ? 'اختر المستوى' : 'Select Level')}
                        </span>
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setMemberLevelSelectorState(null)}>
                        ✕
                      </Button>
                    </div>

                    {memberLevelSelectorState.step === 'activity' && (
                      <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                        {MAIN_ACTIVITIES_FOR_LEVELS.map(activity => {
                          const activityLevels = addPickerGrouped[activity.id] || {};
                          const timeCount = Object.keys(activityLevels).length;
                          if (timeCount === 0) return null;
                          return (
                            <button
                              key={activity.id}
                              type="button"
                              className={`w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors ${activity.color} bg-opacity-10`}
                              onClick={() => setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'time', selectedActivity: activity.id })}
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-xl">{activity.icon}</span>
                                <span className="font-medium">{language === 'ar' ? activity.name_ar : activity.name_en}</span>
                              </div>
                              <div className="flex items-center gap-1 text-gray-500">
                                <span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span>
                                <span>{language === 'ar' ? '←' : '→'}</span>
                              </div>
                            </button>
                          );
                        })}
                        {Object.keys(addPickerGrouped).filter(k => k !== 'other' && !MAIN_ACTIVITIES_FOR_LEVELS.some(a => a.id === k)).sort((a, b) => a.localeCompare(b, 'ar')).map(customKey => {
                          const timeCount = Object.keys(addPickerGrouped[customKey] || {}).length;
                          if (timeCount === 0) return null;
                          return (
                            <button key={customKey} type="button" className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-100 transition-colors bg-purple-500 bg-opacity-10"
                              onClick={() => setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'time', selectedActivity: customKey })}>
                              <div className="flex items-center gap-2"><span className="text-xl">🎽</span><span className="font-medium">{customKey}</span></div>
                              <div className="flex items-center gap-1 text-gray-500"><span className="text-xs">{timeCount} {language === 'ar' ? 'أوقات' : 'times'}</span><span>{language === 'ar' ? '←' : '→'}</span></div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {memberLevelSelectorState.step === 'time' && (
                      <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                        {Object.entries(addPickerGrouped[memberLevelSelectorState.selectedActivity] || {}).filter(([ts]) => sameScheduledTime(ts, activityForm.training_time)).sort(([a], [b]) => (parseInt(hourFromTime(a)) || 0) - (parseInt(hourFromTime(b)) || 0)).map(([timeSlot, timeLevels]) => {
                          const totalMembers = timeLevels.reduce((sum, l) => sum + countLevelMembersForForm(l, activityForm.training_days || [], activityForm.start_date || ''), 0);
                          const totalCapacity = timeLevels.reduce((sum, l) => sum + (l.capacity || 10), 0);
                          return (
                            <button
                              key={timeSlot}
                              type="button"
                              className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-blue-50 transition-colors border"
                              onClick={() => setMemberLevelSelectorState({ ...memberLevelSelectorState, step: 'level', selectedTime: timeSlot })}
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-lg">🕐</span>
                                <span className="font-medium text-sm">{timeSlot}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-500">
                                  {timeLevels.length} {language === 'ar' ? 'مستويات' : 'levels'} • {totalMembers}/{totalCapacity}
                                </span>
                                <span className="text-gray-400">{language === 'ar' ? '←' : '→'}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {memberLevelSelectorState.step === 'level' && (
                      <div className="p-2 space-y-1 max-h-48 overflow-y-auto">
                        {(addPickerGrouped[memberLevelSelectorState.selectedActivity]?.[memberLevelSelectorState.selectedTime] || [])
                          .sort((a, b) => a.level_number - b.level_number)
                          .map(level => {
                            const memberCount = countLevelMembersForForm(level, activityForm.training_days || [], activityForm.start_date || '');
                            const maxCapacity = level.capacity || 10;
                            const isFull = memberCount >= maxCapacity;
                            const fillPercent = Math.round((memberCount / maxCapacity) * 100);
                            const levelCoach = level.coach_id ? (coaches || []).find(c => c.id === level.coach_id) : null;
                            const coachName = levelCoach ? (levelCoach.name_ar || levelCoach.name) : null;
                            return (
                              <button
                                key={level.id}
                                type="button"
                                className={`w-full p-2 rounded-lg transition-colors border ${isFull ? 'bg-red-50 border-red-200 hover:bg-red-100' : 'hover:bg-green-50 border-gray-200'}`}
                                onClick={() => {
                                  setActivityForm({...activityForm, level_id: level.id});
                                  setMemberLevelSelectorState(null);
                                }}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <span className={`font-bold ${isFull ? 'text-red-600' : 'text-gray-800'}`}>
                                    {level.display_name || (level.custom_name ? level.custom_name : `${language === 'ar' ? 'المستوى' : 'Level'} ${level.level_number}`)}
                                  </span>
                                  <span className={`text-sm ${isFull ? 'text-red-600' : 'text-gray-600'}`}>
                                    {memberCount}/{maxCapacity} {isFull && '⚠️'}
                                  </span>
                                </div>
                                {(level.time_slot || level.schedule || memberLevelSelectorState.selectedTime) && (
                                  <div className="text-xs font-bold text-amber-700 mb-1 text-right flex items-center justify-end gap-1">
                                    <span>🕐</span><span>{level.time_slot || level.schedule || memberLevelSelectorState.selectedTime}</span>
                                  </div>
                                )}
                                {coachName && (
                                  <div className="text-xs text-blue-600 mb-1 text-right">
                                    👤 {language === 'ar' ? 'المدرب: ' : 'Coach: '}{coachName}
                                  </div>
                                )}
                                <div className="w-full bg-gray-200 rounded-full h-1.5">
                                  <div 
                                    className={`h-1.5 rounded-full ${isFull ? 'bg-red-500' : 'bg-green-500'}`}
                                    style={{ width: `${Math.min(fillPercent, 100)}%` }}
                                  />
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label>{t('monthly_fee')} ({t('sar')})</Label>
                <Input
                  type="number"
                  value={activityForm.fee}
                  onChange={(e) => setActivityForm({...activityForm, fee: e.target.value})}
                  data-testid="activity-fee"
                />
              </div>
              
              <div className="space-y-2">
                <Label>{t('coaches')}</Label>
                <Select 
                  value={activityForm.coach_id} 
                  onValueChange={(value) => setActivityForm({...activityForm, coach_id: value})}
                >
                  <SelectTrigger data-testid="select-coach">
                    <SelectValue placeholder={t('coaches')} />
                  </SelectTrigger>
                  <SelectContent>
                    {coaches.map(coach => (
                      <SelectItem key={coach.id} value={coach.id}>
                        {language === 'ar' ? coach.name_ar : coach.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            <DialogFooter>
              <Button variant="outline" onClick={() => { setIsActivityDialogOpen(false); setMemberLevelSelectorState(null); }}>
                {t('cancel')}
              </Button>
              <Button onClick={handleAddActivity} disabled={saving} data-testid="save-activity-btn">
                {saving && <Loader2 className="w-4 h-4 me-2 animate-spin" />}
                {t('save')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Member Card Dialog */}
        <Dialog open={isMemberCardDialogOpen} onOpenChange={setIsMemberCardDialogOpen}>
          <DialogContent className="max-w-4xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-primary" />
                {language === 'ar' ? 'بطاقة العضوية' : 'Member Card'}
              </DialogTitle>
            </DialogHeader>
            
            {memberCardData && (
              <div className="space-y-4">
                <div className="flex flex-nowrap gap-3 justify-center items-stretch p-4 bg-gray-100 rounded-lg overflow-x-auto">
                  {/* Member Card - Orange/Amber theme like MemberCardPage */}
                  <div className="w-[300px] shrink-0 rounded-xl overflow-hidden shadow-lg bg-white">
                    {/* Header - Orange gradient */}
                    <div className="bg-gradient-to-r from-orange-500 to-amber-500 p-3 text-white">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-base font-bold">شركة اداء الابطال العالمية للرياضة</h3>
                          <p className="text-orange-100 text-xs">Global Champions Sports Performance</p>
                        </div>
                        <div className="text-3xl">🏆</div>
                      </div>
                    </div>
                    
                    {/* Body */}
                    <div className="p-4 flex gap-4">
                      {/* QR Code with Dates */}
                      <div className="flex flex-col items-center shrink-0">
                        <div className="bg-white p-2 rounded-lg shadow-inner border-2 border-orange-100">
                          <img 
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=100x100&data=${encodeURIComponent(memberCardData.member_code ?? memberCardData.id ?? '')}`}
                            alt="QR"
                            className="w-24 h-24"
                          />
                        </div>
                        {/* Dates under QR */}
                        {memberCardData.activities?.[0] && (
                          <div className="text-center mt-2 text-xs">
                            <p className="text-gray-600">
                              <span className="font-bold">من:</span> {memberCardData.activities[0].start_date || '----'}
                            </p>
                            <p className="text-gray-600">
                              <span className="font-bold">إلى:</span> {memberCardData.activities[0].end_date || '----'}
                            </p>
                            {memberCardData.activities[0].schedule && (
                              <p className="text-orange-600 bg-orange-50 rounded px-2 py-1 mt-1 text-[10px]">
                                📅 {memberCardData.activities[0].schedule}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      
                      {/* Info */}
                      <div className="flex-1">
                        <p className="text-xs text-gray-500 mb-1">{language === 'ar' ? 'الاسم' : 'Name'}</p>
                        <p className="font-bold text-gray-800 text-lg mb-2">{(memberCardData.name_ar || memberCardData.name || '').split('+').map((n, i) => <span key={i}>{i > 0 && <br/>}{n.trim()}</span>)}</p>
                        
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs text-gray-500">{language === 'ar' ? 'رقم العضوية:' : 'ID:'}</span>
                          <span className="font-bold text-orange-600 text-lg">{memberCardData.member_code || '---'}</span>
                        </div>
                        
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-xs text-gray-500">{language === 'ar' ? 'الجوال:' : 'Phone:'}</span>
                          <span className="text-sm" dir="ltr">{memberCardData.phone || '-'}</span>
                        </div>

                        {(memberCardData.guardian_name_ar || memberCardData.guardian_name) && (
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-xs text-gray-500">ولي الأمر:</span>
                            <span className="text-sm font-medium text-gray-700">{memberCardData.guardian_name_ar || memberCardData.guardian_name}</span>
                          </div>
                        )}
                        
                        {/* Activities */}
                        {memberCardData.activities?.length > 0 && (
                          <div className="border-t border-dashed pt-2">
                            <p className="text-xs text-gray-500 mb-1">{language === 'ar' ? 'الأنشطة المسجلة' : 'Activities'}</p>
                            {memberCardData.activities.slice(0, 2).map((act, idx) => (
                              <div 
                                key={idx} 
                                className={`text-xs px-2 py-1 rounded mb-1 ${
                                  act.status === 'active' 
                                    ? 'bg-green-100 border-r-2 border-green-500' 
                                    : 'bg-red-100 border-r-2 border-red-500'
                                }`}
                              >
                                <span className="font-medium">{act.status === 'active' ? '✓' : '✗'} {act.activity_name}</span>
                                <span className={`float-left font-bold ${act.status === 'active' ? 'text-green-600' : 'text-red-600'}`}>
                                  {act.status === 'active' ? 'ساري' : 'منتهي'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    
                    {/* Footer - Terms */}
                    <div className="bg-gray-50 px-4 py-2 border-t border-dashed text-[10px] text-gray-600">
                      <p className="font-bold text-gray-700 mb-1">شروط وأحكام:</p>
                      <p>• الاشتراك محدد البداية والنهاية ولا يتم تعويض حصص غياب المشترك</p>
                      <p>• المبلغ المدفوع لا يسترد بعد مرور أسبوع من الاشتراك</p>
                    </div>
                  </div>
                  
                  {/* Logo Card */}
                  <div className="w-[300px] shrink-0 h-auto rounded-xl overflow-hidden shadow-lg bg-white flex flex-col items-center justify-center p-4 gap-2">
                    <img src="/images/academy-logo.png" alt="شعار الأكاديمية" className="max-w-[92%] max-h-[78%] object-contain" />
                    <p className="text-sm font-semibold text-gray-700">📞 {memberCardData?.branch_phone || ''}</p>
                    <div className="text-center text-xs text-red-600 font-bold bg-red-50 border border-red-300 rounded px-3 py-2">
                      ⚠️ في حال فقدان كرت العضوية،<br/>يتم إصدار كرت جديد برسوم 10 ر.س
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 p-4 bg-gray-50 rounded-lg text-sm">
                  <div>
                    <span className="text-gray-500">{language === 'ar' ? 'الاسم:' : 'Name:'}</span>
                    <span className="font-medium ms-2">{memberCardData.name_ar || memberCardData.name}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">{language === 'ar' ? 'رقم العضوية:' : 'Member ID:'}</span>
                    <span className="font-bold text-primary ms-2">{memberCardData.member_code}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">{language === 'ar' ? 'الجوال:' : 'Phone:'}</span>
                    <span className="font-medium ms-2" dir="ltr">{memberCardData.phone}</span>
                  </div>
                  {(memberCardData.guardian_name_ar || memberCardData.guardian_name) && (
                    <div>
                      <span className="text-gray-500">ولي الأمر:</span>
                      <span className="font-medium ms-2">{memberCardData.guardian_name_ar || memberCardData.guardian_name}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-gray-500">{language === 'ar' ? 'الأنشطة:' : 'Activities:'}</span>
                    <span className="font-medium ms-2">{memberCardData.activities?.length || 0}</span>
                  </div>
                </div>
              </div>
            )}
            
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setIsMemberCardDialogOpen(false)}>
                {language === 'ar' ? 'إغلاق' : 'Close'}
              </Button>
              <Button onClick={printMemberCard} className="gap-2 bg-orange-500 hover:bg-orange-600">
                <Printer className="w-4 h-4" />
                {language === 'ar' ? 'طباعة البطاقة' : 'Print Card'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <ScheduleChangeReviewDialog
          review={scheduleChangeReview}
          busy={editActivitySaving}
          language={language}
          onCancel={() => setScheduleChangeReview(null)}
          onConfirm={confirmScheduleChange}
        />
        {sessionTransferActivity && selectedMember && (
          <SessionTransferDialog member={selectedMember} activity={sessionTransferActivity} language={language}
            onClose={() => setSessionTransferActivity(null)} onComplete={async () => {
              setSessionTransferActivity(null);
              const updated = await membersAPI.getById(selectedMember.id);
              setSelectedMember(updated.data);
              setMembers(prev => prev.map(m => m.id === selectedMember.id ? { ...m, ...updated.data } : m));
              const [transfersResult, quotaResult] = await Promise.allSettled([
                membersAPI.getSessionTransfers(selectedMember.id),
                attendanceAPI.getSessionQuota(selectedMember.id, undefined, true),
              ]);
              if (activeViewMemberIdRef.current !== selectedMember.id) return;
              if (transfersResult.status === 'fulfilled') {
                setMemberSessionTransfers(Array.isArray(transfersResult.value.data) ? transfersResult.value.data : []);
                setMemberTransfersError(false);
              } else setMemberTransfersError(true);
              if (quotaResult.status === 'fulfilled') {
                setMemberSessionQuota(Array.isArray(quotaResult.value.data) ? quotaResult.value.data : []);
              }
            }} />
        )}
      </div>
    </Layout>
  );
};

export default MembersPage;
