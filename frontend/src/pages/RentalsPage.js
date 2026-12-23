import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { Layout } from '../components/Layout';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Badge } from '../components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../components/ui/dialog';
import { Textarea } from '../components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { rentalsAPI, branchesAPI } from '../services/api';
import { toast } from 'sonner';
import {
  KeyRound, Plus, Trash2, CalendarDays, Users, Wallet, Printer, Ban, Loader2, Download, AlertTriangle, BarChart3, Pencil
} from 'lucide-react';

const WEEKDAYS = [
  { key: 'saturday', ar: 'السبت', en: 'Sat' },
  { key: 'sunday', ar: 'الأحد', en: 'Sun' },
  { key: 'monday', ar: 'الاثنين', en: 'Mon' },
  { key: 'tuesday', ar: 'الثلاثاء', en: 'Tue' },
  { key: 'wednesday', ar: 'الأربعاء', en: 'Wed' },
  { key: 'thursday', ar: 'الخميس', en: 'Thu' },
  { key: 'friday', ar: 'الجمعة', en: 'Fri' },
];
const WEEKDAY_AR = Object.fromEntries(WEEKDAYS.map(w => [w.key, w.ar]));

const PAYMENT_METHODS = [
  { value: 'cash', ar: 'نقداً', en: 'Cash' },
  { value: 'transfer', ar: 'تحويل بنكي', en: 'Transfer' },
  { value: 'card', ar: 'شبكة/بطاقة', en: 'Card' },
];

const hourLabel = (h, ar = true) => {
  if (h === null || h === undefined) return '';
  const hour = Math.floor(Number(h));
  const minute = Math.round((Number(h) - hour) * 60);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour < 12 ? (ar ? 'ص' : 'AM') : (ar ? 'م' : 'PM');
  return `${h12}:${String(minute).padStart(2, '0')} ${suffix}`;
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const localDateStr = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const todayStr = () => localDateStr();
const monthStr = () => todayStr().slice(0, 7);
const monthEndStr = () => { const now = new Date(); return localDateStr(new Date(now.getFullYear(), now.getMonth() + 1, 0)); };
const weekStartOf = (date) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - (d.getDay() + 1) % 7);
  return localDateStr(d);
};
const addDays = (date, count) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + count);
  return localDateStr(d);
};
const bookingUsesLane = (booking, lane) => !booking.lane_number || (booking.lane_numbers?.length
  ? booking.lane_numbers.includes(lane)
  : booking.orientation === 'width' || Number(booking.lane_number) === lane);
const DEFAULT_SLOT_HOURS = Array.from({ length: 14 }, (_, index) => index + 8);
const ALL_HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const weekdayOf = date => WEEKDAYS[(new Date(`${date}T12:00:00`).getDay() + 1) % 7].key;

export default function RentalsPage() {
  const { language } = useLanguage();
  const { isAdmin, selectedBranchId } = useAuth();
  const ar = language === 'ar';
  const t = (a, e) => (ar ? a : e);
  const activeBranchId = selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : '';

  const [tab, setTab] = useState('bookings');
  const [weekStart, setWeekStart] = useState(() => weekStartOf(todayStr()));
  const [boardDate, setBoardDate] = useState(todayStr);
  const [boardLane, setBoardLane] = useState('all');
  const boardScrollRef = useRef(null);
  const boardDrag = useRef(null);
  const boardWasDragged = useRef(false);
  const [boardDragging, setBoardDragging] = useState(false);
  const [draggedBooking, setDraggedBooking] = useState(null);
  const [bookingDropTarget, setBookingDropTarget] = useState(null);
  useEffect(() => {
    const stopDrag = () => {
      if (!boardDrag.current) return;
      boardDrag.current = null;
      setBoardDragging(false);
      window.setTimeout(() => { boardWasDragged.current = false; }, 200);
    };
    const moveBoard = event => {
      const start = boardDrag.current;
      const scroller = boardScrollRef.current;
      if (!start || !scroller || event.pointerId !== start.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!boardWasDragged.current && Math.hypot(dx, dy) < 5) return;
      if (!boardWasDragged.current) { boardWasDragged.current = true; setBoardDragging(true); }
      const rtl = window.getComputedStyle(scroller).direction === 'rtl';
      // At the edge, allow the first drag in either direction to enter the board.
      if (start.horizontalSign == null && dx !== 0) {
        const natural = rtl ? 1 : -1;
        const next = start.left + natural * dx;
        const max = scroller.scrollWidth - scroller.clientWidth;
        const minLeft = rtl ? -max : 0;
        const maxLeft = rtl ? 0 : max;
        start.horizontalSign = next < minLeft || next > maxLeft ? -natural : natural;
      }
      if (start.verticalSign == null && dy !== 0) {
        const next = start.top - dy;
        const max = scroller.scrollHeight - scroller.clientHeight;
        start.verticalSign = next < 0 || next > max ? 1 : -1;
      }
      scroller.scrollLeft = start.left + (start.horizontalSign || 0) * dx;
      scroller.scrollTop = start.top + (start.verticalSign || 0) * dy;
      event.preventDefault();
    };
    window.addEventListener('pointermove', moveBoard, { passive: false });
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointermove', moveBoard);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, []);
  const [slotLanes, setSlotLanes] = useState([1]);
  const [laneSlots, setLaneSlots] = useState([]);
  const [showSlotEditor, setShowSlotEditor] = useState(false);
  const [draftHours, setDraftHours] = useState(DEFAULT_SLOT_HOURS);
  const [savingSlots, setSavingSlots] = useState(false);
  const [boardBranchChoice, setBoardBranchChoice] = useState('');
  const boardBranchId = activeBranchId || boardBranchChoice;
  const [weeklyBookings, setWeeklyBookings] = useState([]);
  const visibleLanes = boardLane === 'all' ? [1, 2, 3, 4, 5] : [Number(boardLane)];
  const dayBookings = weeklyBookings.filter(b => b.date === boardDate && b.status !== 'cancelled' && visibleLanes.some(lane => bookingUsesLane(b, lane)));
  const boardWeekday = weekdayOf(boardDate);
  const configuredHours = (lane, weekday) => laneSlots.find(slot => slot.lane_number === lane && slot.weekday === weekday)?.hours;
  const displayHours = (lane, weekday) => configuredHours(lane, weekday) || DEFAULT_SLOT_HOURS;
  const boardHours = [...new Set([...visibleLanes.flatMap(lane => displayHours(lane, boardWeekday)), ...dayBookings.map(b => Number(b.start_hour))])].filter(Number.isInteger).sort((a, b) => a - b);
  const printLaneBoard = () => {
    const printWindow = window.open('', '_blank', 'width=1100,height=800');
    if (!printWindow) return toast.error(t('اسمح بفتح نافذة الطباعة', 'Allow the print window to open'));
    const branch = branches.find(item => item.id === boardBranchId);
    const branchName = ar ? (branch?.name_ar || branch?.name || '') : (branch?.name || branch?.name_ar || '');
    const cells = boardHours.map(hour => `<tr><th>${escapeHtml(hourLabel(hour, ar))}</th>${visibleLanes.map(lane => {
      const rows = dayBookings.filter(b => Number(b.start_hour) === hour && bookingUsesLane(b, lane));
      const content = rows.length ? rows.map(b => `<div class="booking"><strong>${escapeHtml(b.coach_name || t('مدرب غير محدد', 'Unnamed coach'))}</strong><br>${escapeHtml(hourLabel(Number(b.start_hour), ar))} – ${escapeHtml(hourLabel(Number(b.start_hour) + Number(b.duration_hours || 1), ar))}<br>${escapeHtml(b.orientation === 'width' ? t('عرض', 'Width') : t('طول', 'Length'))}${b.persons_count ? ` · ${escapeHtml(b.persons_count)} ${escapeHtml(t('أطفال', 'children'))}` : ''}</div>`).join('') : (displayHours(lane, boardWeekday).includes(hour) ? '' : '—');
      return `<td>${content}</td>`;
    }).join('')}</tr>`).join('');
    printWindow.document.write(`<!DOCTYPE html><html dir="${ar ? 'rtl' : 'ltr'}" lang="${ar ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(t('جدول الحارات', 'Lane timetable'))} ${escapeHtml(boardDate)}</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,sans-serif;color:#14213d}h1{font-size:20px;margin:0 0 8px}.meta{font-size:13px;margin-bottom:14px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #aab7ca;padding:6px;vertical-align:top;font-size:12px}thead th{background:#eaf2ff}tbody th{width:75px;white-space:nowrap;background:#f4f7fb}.booking{background:#eaf2ff;border:1px solid #b8d4fa;border-radius:4px;padding:5px;margin-bottom:4px;line-height:1.5;break-inside:avoid}tr{break-inside:avoid}</style></head><body><h1>${escapeHtml(t('جدول الحارات اليومي', 'Daily lane timetable'))}</h1><div class="meta">${escapeHtml(branchName)} · ${escapeHtml(ar ? WEEKDAY_AR[boardWeekday] : boardWeekday)} · ${escapeHtml(boardDate)}</div><table><thead><tr><th>${escapeHtml(t('الوقت', 'Time'))}</th>${visibleLanes.map(lane => `<th>${escapeHtml(t(`حارة ${lane}`, `Lane ${lane}`))}</th>`).join('')}</tr></thead><tbody>${cells}</tbody></table><script>window.onload=function(){window.print();}</script></body></html>`);
    printWindow.document.close();
  };
  const [coaches, setCoaches] = useState([]);
  const [detailCoach, setDetailCoach] = useState(null);
  const [coachBookings, setCoachBookings] = useState([]);
  const [coachBookingsLoading, setCoachBookingsLoading] = useState(false);
  const [bookings, setBookings] = useState([]);
  const [bookingLoadError, setBookingLoadError] = useState(false);
  const [payments, setPayments] = useState([]);
  const [report, setReport] = useState(null);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterCoach, setFilterCoach] = useState('all');
  const [filterPay, setFilterPay] = useState('all');
  const [reportMonth, setReportMonth] = useState(monthStr());

  // Booking dialog
  const [showBooking, setShowBooking] = useState(false);
  const [extensionSource, setExtensionSource] = useState(null);
  const emptyBooking = {
    coach_id: '', branch_id: '', recurring: false, date: todayStr(),
    start_date: todayStr(), end_date: '', days: [], start_hour: 17,
    lane_number: 1, orientation: 'length', lane_numbers: [1],
    duration_hours: 1, pricing_mode: 'fixed', fixed_amount: '', hourly_rate: '', persons_count: '', person_rate: '', notes: '',
    day_persons: {}, day_hours: {}, day_durations: {},
  };
  const [bk, setBk] = useState({ ...emptyBooking });
  const bookingBranchId = bk.branch_id || activeBranchId || boardBranchId;
  const [bookingSlots, setBookingSlots] = useState([]);
  const [bookingSlotsLoading, setBookingSlotsLoading] = useState(false);
  const [conflicts, setConflicts] = useState(null); // pending conflicts requiring confirmation
  const [preview, setPreview] = useState(null);
  const [overrideLevels, setOverrideLevels] = useState(false);
  useEffect(() => { setPreview(null); setConflicts(null); setOverrideLevels(false); }, [bk]);

  // Per-booking edit (actual persons count / rates on an unpaid booking)
  const [editBooking, setEditBooking] = useState(null);
  const [editCountOnly, setEditCountOnly] = useState(false);
  const [editForm, setEditForm] = useState({ persons_count: '', person_rate: '', fixed_amount: '' });
  const [scheduleBooking, setScheduleBooking] = useState(null);
  const [scheduleForm, setScheduleForm] = useState(null);
  const [scheduleConflicts, setScheduleConflicts] = useState([]);

  // Coach dialog
  const [showCoach, setShowCoach] = useState(false);
  const emptyCoach = { name: '', phone: '', activity: '', hourly_rate: '', notes: '', branch_id: '' };
  const [coachForm, setCoachForm] = useState({ ...emptyCoach });
  const [editingCoachId, setEditingCoachId] = useState(null);

  // Payment dialog
  const [showPayment, setShowPayment] = useState(false);
  const [payCoach, setPayCoach] = useState('');
  const [unpaidBookings, setUnpaidBookings] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [payMethod, setPayMethod] = useState('cash');
  const [payDate, setPayDate] = useState(todayStr());
  const [payNotes, setPayNotes] = useState('');

  const branchName = useCallback((id) => {
    const b = branches.find(x => x.id === id);
    return b ? (ar ? (b.name_ar || b.name) : (b.name || b.name_ar)) : '';
  }, [branches, ar]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (fromDate) params.start_date = fromDate;
      if (toDate) params.end_date = toDate;
      if (filterCoach !== 'all') params.coach_id = filterCoach;
      if (filterPay !== 'all') params.payment_status = filterPay;
      if (activeBranchId) params.branch_filter = activeBranchId;
      const [cRes, bRes, pRes] = await Promise.allSettled([
        rentalsAPI.getCoaches(activeBranchId ? { branch_filter: activeBranchId } : {}),
        rentalsAPI.getBookings(params),
        rentalsAPI.getPayments({}),
      ]);
      if (cRes.status === 'fulfilled') setCoaches(cRes.value.data || []);
      if (bRes.status === 'fulfilled') { setBookings(bRes.value.data || []); setBookingLoadError(false); }
      else { setBookingLoadError(true); toast.error(t('تعذر تحميل قائمة الحجوزات', 'Could not load bookings')); }
      if (pRes.status === 'fulfilled') setPayments(pRes.value.data || []);
    } catch (e) {
      setBookingLoadError(true);
      toast.error(t('فشل تحميل البيانات', 'Failed to load data'));
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, filterCoach, filterPay, activeBranchId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    if (!boardBranchId) { setWeeklyBookings([]); return; }
    rentalsAPI.getBookings({ start_date: weekStart, end_date: addDays(weekStart, 6), branch_filter: boardBranchId })
      .then(r => setWeeklyBookings(r.data || []))
      .catch(() => setWeeklyBookings([]));
  }, [weekStart, boardBranchId, bookings]);

  useEffect(() => {
    if (!boardBranchId) { setLaneSlots([]); return; }
    rentalsAPI.getLaneSlots({ branch_filter: boardBranchId })
      .then(r => setLaneSlots(r.data || []))
      .catch(() => setLaneSlots([]));
  }, [boardBranchId]);

  useEffect(() => {
    if (!showBooking || !bookingBranchId) return;
    if (bookingBranchId === boardBranchId) { setBookingSlots(laneSlots); setBookingSlotsLoading(false); return; }
    let active = true;
    setBookingSlotsLoading(true);
    rentalsAPI.getLaneSlots({ branch_filter: bookingBranchId })
      .then(r => { if (active) setBookingSlots(r.data || []); })
      .catch(() => { if (active) setBookingSlots([]); })
      .finally(() => { if (active) setBookingSlotsLoading(false); });
    return () => { active = false; };
  }, [showBooking, bookingBranchId, boardBranchId, laneSlots]);

  useEffect(() => {
    setDraftHours(configuredHours(slotLanes[0], boardWeekday) || DEFAULT_SLOT_HOURS);
  }, [slotLanes[0], boardWeekday, laneSlots]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setShowSlotEditor(false); }, [boardWeekday]);

  useEffect(() => {
    branchesAPI.getAll().then(r => setBranches(r.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (tab !== 'report') return;
    rentalsAPI.getReport({ month: reportMonth })
      .then(r => setReport(r.data))
      .catch(() => toast.error(t('فشل تحميل التقرير', 'Failed to load report')));
  }, [tab, reportMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  const errDetail = (e) => {
    const d = e?.response?.data?.detail;
    if (typeof d === 'string') return d;
    if (d?.message) return d.message;
    return t('حدث خطأ', 'Something went wrong');
  };

  const saveLaneSlots = async () => {
    if (!boardBranchId || draftHours.length === 0) return;
    setSavingSlots(true);
    try {
      const saved = await Promise.all(slotLanes.map(lane => rentalsAPI.updateLaneSlots({ branch_id: boardBranchId, lane_number: lane, weekday: boardWeekday, hours: draftHours })));
      setLaneSlots(previous => [...previous.filter(slot => !(slotLanes.includes(slot.lane_number) && slot.weekday === boardWeekday)), ...saved.map(res => res.data)]);
      setShowSlotEditor(false);
      toast.success(t('تم حفظ مواعيد الحارات المحددة لهذا اليوم من الأسبوع', 'Selected lane hours saved for this weekday'));
    } catch (e) { toast.error(errDetail(e)); }
    finally { setSavingSlots(false); }
  };

  const bookingHourOptionsForDay = weekday => {
    const lanes = bk.lane_numbers.length ? bk.lane_numbers : [Number(bk.lane_number)];
    return ALL_HOURS.filter(hour => lanes.every(lane => {
      const hours = bookingSlots.find(slot => slot.lane_number === lane && slot.weekday === weekday)?.hours || DEFAULT_SLOT_HOURS;
      return hours.includes(hour);
    }));
  };
  const bookingSharedHours = (bk.recurring ? bk.days : [weekdayOf(bk.date || todayStr())])
    .reduce((hours, weekday) => hours.filter(hour => bookingHourOptionsForDay(weekday).includes(hour)), ALL_HOURS);
  useEffect(() => {
    if (showBooking && bookingSharedHours.length && !bookingSharedHours.includes(Number(bk.start_hour))) {
      setBk(previous => ({ ...previous, start_hour: bookingSharedHours[0] }));
    }
  }, [showBooking, bk.start_hour, bookingSharedHours]);

  // ===== Bookings =====
  const bookingPayload = () => ({
    coach_id: bk.coach_id,
    branch_id: isAdmin ? (bk.branch_id || activeBranchId || undefined) : undefined,
    recurring: bk.recurring,
    date: bk.recurring ? undefined : bk.date,
    start_date: bk.recurring ? bk.start_date : undefined,
    end_date: bk.recurring ? bk.end_date : undefined,
    days: bk.recurring ? bk.days : undefined,
    day_persons: bk.recurring ? Object.fromEntries(Object.entries(bk.day_persons || {})
      .filter(([d, v]) => bk.days.includes(d) && v !== '' && v != null)
      .map(([d, v]) => [d, parseInt(v, 10) || 0])) : undefined,
    day_hours: bk.recurring ? Object.fromEntries(Object.entries(bk.day_hours || {})
      .filter(([d]) => bk.days.includes(d))) : undefined,
    day_durations: bk.recurring ? Object.fromEntries(Object.entries(bk.day_durations || {})
      .filter(([d]) => bk.days.includes(d))) : undefined,
    start_hour: Number(bk.start_hour),
    lane_number: Number(bk.lane_numbers[0] || bk.lane_number),
    orientation: bk.orientation,
    lane_numbers: bk.lane_numbers,
    duration_hours: parseFloat(bk.duration_hours) || 1,
    hourly_rate: parseFloat(bk.hourly_rate) || 0,
    pricing_mode: bk.pricing_mode,
    fixed_amount: parseFloat(bk.fixed_amount) || 0,
    persons_count: parseInt(bk.persons_count, 10) || 0,
    person_rate: parseFloat(bk.person_rate) || 0,
    notes: bk.notes,
  });

  const previewBooking = async () => {
    if (isAdmin && !bk.branch_id && !activeBranchId) return toast.error(t('اختر الفرع أولًا', 'Select a branch first'));
    setSaving(true);
    try {
      const res = await rentalsAPI.previewBooking(bookingPayload());
      setPreview(res.data);
      setConflicts(res.data.conflicts.length ? res.data.conflicts : null);
    } catch (e) { toast.error(errDetail(e)); }
    finally { setSaving(false); }
  };

  const submitBooking = async () => {
    if (!bk.coach_id) return toast.error(t('اختر المدرب', 'Select a coach'));
    if (isAdmin && !bk.branch_id && !activeBranchId) return toast.error(t('اختر الفرع أولًا', 'Select a branch first'));
    const rate = parseFloat(bk.hourly_rate) || 0;
    const persons = parseInt(bk.persons_count, 10) || 0;
    const personRate = parseFloat(bk.person_rate) || 0;
    if (bk.recurring && (!bk.start_date || !bk.end_date || bk.days.length === 0))
      return toast.error(t('حدد فترة التكرار وأيام الأسبوع', 'Set recurring range and weekdays'));
    if (bk.pricing_mode === 'fixed' && (parseFloat(bk.fixed_amount) || 0) <= 0)
      return toast.error(t('أدخل مبلغ الحجز الثابت', 'Enter a fixed booking amount'));
    if (bk.pricing_mode === 'person' || (bk.pricing_mode === 'hourly' && rate <= 0)) {
      // No hourly rate: person pricing must yield a positive total for every day
      // (mirrors the backend per-day check; per-day counts fall back to the shared count)
      const effectivePersons = (day) => {
        const raw = bk.day_persons?.[day];
        return (raw === '' || raw == null) ? persons : (parseInt(raw, 10) || 0);
      };
      const allDaysCovered = bk.recurring
        ? bk.days.every(d => effectivePersons(d) > 0)
        : persons > 0;
      if (personRate <= 0 || !allDaysCovered)
        return toast.error(t('أدخل سعر الساعة أو سعر الفرد مع عدد أفراد لكل يوم', 'Enter hourly rate, or per-person rate with a persons count for every day'));
    }
    setSaving(true);
    try {
      const payload = { ...bookingPayload(), force: overrideLevels };
      const res = await rentalsAPI.createBooking(payload);
      toast.success(t(`تم إنشاء ${res.data.created} حجز`, `Created ${res.data.created} booking(s)`));
      setShowBooking(false);
      setConflicts(null);
      setPreview(null);
      setOverrideLevels(false);
      setBk({ ...emptyBooking });
      loadAll();
    } catch (e) {
      const d = e?.response?.data?.detail;
      if (e?.response?.status === 409 && d?.conflicts) {
        setConflicts(d.conflicts);
        setPreview(prev => prev ? { ...prev, available: false } : prev);
      } else {
        toast.error(errDetail(e));
      }
    } finally {
      setSaving(false);
    }
  };

  // ===== Per-booking edit (actual persons count) =====
  const openEditBooking = (b, countOnly = false) => {
    setEditCountOnly(countOnly);
    setEditBooking(b);
    setEditForm({
      persons_count: b.persons_count != null ? String(b.persons_count) : '',
      person_rate: b.person_rate != null ? String(b.person_rate) : '',
      fixed_amount: b.fixed_amount != null ? String(b.fixed_amount) : '',
    });
  };

  const submitEditBooking = async () => {
    if (!editBooking) return;
    const persons = parseInt(editForm.persons_count, 10) || 0;
    const personRate = parseFloat(editForm.person_rate) || 0;
    const hourPart = (editBooking.hourly_rate || 0) * (editBooking.duration_hours || 1);
    if (!editCountOnly && editBooking.pricing_mode === 'fixed' && (parseFloat(editForm.fixed_amount) || 0) <= 0)
      return toast.error(t('أدخل مبلغ الموعد الثابت', 'Enter the fixed booking amount'));
    if (editBooking.pricing_mode !== 'fixed' && (editBooking.pricing_mode === 'person' || hourPart <= 0) && (persons <= 0 || personRate <= 0))
      return toast.error(t('أدخل عدد الأفراد وسعر الفرد (لا يوجد سعر ساعة لهذا الحجز)', 'Enter persons count and rate (no hourly rate on this booking)'));
    setSaving(true);
    try {
      await rentalsAPI.updateBooking(editBooking.id, editCountOnly ? { persons_count: persons } : { persons_count: persons, person_rate: personRate, ...(editBooking.pricing_mode === 'fixed' ? { fixed_amount: parseFloat(editForm.fixed_amount) || 0 } : {}) });
      toast.success(t('تم تحديث الحجز', 'Booking updated'));
      setEditBooking(null);
      loadAll();
    } catch (e) { toast.error(errDetail(e)); }
    finally { setSaving(false); }
  };

  const openScheduleEdit = (b) => {
    setScheduleBooking(b);
    setScheduleForm({ start_hour: b.start_hour, lane_number: b.lane_number || 1,
      orientation: b.orientation || 'length', lane_numbers: b.lane_numbers?.length ? b.lane_numbers : (b.orientation === 'width' ? [1, 2, 3, 4, 5] : [b.lane_number || 1]), scope: 'one', force: false });
    setScheduleConflicts([]);
  };

  const saveScheduleEdit = async () => {
    if (!scheduleBooking || !scheduleForm) return;
    setSaving(true);
    try {
      const res = await rentalsAPI.changeBookingSchedule(scheduleBooking.id, scheduleForm);
      toast.success(t(`تم تعديل ${res.data.updated} موعد`, `Updated ${res.data.updated} booking(s)`));
      setScheduleBooking(null);
      loadAll();
    } catch (e) {
      setScheduleConflicts(e?.response?.data?.detail?.conflicts || []);
      toast.error(errDetail(e));
    } finally { setSaving(false); }
  };

  const dropBooking = async (hour, lane) => {
    if (!draggedBooking || saving) return;
    const { booking, sourceLane } = draggedBooking;
    setDraggedBooking(null);
    setBookingDropTarget(null);
    const currentLanes = booking.lane_numbers?.length ? booking.lane_numbers.map(Number) : [Number(booking.lane_number || sourceLane)];
    const shift = lane - sourceLane;
    const nextLanes = currentLanes.map(n => n + shift);
    if (nextLanes.some(n => n < 1 || n > 5)) {
      toast.error(t('لا يمكن نقل الحجز خارج الحارات الخمس', 'Booking cannot move outside the five lanes'));
      return;
    }
    if (Number(booking.start_hour) === hour && shift === 0) return;
    const payload = {
      start_hour: hour,
      lane_number: nextLanes[0],
      lane_numbers: nextLanes,
      orientation: booking.orientation || 'length',
      scope: 'one',
    };
    setSaving(true);
    try {
      await rentalsAPI.changeBookingSchedule(booking.id, payload);
      toast.success(t('تم نقل الحجز', 'Booking moved'));
      loadAll();
    } catch (e) {
      const conflicts = e?.response?.data?.detail?.conflicts;
      if (e?.response?.status === 409 && conflicts?.length && conflicts.every(c => c.type === 'level')) {
        const details = [...new Set(conflicts.map(c => c.description))].slice(0, 3).join('\n');
        if (window.confirm(t(`يوجد تعارض مع مواعيد الأكاديمية:\n${details}\n\nهل تريد نقل هذا الحجز رغم ذلك؟`, `This conflicts with academy schedules:\n${details}\n\nMove this booking anyway?`))) {
          try {
            await rentalsAPI.changeBookingSchedule(booking.id, { ...payload, force: true });
            toast.success(t('تم نقل الحجز مع تجاوز تعارض الأكاديمية', 'Booking moved despite academy conflict'));
            loadAll();
          } catch (retryError) { toast.error(errDetail(retryError)); }
        }
      } else {
        toast.error(conflicts?.length ? conflicts[0].description : errDetail(e));
      }
    } finally { setSaving(false); }
  };

  const cancelBooking = async (b) => {
    if (!window.confirm(t('إلغاء هذا الحجز؟', 'Cancel this booking?'))) return;
    try {
      await rentalsAPI.updateBooking(b.id, { status: 'cancelled' });
      toast.success(t('تم الإلغاء', 'Cancelled'));
      loadAll();
    } catch (e) { toast.error(errDetail(e)); }
  };

  const deleteBooking = async (b, fromBoard = false) => {
    const description = fromBoard
      ? t(`حذف هذه الحصة فقط؟\n${b.coach_name || 'المدرب'} · ${b.date} · ${hourLabel(Number(b.start_hour), true)} · حارة ${b.lane_number}\nلن تُحذف حصص المدرب الأخرى.`, `Delete this session only?\n${b.coach_name || 'Coach'} · ${b.date} · ${hourLabel(Number(b.start_hour), false)} · Lane ${b.lane_number}\nThe coach's other sessions will remain.`)
      : t('حذف الحجز نهائياً؟', 'Delete booking permanently?');
    if (!window.confirm(description)) return;
    try {
      await rentalsAPI.deleteBooking(b.id);
      toast.success(t('تم الحذف', 'Deleted'));
      loadAll();
    } catch (e) { toast.error(errDetail(e)); }
  };

  // ===== Coaches =====
  const openCoachDialog = (coach = null) => {
    if (coach) {
      setEditingCoachId(coach.id);
      setCoachForm({ name: coach.name || '', phone: coach.phone || '', activity: coach.activity || '', hourly_rate: coach.hourly_rate || '', notes: coach.notes || '', branch_id: coach.branch_id || '' });
    } else {
      setEditingCoachId(null);
      setCoachForm({ ...emptyCoach, branch_id: selectedBranchId || '' });
    }
    setShowCoach(true);
  };

  const openCoachDetails = async (coach) => {
    setDetailCoach(coach);
    setCoachBookings([]);
    setCoachBookingsLoading(true);
    try {
      const res = await rentalsAPI.getBookings({ coach_id: coach.id, ...(activeBranchId ? { branch_filter: activeBranchId } : {}) });
      setCoachBookings(res.data || []);
    } catch (e) {
      toast.error(t('تعذر تحميل حجوزات المدرب', 'Could not load coach bookings'));
    } finally {
      setCoachBookingsLoading(false);
    }
  };

  const submitCoach = async () => {
    if (!coachForm.name.trim()) return toast.error(t('اسم المدرب مطلوب', 'Coach name is required'));
    setSaving(true);
    try {
      const payload = { ...coachForm, hourly_rate: parseFloat(coachForm.hourly_rate) || 0 };
      if (!isAdmin) delete payload.branch_id;
      if (editingCoachId) {
        delete payload.branch_id;
        await rentalsAPI.updateCoach(editingCoachId, payload);
        toast.success(t('تم تحديث المدرب', 'Coach updated'));
      } else {
        const res = await rentalsAPI.createCoach(payload);
        toast.success(t('تمت إضافة المدرب', 'Coach added'));
        setBk(prev => ({ ...prev, coach_id: res.data.id, hourly_rate: res.data.hourly_rate || prev.hourly_rate }));
      }
      setShowCoach(false);
      loadAll();
    } catch (e) { toast.error(errDetail(e)); }
    finally { setSaving(false); }
  };

  const deleteCoach = async (c) => {
    if (!window.confirm(t(`حذف المدرب ${c.name}؟`, `Delete coach ${c.name}?`))) return;
    try {
      await rentalsAPI.deleteCoach(c.id);
      toast.success(t('تم الحذف', 'Deleted'));
      loadAll();
    } catch (e) { toast.error(errDetail(e)); }
  };

  // ===== Payments =====
  const openPaymentDialog = async (coachId = '', bookingId = '') => {
    setPayCoach(coachId);
    setSelectedIds(new Set(bookingId ? [bookingId] : []));
    setPayMethod('cash');
    setPayDate(todayStr());
    setPayNotes('');
    setUnpaidBookings([]);
    setShowPayment(true);
    if (coachId) loadUnpaid(coachId);
  };

  const loadUnpaid = async (coachId) => {
    try {
      const res = await rentalsAPI.getBookings({ coach_id: coachId, payment_status: 'unpaid' });
      setUnpaidBookings((res.data || []).filter(b => b.status !== 'cancelled'));
    } catch { setUnpaidBookings([]); }
  };

  const toggleId = (id) => {
    setSelectedIds(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const selectedTotal = useMemo(
    () => unpaidBookings.filter(b => selectedIds.has(b.id)).reduce((s, b) => s + (b.total_amount || 0), 0),
    [unpaidBookings, selectedIds]
  );

  const submitPayment = async () => {
    if (!payCoach) return toast.error(t('اختر المدرب', 'Select a coach'));
    if (selectedIds.size === 0) return toast.error(t('اختر حجزاً واحداً على الأقل', 'Select at least one booking'));
    setSaving(true);
    try {
      const res = await rentalsAPI.createPayment({
        coach_id: payCoach,
        booking_ids: Array.from(selectedIds),
        payment_method: payMethod,
        payment_date: payDate,
        notes: payNotes,
      });
      toast.success(t(`تم تسجيل الدفعة ${res.data.receipt_number}`, `Payment ${res.data.receipt_number} recorded`));
      setShowPayment(false);
      loadAll();
      printReceipt(res.data);
    } catch (e) { toast.error(errDetail(e)); }
    finally { setSaving(false); }
  };

  const deletePayment = async (p) => {
    if (!window.confirm(t(`حذف الإيصال ${p.receipt_number}؟ ستعود الحجوزات لغير مدفوعة`, `Delete receipt ${p.receipt_number}? Bookings revert to unpaid`))) return;
    try {
      await rentalsAPI.deletePayment(p.id);
      toast.success(t('تم الحذف', 'Deleted'));
      loadAll();
    } catch (e) { toast.error(errDetail(e)); }
  };

  const printReceipt = (p) => {
    const w = window.open('', '_blank', 'width=800,height=600');
    if (!w) return;
    const methodAr = PAYMENT_METHODS.find(m => m.value === p.payment_method);
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${p.receipt_number}</title>
      <style>
        body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;margin:24px;color:#111}
        .box{border:2px solid #333;border-radius:8px;padding:24px;max-width:640px;margin:auto}
        h1{font-size:20px;text-align:center;margin:0 0 4px}
        h2{font-size:16px;text-align:center;margin:0 0 16px;color:#555}
        table{width:100%;border-collapse:collapse;margin:12px 0}
        td,th{border:1px solid #999;padding:8px;font-size:14px;text-align:right}
        .total{font-size:18px;font-weight:bold}
        .sig{display:flex;justify-content:space-between;margin-top:40px}
        .sig div{width:40%;border-top:1px solid #333;text-align:center;padding-top:6px;font-size:13px}
        @media print{body{margin:0}}
      </style></head><body><div class="box">
      <h1>شركة اداء الابطال العالمية للرياضة</h1>
      <h2>إيصال استلام - تأجير ساعات</h2>
      <table>
        <tr><th>رقم الإيصال</th><td>${p.receipt_number}</td><th>التاريخ</th><td>${p.payment_date}</td></tr>
        <tr><th>اسم المدرب</th><td>${p.coach_name || ''}</td><th>الجوال</th><td>${p.coach_phone || ''}</td></tr>
        <tr><th>عدد الحجوزات</th><td>${p.bookings_count || (p.booking_ids || []).length}</td><th>إجمالي الساعات</th><td>${p.total_hours || ''}</td></tr>
        <tr><th>طريقة الدفع</th><td>${p.payment_method_ar || (methodAr ? methodAr.ar : p.payment_method)}</td><th class="total">المبلغ</th><td class="total">${(p.amount || 0).toLocaleString()} ريال</td></tr>
        ${p.notes ? `<tr><th>ملاحظات</th><td colspan="3">${p.notes}</td></tr>` : ''}
      </table>
      <div class="sig"><div>المستلم: ${p.created_by || ''}</div><div>توقيع المدرب</div></div>
      </div><script>window.onload=function(){window.print();}</script></body></html>`);
    w.document.close();
  };

  // ===== Report CSV =====
  const exportReportCSV = () => {
    if (!report) return;
    const rows = [
      ['المدرب', 'عدد الحجوزات', 'الساعات', 'الإجمالي', 'غير مدفوع'],
      ...report.by_coach.map(c => [c.coach_name, c.bookings, c.hours, c.amount, c.unpaid]),
    ];
    const csv = '\ufeff' + rows.map(r => r.map(c => `"${(c ?? '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rentals_report_${report.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeCoaches = coaches;
  const bookingTotal = useMemo(() => bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + (b.total_amount || 0), 0), [bookings]);
  const bookingUnpaid = useMemo(() => bookings.filter(b => b.status !== 'cancelled' && b.payment_status === 'unpaid').reduce((s, b) => s + (b.total_amount || 0), 0), [bookings]);
  const bookingPaid = bookingTotal - bookingUnpaid;
  const openNewBooking = () => { setExtensionSource(null); setBk({ ...emptyBooking, branch_id: activeBranchId }); setConflicts(null); setShowBooking(true); };
  const extendBooking = async booking => {
    try {
      const { data } = await rentalsAPI.getBookingExtensionTemplate(booking.id);
      setExtensionSource({ lastDate: data.last_date, coachName: booking.coach_name });
      setBk({ ...emptyBooking, ...data, recurring: true, end_date: addDays(data.start_date, 27) });
      setShowBooking(true);
    } catch (error) { toast.error(errDetail(error)); }
  };

  return (
    <Layout>
      <div className="space-y-6" dir={ar ? 'rtl' : 'ltr'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-7 h-7 text-primary" />
            <div>
              <h1 className="text-2xl font-bold">{t('تأجير الساعات', 'Hour Rentals')}</h1>
              <p className="text-sm text-muted-foreground">{t('مدربون خارجيون يستأجرون ساعات في المنشأة', 'External coaches renting facility hours')}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => openCoachDialog()} data-testid="button-add-rental-coach">
              <Users className="w-4 h-4 ml-1" />{t('مدرب جديد', 'New coach')}
            </Button>
            <Button onClick={openNewBooking} data-testid="button-add-booking">
              <Plus className="w-4 h-4 ml-1" />{t('حجز جديد', 'New booking')}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card><CardContent className="p-4">
            <div className="flex items-center justify-between"><CalendarDays className="w-6 h-6 text-blue-600" /><div className="text-3xl font-bold text-blue-600">{bookings.filter(b => b.status !== 'cancelled').length}</div></div>
            <div className="text-sm text-muted-foreground mt-1">{t('الحجوزات (بالفلتر الحالي)', 'Bookings (filtered)')}</div>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <div className="flex items-center justify-between"><Wallet className="w-6 h-6 text-green-600" /><div className="text-3xl font-bold text-green-600">{bookingTotal.toLocaleString()}</div></div>
            <div className="text-sm text-muted-foreground mt-1">{t('إجمالي الفترة المحددة', 'Total for selected period')}</div>
            <div className="text-xs text-green-700 mt-1">{t(`المحصّل: ${bookingPaid.toLocaleString()}`, `Paid: ${bookingPaid.toLocaleString()}`)}</div>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <div className="flex items-center justify-between"><AlertTriangle className="w-6 h-6 text-amber-600" /><div className="text-3xl font-bold text-amber-600">{bookingUnpaid.toLocaleString()}</div></div>
            <div className="text-sm text-muted-foreground mt-1">{t('غير مدفوع', 'Unpaid')}</div>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <div className="flex items-center justify-between"><Users className="w-6 h-6 text-purple-600" /><div className="text-3xl font-bold text-purple-600">{coaches.length}</div></div>
            <div className="text-sm text-muted-foreground mt-1">{t('المدربون الخارجيون', 'External coaches')}</div>
          </CardContent></Card>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="bookings"><CalendarDays className="w-4 h-4 ml-1" />{t('الحجوزات', 'Bookings')}</TabsTrigger>
            <TabsTrigger value="coaches"><Users className="w-4 h-4 ml-1" />{t('المدربون', 'Coaches')}</TabsTrigger>
            <TabsTrigger value="payments"><Wallet className="w-4 h-4 ml-1" />{t('المدفوعات', 'Payments')}</TabsTrigger>
            <TabsTrigger value="report"><BarChart3 className="w-4 h-4 ml-1" />{t('التقرير الشهري', 'Monthly report')}</TabsTrigger>
          </TabsList>

          <TabsContent value="bookings">
            <Card className="mb-4"><CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold">{t('جدول الحارات اليومي', 'Daily lane timetable')}</h2>
                  <p className="text-xs text-muted-foreground">{t('كل عمود حارة، وكل حجز يظهر في ساعته مع اسم المدرب. حجز العرض يظهر في الحارات التي يشغلها.', 'Each column is a lane and every booking appears at its scheduled time with the coach name. Width bookings appear in all occupied lanes.')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={printLaneBoard} disabled={!boardBranchId}><Printer className="w-4 h-4 ml-1" />{t('طباعة الجدول', 'Print timetable')}</Button>
                  {!activeBranchId && <Select value={boardBranchChoice} onValueChange={setBoardBranchChoice}>
                    <SelectTrigger className="w-44"><SelectValue placeholder={t('اختر الفرع', 'Select branch')} /></SelectTrigger>
                    <SelectContent>{branches.map(b => <SelectItem key={b.id} value={b.id}>{ar ? (b.name_ar || b.name) : (b.name || b.name_ar)}</SelectItem>)}</SelectContent>
                  </Select>}
                  <Button variant="outline" size="sm" onClick={() => { const next = addDays(weekStart, -7); setWeekStart(next); setBoardDate(next); }}>‹</Button>
                  <span className="text-sm font-medium" dir="ltr">{weekStart} — {addDays(weekStart, 6)}</span>
                  <Button variant="outline" size="sm" onClick={() => { const next = addDays(weekStart, 7); setWeekStart(next); setBoardDate(next); }}>›</Button>
                  <Button variant="ghost" size="sm" onClick={() => { setWeekStart(weekStartOf(todayStr())); setBoardDate(todayStr()); }}>{t('اليوم', 'Today')}</Button>
                </div>
              </div>
              {!boardBranchId && <p className="text-sm text-amber-700">{t('اختر الفرع لعرض إشغال الحارات.', 'Select a branch to view lane occupancy.')}</p>}
              <div className="grid grid-cols-7 gap-1" role="tablist" aria-label={t('أيام الأسبوع', 'Weekdays')}>
                {WEEKDAYS.map((day, index) => {
                  const date = addDays(weekStart, index);
                  const count = weeklyBookings.filter(b => b.date === date && b.status !== 'cancelled' && visibleLanes.some(lane => bookingUsesLane(b, lane))).length;
                  return <button key={date} type="button" role="tab" aria-selected={boardDate === date} onClick={() => setBoardDate(date)} className={`rounded-lg border p-2 text-center text-xs hover:border-primary ${boardDate === date ? 'border-primary bg-primary/10 font-bold text-primary' : 'bg-muted/30'}`}>
                    <span className="block">{ar ? day.ar : day.en}</span><span className="block" dir="ltr">{date.slice(5)}</span><span className="block text-[10px] text-muted-foreground">{count} {t('حجز', 'bookings')}</span>
                  </button>;
                })}
              </div>
              <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-2 text-xs">
                <div className="font-semibold self-center">{t('الحارة', 'Lane')}</div>
                <Select value={boardLane} onValueChange={setBoardLane}>
                  <SelectTrigger className="w-32 h-8"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="all">{t('كل الحارات', 'All lanes')}</SelectItem>{[1, 2, 3, 4, 5].map(lane => <SelectItem key={lane} value={String(lane)}>{t(`حارة ${lane}`, `Lane ${lane}`)}</SelectItem>)}</SelectContent>
                </Select>
                <Button type="button" variant="outline" size="sm" onClick={() => setShowSlotEditor(open => !open)}>{t('تحديد ساعات الحارات', 'Set lane hours')}</Button>
                <span className="text-muted-foreground self-center">{t('اضبط ساعات كل حارة لهذا اليوم مع بقاء الحارات الخمس ظاهرة. الحجوزات القديمة تظل ظاهرة.', 'Set each lane’s hours for this weekday while all five lanes remain visible. Existing bookings remain visible.')}</span>
              </div>
              {showSlotEditor && <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-2 text-xs">
                <span className="font-semibold self-center">{t(`ساعات ${WEEKDAY_AR[boardWeekday]} ·`, `${boardWeekday} hours ·`)}</span>
                <div className="flex flex-wrap gap-1" role="group" aria-label={t('الحارات المحددة', 'Selected lanes')}>
                  {[1, 2, 3, 4, 5].map(lane => <Button key={lane} type="button" size="sm" variant={slotLanes.includes(lane) ? 'default' : 'outline'} aria-pressed={slotLanes.includes(lane)} onClick={() => setSlotLanes(current => current.includes(lane) ? (current.length > 1 ? current.filter(item => item !== lane) : current) : [...current, lane].sort((a, b) => a - b))}>{t(`حارة ${lane}`, `Lane ${lane}`)}</Button>)}
                </div>
                <div><Label className="text-xs">{t('من', 'From')}</Label><Select value={String(Math.min(...draftHours))} onValueChange={value => setDraftHours(Array.from({ length: Math.max(1, Math.max(...draftHours) - Number(value) + 1) }, (_, i) => Number(value) + i))}><SelectTrigger className="w-28 h-8"><SelectValue /></SelectTrigger><SelectContent>{ALL_HOURS.filter(hour => hour <= Math.max(...draftHours)).map(hour => <SelectItem key={hour} value={String(hour)}>{hourLabel(hour, ar)}</SelectItem>)}</SelectContent></Select></div>
                <div><Label className="text-xs">{t('إلى', 'To')}</Label><Select value={String(Math.max(...draftHours) + 1)} onValueChange={value => setDraftHours(Array.from({ length: Number(value) - Math.min(...draftHours) }, (_, i) => Math.min(...draftHours) + i))}><SelectTrigger className="w-28 h-8"><SelectValue /></SelectTrigger><SelectContent>{Array.from({ length: 24 - Math.min(...draftHours) }, (_, i) => Math.min(...draftHours) + i + 1).map(hour => <SelectItem key={hour} value={String(hour)}>{hourLabel(hour, ar)}</SelectItem>)}</SelectContent></Select></div>
                <Button type="button" variant="outline" size="sm" disabled={Math.max(...draftHours) >= 23} onClick={() => setDraftHours(current => [...current, Math.max(...current) + 1].sort((a, b) => a - b))}>{t('+ إضافة ساعة', '+ Add hour')}</Button>
                <Button type="button" variant="outline" size="sm" disabled={draftHours.length <= 1} onClick={() => setDraftHours(current => current.filter(hour => hour !== Math.max(...current)))}>{t('− إخفاء ساعة', '− Hide hour')}</Button>
                <Button size="sm" onClick={saveLaneSlots} disabled={savingSlots}>{t('حفظ', 'Save')}</Button>
                <span className="text-muted-foreground self-center">{t('ستُطبّق الساعات نفسها على كل الحارات المحددة. الحجوزات القديمة تظل ظاهرة.', 'The same hours will apply to every selected lane. Existing bookings remain visible.')}</span>
              </div>}
              <div ref={boardScrollRef} dir={ar ? 'rtl' : 'ltr'} className={`max-h-[560px] overflow-auto select-none ${boardDragging ? 'cursor-grabbing' : 'cursor-default'}`}
                onPointerDown={e => { if (e.target.closest('[data-booking-card]')) return; if (e.pointerType === 'mouse' && e.button !== 0) return; boardDrag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, left: e.currentTarget.scrollLeft, top: e.currentTarget.scrollTop, horizontalSign: null, verticalSign: null }; boardWasDragged.current = false; }}
                onClickCapture={e => { if (boardWasDragged.current) { e.preventDefault(); e.stopPropagation(); boardWasDragged.current = false; } }}>
                <div className={`text-sm ${boardLane === 'all' ? 'min-w-[1000px]' : 'min-w-[360px]'}`}>
                  <div className="sticky top-0 z-10 grid gap-1 mb-1 bg-white" style={{ gridTemplateColumns: `78px repeat(${visibleLanes.length}, minmax(170px, 1fr))` }}>
                    <div className="rounded bg-muted/50 p-1.5 text-center font-semibold">{t('الوقت', 'Time')}</div>
                    {visibleLanes.map(lane => <div key={lane} className="rounded bg-blue-50 p-1.5 text-center font-bold">{t(`حارة ${lane}`, `Lane ${lane}`)}</div>)}
                  </div>
                  <div>
                    {boardHours.map(hour => <div key={hour} className="grid gap-1 mb-1" style={{ gridTemplateColumns: `78px repeat(${visibleLanes.length}, minmax(170px, 1fr))` }}>
                      <div className="rounded bg-muted/30 p-1.5 text-center font-semibold" dir="ltr">{hourLabel(hour, ar)}</div>
                      {visibleLanes.map(lane => {
                        const rows = dayBookings.filter(b => Number(b.start_hour) === hour && bookingUsesLane(b, lane));
                        const scheduled = displayHours(lane, boardWeekday).includes(hour);
                        return <div key={lane} className={`min-h-16 rounded border p-1 ${bookingDropTarget?.hour === hour && bookingDropTarget?.lane === lane ? 'border-primary bg-primary/15 ring-2 ring-primary' : scheduled ? 'bg-muted/10' : 'bg-slate-100 text-slate-500'}`}
                          onDragOver={e => { if (!draggedBooking) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (bookingDropTarget?.hour !== hour || bookingDropTarget?.lane !== lane) setBookingDropTarget({ hour, lane }); }}
                          onDrop={e => { e.preventDefault(); dropBooking(hour, lane); }}>
                          {rows.map(b => <div key={b.id} data-booking-card draggable={!saving} onDragStart={e => { if (e.target.closest('button')) { e.preventDefault(); return; } boardDrag.current = null; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(b.id)); setDraggedBooking({ booking: b, sourceLane: lane }); }} onDragEnd={() => { setDraggedBooking(null); setBookingDropTarget(null); }} className={`cursor-move rounded border p-2 leading-snug ${b.orientation === 'width' ? 'border-amber-300 bg-amber-100 text-amber-950' : 'border-blue-300 bg-blue-100 text-blue-950'}`} title={t('اسحب لنقل الحجز إلى ساعة أو حارة أخرى', 'Drag to move to another hour or lane')}>
                            <div className="text-sm font-bold">{hourLabel(Number(b.start_hour), ar)} – {hourLabel(Number(b.start_hour) + Number(b.duration_hours || 1), ar)}</div>
                            <div className="font-semibold">{b.coach_name || t('مدرب غير محدد', 'Unnamed coach')}</div>
                            <div>{b.orientation === 'width' ? t('عرض', 'Width') : t('طول', 'Length')}{b.persons_count != null ? ` · ${b.persons_count} ${t('أطفال', 'children')}` : ''}</div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              <button type="button" className="rounded border border-current/20 px-1.5 py-0.5 text-xs font-semibold hover:bg-white/70" onClick={() => openScheduleEdit(b)}>{t('تعديل الموعد والحارة', 'Edit time and lane')}</button>
                              {b.recurring_group_id && <button type="button" className="rounded border border-current/20 px-1.5 py-0.5 text-xs font-semibold hover:bg-white/70" onClick={() => extendBooking(b)}>{t('تمديد الحجز', 'Extend booking')}</button>}
                              {b.payment_status === 'unpaid' && <button type="button" className="rounded border border-current/20 px-1.5 py-0.5 text-xs font-semibold hover:bg-white/70" onClick={() => openEditBooking(b, true)}>{t('تعديل عدد هذه الحصة', 'Edit this session count')}</button>}
                              {isAdmin && b.payment_status !== 'paid' && <button type="button" className="rounded border border-red-300 bg-white/60 px-1.5 py-0.5 text-xs font-semibold text-red-700 hover:bg-red-50" onClick={() => deleteBooking(b, true)}>{t('حذف هذه الحصة', 'Delete this session')}</button>}
                            </div>
                          </div>)}
                          {scheduled && !rows.length && boardBranchId && <button type="button" className="w-full min-h-10 text-muted-foreground hover:text-primary" onClick={() => { openNewBooking(); setBk(prev => ({ ...prev, date: boardDate, start_hour: hour, lane_number: lane, lane_numbers: [lane], branch_id: boardBranchId })); }} aria-label={t(`حجز الحارة ${lane} الساعة ${hourLabel(hour, ar)}`, `Book lane ${lane} at ${hourLabel(hour, ar)}`)}>+ {t('حجز', 'Book')}</button>}
                          {!scheduled && !rows.length && <span className="block p-2 text-center">—</span>}
                        </div>;
                      })}
                    </div>)}
                  </div>
                </div>
              </div>
            </CardContent></Card>
            <Card className="mb-4 border-slate-200 shadow-sm"><CardContent className="p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div><h2 className="font-bold text-base">{t('الحجوزات المسجلة', 'Recorded bookings')}</h2><p className="text-xs text-muted-foreground">{t('ابحث بالفترة والمدرب وحالة الدفع، ثم عدّل الحجز من صفه.', 'Filter by date, coach and payment, then edit a booking from its row.')}</p></div>
                <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">{t(`${bookings.length} حجز`, `${bookings.length} bookings`)}</Badge>
              </div>
              <div className="flex flex-wrap gap-3 items-end">
              <div>
                <Label className="text-xs">{t('من', 'From')}</Label>
                <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="w-40" data-testid="input-rentals-from" />
              </div>
              <div>
                <Label className="text-xs">{t('إلى', 'To')}</Label>
                <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="w-40" data-testid="input-rentals-to" />
              </div>
              <div>
                <Label className="text-xs">{t('المدرب', 'Coach')}</Label>
                <Select value={filterCoach} onValueChange={setFilterCoach}>
                  <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('الكل', 'All')}</SelectItem>
                    {activeCoaches.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">{t('الدفع', 'Payment')}</Label>
                <Select value={filterPay} onValueChange={setFilterPay}>
                  <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('الكل', 'All')}</SelectItem>
                    <SelectItem value="unpaid">{t('غير مدفوع', 'Unpaid')}</SelectItem>
                    <SelectItem value="paid">{t('مدفوع', 'Paid')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button variant="outline" onClick={() => { setFromDate(monthStr() + '-01'); setToDate(monthEndStr()); setFilterCoach('all'); setFilterPay('all'); }}>{t('الشهر الحالي', 'This month')}</Button>
              <Button variant="ghost" onClick={() => { setFromDate(''); setToDate(''); setFilterCoach('all'); setFilterPay('all'); }}>{t('كل الفترات', 'All dates')}</Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('الأرقام أعلاه تحسب الحجوزات المطابقة للفلاتر، دون الحجوزات الملغاة.', 'The summary above counts matching bookings, excluding cancelled bookings.')}</p>
            </CardContent></Card>

            <Card className="overflow-hidden border-slate-200 shadow-sm"><CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[1050px] text-sm">
                <thead className="bg-slate-100 text-slate-700"><tr>
                  <th className="text-right p-3">{t('التاريخ', 'Date')}</th>
                  <th className="text-right p-3">{t('اليوم', 'Day')}</th>
                  <th className="text-right p-3">{t('المدرب', 'Coach')}</th>
                  <th className="text-right p-3">{t('الوقت', 'Time')}</th>
                  <th className="text-right p-3">{t('الحارة', 'Lane')}</th>
                  <th className="text-right p-3">{t('المدة', 'Hours')}</th>
                  <th className="text-right p-3">{t('المبلغ', 'Amount')}</th>
                  {isAdmin && <th className="text-right p-3">{t('الفرع', 'Branch')}</th>}
                  <th className="text-right p-3">{t('الحالة', 'Status')}</th>
                  <th className="text-right p-3">{t('إجراءات', 'Actions')}</th>
                </tr></thead>
                <tbody>
                  {loading && <tr><td colSpan={10} className="p-8 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></td></tr>}
                  {!loading && bookingLoadError && <tr><td colSpan={10} className="p-8 text-center"><p className="text-red-600 mb-3">{t('تعذر تحميل قائمة الحجوزات. جرّب التحديث.', 'Could not load bookings. Please retry.')}</p><Button variant="outline" onClick={loadAll}>{t('تحديث الحجوزات', 'Reload bookings')}</Button></td></tr>}
                  {!loading && !bookingLoadError && bookings.length === 0 && <tr><td colSpan={10} className="p-8 text-center"><p className="text-muted-foreground mb-3">{t('لا توجد حجوزات في الفترة والفلاتر المختارة', 'No bookings match the selected dates and filters')}</p><div className="flex justify-center gap-2"><Button variant="outline" onClick={() => { setFromDate(''); setToDate(''); setFilterCoach('all'); setFilterPay('all'); }}>{t('عرض كل الفترات', 'Show all dates')}</Button><Button onClick={openNewBooking}>{t('حجز جديد', 'New booking')}</Button></div></td></tr>}
                  {!loading && !bookingLoadError && bookings.map((b, index) => (
                    <tr key={b.id} className={`border-t hover:bg-blue-50/60 ${index % 2 ? 'bg-slate-50/60' : 'bg-white'} ${index > 0 && bookings[index - 1].date !== b.date ? 'border-t-2 border-t-slate-200' : ''} ${b.status === 'cancelled' ? 'opacity-50' : ''}`}>
                      <td className="p-3 font-mono text-xs whitespace-nowrap text-slate-700">{b.date}</td>
                      <td className="p-3 text-slate-500">{WEEKDAY_AR[b.weekday] || b.weekday}</td>
                      <td className="p-3 font-semibold text-slate-900">{b.coach_name}</td>
                      <td className="p-3 whitespace-nowrap font-medium">{hourLabel(b.start_hour, ar)}</td>
                      <td className="p-3"><span className="inline-block rounded-md bg-blue-50 px-2 py-1 text-xs font-medium text-blue-800">{b.lane_number ? t(`${b.orientation === 'width' ? 'عرض' : 'طول'} · حارات ${(b.lane_numbers?.length ? b.lane_numbers : (b.orientation === 'width' ? [1, 2, 3, 4, 5] : [b.lane_number])).join('، ')}`, `${b.orientation === 'width' ? 'Width' : 'Length'} · lanes ${(b.lane_numbers?.length ? b.lane_numbers : (b.orientation === 'width' ? [1, 2, 3, 4, 5] : [b.lane_number])).join(', ')}`) : t('غير محددة (قديم)', 'Unassigned (legacy)')}</span></td>
                      <td className="p-3">{b.duration_hours}</td>
                      <td className="p-3 font-bold">
                        {(b.total_amount || 0).toLocaleString()}
                        {(b.persons_count || 0) > 0 && (
                          <span className="block text-[10px] font-normal text-muted-foreground">
                            {t(`${b.persons_count} فرد × ${b.person_rate}`, `${b.persons_count} × ${b.person_rate}/person`)}
                          </span>
                        )}
                      </td>
                      {isAdmin && <td className="p-3 text-xs">{branchName(b.branch_id)}</td>}
                      <td className="p-3">
                        {b.status === 'cancelled'
                          ? <Badge variant="outline" className="bg-gray-100 text-gray-500 text-xs">{t('ملغي', 'Cancelled')}</Badge>
                          : b.payment_status === 'paid'
                            ? <Badge variant="outline" className="bg-green-50 text-green-700 text-xs">{t('مدفوع', 'Paid')}</Badge>
                            : <Badge variant="outline" className="bg-amber-50 text-amber-700 text-xs">{t('غير مدفوع', 'Unpaid')}</Badge>}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1 whitespace-nowrap">
                          {b.status !== 'cancelled' && <Button size="sm" variant="outline" className="h-8 w-8 p-0" title={t('تعديل الموعد والحارة', 'Edit time and lane')} aria-label={t('تعديل الموعد والحارة', 'Edit time and lane')} onClick={() => openScheduleEdit(b)}><CalendarDays className="w-4 h-4 text-indigo-600" /></Button>}
                          {b.status !== 'cancelled' && b.recurring_group_id && <Button size="sm" variant="outline" className="h-8" onClick={() => extendBooking(b)}>{t('تمديد', 'Extend')}</Button>}
                          {b.status !== 'cancelled' && b.payment_status === 'unpaid' && (
                            <Button size="sm" variant="outline" className="h-8 w-8 p-0" title={t('تعديل العدد', 'Edit persons')} aria-label={t('تعديل العدد', 'Edit persons')} onClick={() => openEditBooking(b)} data-testid={`button-edit-booking-${b.id}`}><Pencil className="w-4 h-4 text-blue-600" /></Button>
                          )}
                          {b.status !== 'cancelled' && b.payment_status === 'unpaid' && (
                            <Button size="sm" variant="outline" onClick={() => openPaymentDialog(b.coach_id, b.id)}>{t('تسجيل الدفع', 'Record payment')}</Button>
                          )}
                          {b.status !== 'cancelled' && b.payment_status === 'unpaid' && (
                            <Button size="sm" variant="ghost" title={t('إلغاء', 'Cancel')} onClick={() => cancelBooking(b)}><Ban className="w-4 h-4 text-amber-600" /></Button>
                          )}
                          {isAdmin && b.payment_status !== 'paid' && (
                            <Button size="sm" variant="ghost" title={t('حذف', 'Delete')} onClick={() => deleteBooking(b)}><Trash2 className="w-4 h-4 text-red-600" /></Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="coaches">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="text-lg font-bold">{t('المدربون الخارجيون', 'External coaches')}</h2><p className="text-sm text-muted-foreground">{t('افتح بطاقة المدرب لعرض حجوزاته وتفاصيله.', 'Open a coach card to view bookings and details.')}</p></div>
              <Button onClick={() => openCoachDialog()}><Plus className="w-4 h-4 ml-1" />{t('إضافة مدرب', 'Add coach')}</Button>
            </div>
            {coaches.length === 0 && <Card><CardContent className="p-8 text-center text-muted-foreground">{t('لا يوجد مدربون بعد', 'No coaches yet')}</CardContent></Card>}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {coaches.map(c => <Card key={c.id} className="border-slate-200 shadow-sm hover:shadow-md transition-shadow"><CardContent className="p-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div><h3 className="text-lg font-bold">{c.name}</h3><p className="text-sm text-muted-foreground">{c.activity || t('نشاط غير محدد', 'Activity not set')}</p><p className="text-sm" dir="ltr">{c.phone || '—'}</p></div>
                  <div className="rounded-full bg-purple-50 p-3 text-purple-600"><Users className="w-5 h-5" /></div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-sm">
                  <div className="rounded-lg bg-slate-50 p-2"><strong className="block text-base">{c.bookings_count || 0}</strong>{t('حجوزات', 'Bookings')}</div>
                  <div className="rounded-lg bg-slate-50 p-2"><strong className="block text-base">{c.total_hours || 0}</strong>{t('ساعات', 'Hours')}</div>
                  <div className="rounded-lg bg-amber-50 p-2"><strong className="block text-base text-amber-700">{(c.unpaid_amount || 0).toLocaleString()}</strong>{t('غير مدفوع', 'Unpaid')}</div>
                </div>
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <Button size="sm" onClick={() => openCoachDetails(c)}>{t('الحجوزات والتفاصيل', 'Bookings and details')}</Button>
                  <Button size="sm" variant="outline" onClick={() => openCoachDialog(c)}>{t('تعديل', 'Edit')}</Button>
                  {(c.unpaid_amount || 0) > 0 && <Button size="sm" variant="outline" onClick={() => openPaymentDialog(c.id)} data-testid={`button-collect-${c.id}`}><Wallet className="w-4 h-4 ml-1" />{t('تحصيل', 'Collect')}</Button>}
                  {isAdmin && <Button size="sm" variant="ghost" onClick={() => deleteCoach(c)} aria-label={t('حذف المدرب', 'Delete coach')}><Trash2 className="w-4 h-4 text-red-600" /></Button>}
                </div>
              </CardContent></Card>)}
            </div>
          </TabsContent>

          <TabsContent value="payments">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => openPaymentDialog('')} data-testid="button-add-payment">
                <Plus className="w-4 h-4 ml-1" />{t('تسجيل دفعة', 'Record payment')}
              </Button>
            </div>
            <Card><CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50"><tr>
                  <th className="text-right p-3">{t('رقم الإيصال', 'Receipt')}</th>
                  <th className="text-right p-3">{t('التاريخ', 'Date')}</th>
                  <th className="text-right p-3">{t('المدرب', 'Coach')}</th>
                  <th className="text-right p-3">{t('الحجوزات', 'Bookings')}</th>
                  <th className="text-right p-3">{t('الساعات', 'Hours')}</th>
                  <th className="text-right p-3">{t('المبلغ', 'Amount')}</th>
                  <th className="text-right p-3">{t('الطريقة', 'Method')}</th>
                  <th className="text-right p-3">{t('إجراءات', 'Actions')}</th>
                </tr></thead>
                <tbody>
                  {payments.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">{t('لا توجد مدفوعات', 'No payments')}</td></tr>}
                  {payments.map(p => (
                    <tr key={p.id} className="border-t hover:bg-muted/30">
                      <td className="p-3 font-mono text-xs">{p.receipt_number}</td>
                      <td className="p-3 font-mono text-xs">{p.payment_date}</td>
                      <td className="p-3 font-medium">{p.coach_name}</td>
                      <td className="p-3">{p.bookings_count}</td>
                      <td className="p-3">{p.total_hours}</td>
                      <td className="p-3 font-bold text-green-700">{(p.amount || 0).toLocaleString()}</td>
                      <td className="p-3">{p.payment_method_ar || p.payment_method}</td>
                      <td className="p-3">
                        <div className="flex gap-1">
                          <Button size="sm" variant="ghost" title={t('طباعة', 'Print')} onClick={() => printReceipt(p)}><Printer className="w-4 h-4" /></Button>
                          {isAdmin && (
                            <Button size="sm" variant="ghost" title={t('حذف', 'Delete')} onClick={() => deletePayment(p)}><Trash2 className="w-4 h-4 text-red-600" /></Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="report">
            <Card className="mb-4"><CardContent className="p-4 flex flex-wrap gap-3 items-end">
              <div>
                <Label className="text-xs">{t('الشهر', 'Month')}</Label>
                <Input type="month" value={reportMonth} onChange={e => setReportMonth(e.target.value)} className="w-44" data-testid="input-report-month" />
              </div>
              <Button variant="outline" onClick={exportReportCSV} disabled={!report}>
                <Download className="w-4 h-4 ml-1" />{t('تصدير CSV', 'Export CSV')}
              </Button>
            </CardContent></Card>

            {report && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                  <Card><CardContent className="p-4">
                    <div className="text-2xl font-bold text-blue-600">{(report.total_booked || 0).toLocaleString()}</div>
                    <div className="text-sm text-muted-foreground">{t('إجمالي الحجوزات (ريال)', 'Total booked')}</div>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <div className="text-2xl font-bold text-green-600">{(report.total_collected || 0).toLocaleString()}</div>
                    <div className="text-sm text-muted-foreground">{t('المحصّل هذا الشهر', 'Collected this month')}</div>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <div className="text-2xl font-bold text-amber-600">{(report.total_unpaid || 0).toLocaleString()}</div>
                    <div className="text-sm text-muted-foreground">{t('غير مدفوع', 'Unpaid')}</div>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <div className="text-2xl font-bold text-purple-600">{report.total_hours || 0}</div>
                    <div className="text-sm text-muted-foreground">{t('إجمالي الساعات', 'Total hours')}</div>
                  </CardContent></Card>
                </div>

                <div className="grid md:grid-cols-3 gap-4">
                  <Card className="md:col-span-2"><CardContent className="p-0 overflow-x-auto">
                    <div className="p-3 font-bold border-b">{t('حسب المدرب', 'By coach')}</div>
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50"><tr>
                        <th className="text-right p-3">{t('المدرب', 'Coach')}</th>
                        <th className="text-right p-3">{t('حجوزات', 'Bookings')}</th>
                        <th className="text-right p-3">{t('ساعات', 'Hours')}</th>
                        <th className="text-right p-3">{t('الإجمالي', 'Total')}</th>
                        <th className="text-right p-3">{t('غير مدفوع', 'Unpaid')}</th>
                      </tr></thead>
                      <tbody>
                        {report.by_coach.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">{t('لا توجد بيانات', 'No data')}</td></tr>}
                        {report.by_coach.map(c => (
                          <tr key={c.coach_id} className="border-t">
                            <td className="p-3 font-medium">{c.coach_name}</td>
                            <td className="p-3">{c.bookings}</td>
                            <td className="p-3">{c.hours}</td>
                            <td className="p-3 font-bold">{(c.amount || 0).toLocaleString()}</td>
                            <td className="p-3 text-amber-700">{(c.unpaid || 0).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <div className="font-bold mb-3">{t('الساعات الأكثر طلباً', 'Popular hours')}</div>
                    {report.by_hour.length === 0 && <div className="text-sm text-muted-foreground">{t('لا توجد بيانات', 'No data')}</div>}
                    <div className="space-y-2">
                      {report.by_hour.map(h => (
                        <div key={h.hour} className="flex items-center justify-between text-sm">
                          <span>{hourLabel(h.hour, ar)}</span>
                          <Badge variant="outline" className="bg-blue-50 text-blue-700">{h.count} {t('حجز', 'bookings')}</Badge>
                        </div>
                      ))}
                    </div>
                  </CardContent></Card>
                </div>
              </>
            )}
          </TabsContent>
        </Tabs>

        {/* ===== Booking dialog ===== */}
        <Dialog open={showBooking} onOpenChange={setShowBooking}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" dir={ar ? 'rtl' : 'ltr'}>
            <DialogHeader><DialogTitle>{extensionSource ? t('تمديد الحجز', 'Extend booking') : t('حجز تأجير جديد', 'New rental booking')}</DialogTitle></DialogHeader>
            {extensionSource && <p className="text-sm text-muted-foreground">{t(`آخر حصة للمدرب ${extensionSource.coachName} في ${extensionSource.lastDate}. راجع المواعيد وحدد تاريخ نهاية التمديد؛ ستُنشأ حجوزات جديدة دون تغيير القديمة.`, `Last session for ${extensionSource.coachName}: ${extensionSource.lastDate}. Review the schedule and end date; new bookings will be created without changing existing ones.`)}</p>}
            <div className="space-y-3">
              <div>
                <Label>{t('المدرب الخارجي', 'External coach')}</Label>
                <div className="flex gap-2">
                  <Select value={bk.coach_id} onValueChange={v => {
                    const c = coaches.find(x => x.id === v);
                    setBk(prev => ({ ...prev, coach_id: v, hourly_rate: prev.hourly_rate || (c?.hourly_rate || '') }));
                  }}>
                    <SelectTrigger className="flex-1" data-testid="select-booking-coach"><SelectValue placeholder={t('اختر المدرب', 'Select coach')} /></SelectTrigger>
                    <SelectContent>
                      {coaches.map(c => <SelectItem key={c.id} value={c.id}>{c.name}{c.activity ? ` (${c.activity})` : ''}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" onClick={() => openCoachDialog()}><Plus className="w-4 h-4" /></Button>
                </div>
              </div>

              {isAdmin && branches.length > 0 && (
                <div>
                  <Label>{t('الفرع', 'Branch')}</Label>
                  <Select value={bk.branch_id || ''} onValueChange={v => setBk(prev => ({ ...prev, branch_id: v }))}>
                    <SelectTrigger data-testid="select-booking-branch"><SelectValue placeholder={t('اختر الفرع', 'Select branch')} /></SelectTrigger>
                    <SelectContent>
                      {branches.map(b => <SelectItem key={b.id} value={b.id}>{ar ? (b.name_ar || b.name) : (b.name || b.name_ar)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-md border p-3">
                <div>
                  <Label>{t('اتجاه الحجز', 'Booking direction')}</Label>
                  <Select value={bk.orientation} onValueChange={v => setBk(prev => ({ ...prev, orientation: v, lane_numbers: v === 'width' ? [1, 2, 3, 4, 5] : [prev.lane_number] }))}>
                    <SelectTrigger data-testid="select-booking-orientation"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="length">{t('طول الحارة', 'Lane length')}</SelectItem>
                      <SelectItem value="width">{t('عرض المسبح', 'Pool width')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>{bk.orientation === 'width' ? t('الحارات التي يقطعها حجز العرض', 'Lanes crossed by width booking') : t('اختر حارة أو أكثر', 'Select one or more lanes')}</Label>
                  <div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-pressed={bk.lane_numbers.includes(n)} className={`rounded-lg border px-3 py-2 text-sm font-medium ${bk.lane_numbers.includes(n) ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white hover:border-blue-400'}`} onClick={() => setBk(prev => { const lanes = prev.lane_numbers.includes(n) ? prev.lane_numbers.filter(x => x !== n) : [...prev.lane_numbers, n].sort(); return lanes.length ? { ...prev, lane_numbers: lanes, lane_number: lanes[0] } : prev; })}>{t(`حارة ${n}`, `Lane ${n}`)}</button>)}</div>
                  <p className="text-xs text-muted-foreground">{t('يُحفظ موعد واحد يشغل الحارات المحددة، ويُفحص التعارض في كل حارة.', 'One booking occupies the selected lanes; conflicts are checked for each lane.')}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input id="recurring" type="checkbox" className="w-4 h-4" checked={bk.recurring} onChange={e => setBk(prev => ({ ...prev, recurring: e.target.checked }))} data-testid="checkbox-recurring" />
                <Label htmlFor="recurring">{t('حجز متكرر (أسبوعي)', 'Recurring (weekly)')}</Label>
              </div>

              {!bk.recurring ? (
                <div>
                  <Label>{t('التاريخ', 'Date')}</Label>
                  <Input type="date" value={bk.date} onChange={e => setBk(prev => ({ ...prev, date: e.target.value }))} data-testid="input-booking-date" />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>{t('من تاريخ', 'From')}</Label>
                      <Input type="date" value={bk.start_date} onChange={e => setBk(prev => ({ ...prev, start_date: e.target.value }))} />
                    </div>
                    <div>
                      <Label>{t('إلى تاريخ', 'To')}</Label>
                      <Input type="date" value={bk.end_date} onChange={e => setBk(prev => ({ ...prev, end_date: e.target.value }))} />
                    </div>
                  </div>
                  <div>
                    <Label>{t('أيام الأسبوع', 'Weekdays')}</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {WEEKDAYS.map(w => (
                        <button
                          key={w.key}
                          type="button"
                          onClick={() => setBk(prev => ({
                            ...prev,
                            days: prev.days.includes(w.key) ? prev.days.filter(d => d !== w.key) : [...prev.days, w.key],
                          }))}
                          className={`px-3 py-1 rounded-full text-sm border transition-colors ${bk.days.includes(w.key) ? 'bg-primary text-primary-foreground border-primary' : 'bg-muted/30 hover:bg-muted'}`}
                        >
                          {ar ? w.ar : w.en}
                        </button>
                      ))}
                    </div>
                  </div>
                  {bk.days.length > 0 && (
                    <details className="rounded-md border bg-blue-50/30 p-3 text-sm">
                      <summary className="font-medium cursor-pointer">{t('تخصيص ساعة أو عدد أطفال لكل يوم (اختياري)', 'Set a different time or child count per day (optional)')}</summary>
                      <p className="mt-2 text-xs text-muted-foreground">{t('اترك الحقول فارغة لاستخدام الوقت والعدد الموحدين بالأسفل.', 'Leave fields empty to use the shared time and count below.')}</p>
                    <div className="mt-3 rounded-md border p-3 bg-blue-50/50 space-y-2">
                      <Label>{t('مواعيد كل يوم (اتركها فارغة لاستخدام الموعد الموحد)', 'Time per weekday (leave empty to use shared time)')}</Label>
                      {WEEKDAYS.filter(w => bk.days.includes(w.key)).map(w => <div key={w.key} className="grid grid-cols-3 gap-2 items-center text-sm">
                        <span>{ar ? w.ar : w.en}</span>
                        <Select value={String(bk.day_hours[w.key] ?? 'shared')} onValueChange={v => setBk(prev => ({ ...prev, day_hours: { ...prev.day_hours, [w.key]: v === 'shared' ? undefined : Number(v) } }))} disabled={bookingSlotsLoading}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="shared">{t('الوقت الموحد', 'Shared time')}</SelectItem>
                            {bookingHourOptionsForDay(w.key).map(h => <SelectItem key={h} value={String(h)}>{hourLabel(h, ar)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <Input type="number" min="0.5" max="12" step="0.5" placeholder={t('المدة الموحدة', 'Shared duration')} value={bk.day_durations[w.key] ?? ''} onChange={e => setBk(prev => ({ ...prev, day_durations: { ...prev.day_durations, [w.key]: e.target.value === '' ? undefined : Number(e.target.value) } }))} />
                      </div>)}
                    </div>
                    <div className="mt-3 rounded-md border p-3 bg-muted/20">
                      <Label className="text-xs">{t('عدد الأفراد لكل يوم (اختياري)', 'Persons per weekday (optional)')}</Label>
                      <p className="text-[11px] text-muted-foreground mb-2">
                        {t('اتركه فارغاً لاستخدام العدد الموحد بالأسفل', 'Leave empty to use the shared count below')}
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {WEEKDAYS.filter(w => bk.days.includes(w.key)).map(w => (
                          <div key={w.key}>
                            <Label className="text-xs">{ar ? w.ar : w.en}</Label>
                            <Input
                              type="number" min="0" step="1"
                              placeholder={bk.persons_count || '0'}
                              value={bk.day_persons[w.key] ?? ''}
                              onChange={e => setBk(prev => ({ ...prev, day_persons: { ...prev.day_persons, [w.key]: e.target.value } }))}
                              data-testid={`input-day-persons-${w.key}`}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                    </details>
                  )}
                </>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label>{t('الساعة', 'Hour')}</Label>
                  <Select value={String(bk.start_hour)} onValueChange={v => setBk(prev => ({ ...prev, start_hour: Number(v) }))} disabled={bookingSlotsLoading || bookingSharedHours.length === 0}>
                    <SelectTrigger data-testid="select-booking-hour"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {bookingSharedHours.map(h => (
                        <SelectItem key={h} value={String(h)}>{hourLabel(h, ar)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t('المدة (ساعات)', 'Duration (hrs)')}</Label>
                  <Input type="number" min="0.5" step="0.5" max="12" value={bk.duration_hours} onChange={e => setBk(prev => ({ ...prev, duration_hours: e.target.value }))} data-testid="input-booking-duration" />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label>{t('طريقة التسعير', 'Pricing method')}</Label><Select value={bk.pricing_mode} onValueChange={v => setBk(prev => ({ ...prev, pricing_mode: v }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="fixed">{t('مبلغ ثابت لكل موعد', 'Fixed amount per booking')}</SelectItem><SelectItem value="hourly">{t('بالساعة', 'Per hour')}</SelectItem><SelectItem value="person">{t('بالطفل لكل ساعة', 'Per child per hour')}</SelectItem></SelectContent></Select></div>
                {bk.pricing_mode === 'fixed' && <div><Label>{t('مبلغ كل موعد', 'Amount per booking')}</Label><Input type="number" min="0" value={bk.fixed_amount} onChange={e => setBk(prev => ({ ...prev, fixed_amount: e.target.value }))} /></div>}
                {bk.pricing_mode === 'hourly' && <div><Label>{t('سعر الساعة', 'Rate/hr')}</Label><Input type="number" min="0" value={bk.hourly_rate} onChange={e => setBk(prev => ({ ...prev, hourly_rate: e.target.value }))} data-testid="input-booking-rate" /></div>}
                {bk.pricing_mode === 'person' && <div><Label>{t('سعر الطفل / ساعة', 'Rate per child/hr')}</Label><Input type="number" min="0" value={bk.person_rate} onChange={e => setBk(prev => ({ ...prev, person_rate: e.target.value }))} data-testid="input-booking-person-rate" /></div>}
              </div>
              {bk.recurring && bk.days.length > 0 && bookingSharedHours.length === 0 && <p className="text-xs text-amber-700">{t('لا توجد ساعة مشتركة للأيام والحارات المختارة. افتح «تخصيص ساعة لكل يوم» أعلاه وحدد موعدًا لكل يوم.', 'No shared hour exists for the selected days and lanes. Set a time for each day above.')}</p>}

              <div>
                <Label>{t('عدد الأطفال في الحجز (اختياري)', 'Children in this booking (optional)')}</Label>
                <Input type="number" min="0" step="1" value={bk.persons_count} onChange={e => setBk(prev => ({ ...prev, persons_count: e.target.value }))} data-testid="input-booking-persons" />
              </div>
              <details className="rounded-md border p-3 text-sm">
                <summary className="font-medium cursor-pointer">{t('تسعير إضافي وملاحظات (اختياري)', 'Extra pricing and notes (optional)')}{bk.person_rate || bk.notes ? ' •' : ''}</summary>
                <div className="mt-3 space-y-3">
                  {bk.pricing_mode === 'hourly' && <div><Label>{t('سعر إضافي للطفل / ساعة', 'Extra rate per child/hr')}</Label><Input type="number" min="0" value={bk.person_rate} onChange={e => setBk(prev => ({ ...prev, person_rate: e.target.value }))} data-testid="input-booking-person-rate" /></div>}
                  <div><Label>{t('ملاحظات', 'Notes')}</Label><Textarea rows={2} value={bk.notes} onChange={e => setBk(prev => ({ ...prev, notes: e.target.value }))} /></div>
                </div>
              </details>

              <div className="text-sm bg-muted/40 rounded-md p-3 space-y-1">
                {(() => {
                  const dur = parseFloat(bk.duration_hours) || 0;
                  const hourPart = bk.pricing_mode === 'hourly' ? (parseFloat(bk.hourly_rate) || 0) * dur : 0;
                  const personRate = parseFloat(bk.person_rate) || 0;
                  const sharedPersons = parseInt(bk.persons_count, 10) || 0;
                  // Per-weekday overrides in play?
                  const overrides = bk.recurring
                    ? WEEKDAYS.filter(w => bk.days.includes(w.key) && bk.day_persons[w.key] !== '' && bk.day_persons[w.key] != null)
                    : [];
                  if (overrides.length > 0 || (bk.recurring && Object.values(bk.day_durations || {}).some(v => v != null))) {
                    return (
                      <>
                        <div className="text-xs text-muted-foreground mb-1">{t('الإجمالي حسب اليوم:', 'Total per weekday:')}</div>
                        {WEEKDAYS.filter(w => bk.days.includes(w.key)).map(w => {
                          const raw = bk.day_persons[w.key];
                          const p = (raw === '' || raw == null) ? sharedPersons : (parseInt(raw, 10) || 0);
                          const dayDur = Number(bk.day_durations[w.key] ?? dur);
                          const total = bk.pricing_mode === 'fixed' ? (parseFloat(bk.fixed_amount) || 0) : (bk.pricing_mode === 'hourly' ? (parseFloat(bk.hourly_rate) || 0) * dayDur : 0) + p * personRate * dayDur;
                          return (
                            <div key={w.key} className="flex justify-between text-xs">
                              <span>{ar ? w.ar : w.en} ({p} {t('فرد', 'persons')})</span>
                              <span className="font-bold">{total.toLocaleString()} {t('ريال', 'SAR')}</span>
                            </div>
                          );
                        })}
                      </>
                    );
                  }
                  const personPart = bk.pricing_mode === 'fixed' ? 0 : sharedPersons * personRate * dur;
                  return (
                    <>
                      {personPart > 0 && (
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>{t('الساعات:', 'Hours:')} {hourPart.toLocaleString()}</span>
                          <span>{t('الأفراد:', 'Persons:')} {personPart.toLocaleString()}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>{t('إجمالي كل حجز:', 'Total per booking:')}</span>
                        <span className="font-bold">{(bk.pricing_mode === 'fixed' ? (parseFloat(bk.fixed_amount) || 0) : hourPart + personPart).toLocaleString()} {t('ريال', 'SAR')}</span>
                      </div>
                    </>
                  );
                })()}
              </div>

              {conflicts && (
                <div className="border border-amber-300 bg-amber-50 rounded-md p-3 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-800">
                    <AlertTriangle className="w-4 h-4" />{t('توجد تعارضات في المواعيد:', 'Schedule conflicts found:')}
                  </div>
                  <ul className="text-xs text-amber-800 space-y-1 pr-4 list-disc">
                    {conflicts.slice(0, 8).map((c, i) => <li key={i}>{c.date}: {c.description}</li>)}
                    {conflicts.length > 8 && <li>{t(`و ${conflicts.length - 8} تعارضات أخرى...`, `and ${conflicts.length - 8} more...`)}</li>}
                  </ul>
                  {conflicts.every(c => c.type === 'level') ? <label className="flex items-center gap-2 text-xs font-medium text-amber-900"><input type="checkbox" checked={overrideLevels} onChange={e => setOverrideLevels(e.target.checked)} />{t('تجاوز تعارض مواعيد الأكاديمية وحفظ الحجز', 'Override academy schedule conflicts and save booking')}</label> : <div className="text-xs text-amber-700">{t('غيّر الحارة أو الوقت لحل التعارض قبل الحفظ.', 'Change the lane or time before saving.')}</div>}
                </div>
              )}
              {preview && <div className={`rounded-md border p-3 text-sm ${preview.available ? 'border-green-300 bg-green-50 text-green-800' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>
                <div className="font-semibold">{t(`معاينة ${preview.dates.length} موعد`, `Preview of ${preview.dates.length} bookings`)}</div>
                <div className="text-xs mt-1 max-h-32 overflow-y-auto space-y-1">
                  {(preview.occurrences || []).map(o => <div key={o.date} className={o.has_conflict ? 'text-red-700' : ''}>
                    {o.date} · {hourLabel(o.start_hour, ar)} · {o.duration_hours} {t('ساعة', 'hours')} · {o.has_conflict ? t('متعارض', 'Conflict') : t('متاح', 'Available')}
                  </div>)}
                </div>
              </div>}
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => { setShowBooking(false); setConflicts(null); }}>{t('إغلاق', 'Close')}</Button>
              <Button variant="outline" onClick={previewBooking} disabled={saving} data-testid="button-preview-booking">{t('معاينة التوفر', 'Preview availability')}</Button>
              <Button onClick={submitBooking} disabled={saving || (!preview?.available && !(overrideLevels && conflicts?.length && conflicts.every(c => c.type === 'level')))} data-testid="button-save-booking">
                {saving && <Loader2 className="w-4 h-4 animate-spin ml-1" />}{t('حفظ الحجز', 'Save booking')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!scheduleBooking} onOpenChange={o => { if (!o) setScheduleBooking(null); }}>
          <DialogContent className="max-w-md" dir={ar ? 'rtl' : 'ltr'}>
            <DialogHeader><DialogTitle>{t('تعديل موعد الحجز والحارة', 'Edit booking time and lane')}</DialogTitle></DialogHeader>
            {scheduleBooking && scheduleForm && <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{scheduleBooking.coach_name} · {scheduleBooking.date}</p>
              <div>
                <Label>{t('ساعة البداية', 'Start hour')}</Label>
                <Select value={String(scheduleForm.start_hour)} onValueChange={v => { setScheduleForm(p => ({ ...p, start_hour: Number(v) })); setScheduleConflicts([]); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Array.from({ length: 24 }, (_, i) => i).map(h => <SelectItem key={h} value={String(h)}>{hourLabel(h, ar)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>{t('الاتجاه', 'Direction')}</Label><Select value={scheduleForm.orientation} onValueChange={v => { setScheduleForm(p => ({ ...p, orientation: v, lane_numbers: v === 'width' ? [1, 2, 3, 4, 5] : [p.lane_number] })); setScheduleConflicts([]); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
                    <SelectItem value="length">{t('طول', 'Length')}</SelectItem><SelectItem value="width">{t('عرض', 'Width')}</SelectItem>
                  </SelectContent>
                </Select></div>
              </div>
              <div><Label>{t('الحارات المختارة', 'Selected lanes')}</Label><div className="flex gap-2 flex-wrap">
                {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-pressed={scheduleForm.lane_numbers.includes(n)} className={`rounded-lg border px-3 py-2 text-sm ${scheduleForm.lane_numbers.includes(n) ? 'border-blue-600 bg-blue-600 text-white' : ''}`} onClick={() => { setScheduleForm(p => { const lanes = p.lane_numbers.includes(n) ? p.lane_numbers.filter(x => x !== n) : [...p.lane_numbers, n].sort(); return lanes.length ? { ...p, lane_numbers: lanes, lane_number: lanes[0] } : p; }); setScheduleConflicts([]); }}>{t(`حارة ${n}`, `Lane ${n}`)}</button>)}
              </div></div>
              {scheduleBooking.recurring_group_id && <div><Label>{t('نطاق التعديل', 'Change scope')}</Label><Select value={scheduleForm.scope} onValueChange={v => setScheduleForm(p => ({ ...p, scope: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
                  <SelectItem value="one">{t('هذا الموعد فقط', 'This booking only')}</SelectItem>
                  <SelectItem value="future">{t('هذا الموعد وكل المواعيد القادمة في السلسلة', 'This and all future bookings in the series')}</SelectItem>
                </SelectContent>
              </Select></div>}
              {scheduleConflicts.length > 0 && <div className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{scheduleConflicts.slice(0, 8).map((c, i) => <div key={i}>{c.date}: {c.description}</div>)}</div>}
              {scheduleConflicts.length > 0 && scheduleConflicts.every(c => c.type === 'level') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!scheduleForm.force} onChange={e => setScheduleForm(p => ({ ...p, force: e.target.checked }))} />{t('تجاوز تعارض مواعيد الأكاديمية', 'Override academy schedule conflicts')}</label>}
            </div>}
            <DialogFooter><Button variant="outline" onClick={() => setScheduleBooking(null)}>{t('إلغاء', 'Cancel')}</Button><Button onClick={saveScheduleEdit} disabled={saving || (scheduleForm?.orientation === 'width' && !scheduleForm?.lane_numbers?.length)}>{t('حفظ الموعد', 'Save time')}</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ===== Edit booking persons dialog ===== */}
        <Dialog open={!!editBooking} onOpenChange={(o) => { if (!o) setEditBooking(null); }}>
          <DialogContent className="max-w-sm" dir={ar ? 'rtl' : 'ltr'}>
            <DialogHeader><DialogTitle>{editCountOnly ? t('تعديل عدد الأطفال لهذه الحصة', 'Edit children in this session') : t('تعديل العدد والسعر', 'Edit count and price')}</DialogTitle></DialogHeader>
            {editBooking && (
              <div className="space-y-3">
                <div className="text-xs text-muted-foreground bg-muted/40 rounded-md p-2">
                  {editBooking.coach_name} — {editBooking.date} ({WEEKDAY_AR[editBooking.weekday] || editBooking.weekday}) — {hourLabel(editBooking.start_hour, ar)} — {t('حارة', 'Lane')} {(editBooking.lane_numbers?.length ? editBooking.lane_numbers : [editBooking.lane_number]).filter(Boolean).join('، ')}
                </div>
                {editCountOnly && <p className="text-xs text-blue-700">{t('سيتغير عدد هذه الحصة فقط، ولن تتغير أعداد الحصص الأخرى.', 'Only this session count will change; other sessions stay unchanged.')}</p>}
                <div className={`grid gap-3 ${editCountOnly ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  <div>
                    <Label>{editCountOnly ? t('عدد الأطفال في هذه الحصة', 'Children in this session') : t('عدد الأفراد', 'Persons')}</Label>
                    <Input
                      type="number" min="0" step="1" autoFocus
                      value={editForm.persons_count}
                      onChange={e => setEditForm(p => ({ ...p, persons_count: e.target.value }))}
                      data-testid="input-edit-persons"
                    />
                  </div>
                  {!editCountOnly && <div>
                    <Label>{t('سعر الفرد / ساعة', 'Rate per person/hr')}</Label>
                    <Input
                      type="number" min="0"
                      value={editForm.person_rate}
                      onChange={e => setEditForm(p => ({ ...p, person_rate: e.target.value }))}
                      data-testid="input-edit-person-rate"
                    />
                  </div>}
                </div>
                {!editCountOnly && editBooking.pricing_mode === 'fixed' && <div><Label>{t('مبلغ الموعد الثابت', 'Fixed booking amount')}</Label><Input type="number" min="0" value={editForm.fixed_amount} onChange={e => setEditForm(p => ({ ...p, fixed_amount: e.target.value }))} /></div>}
                {(() => {
                  const dur = editBooking.duration_hours || 1;
                  const hourPart = editBooking.pricing_mode === 'fixed' || editBooking.pricing_mode === 'person' ? 0 : (editBooking.hourly_rate || 0) * dur;
                  const personPart = editBooking.pricing_mode === 'fixed' ? 0 : (parseInt(editForm.persons_count, 10) || 0) * (parseFloat(editForm.person_rate) || 0) * dur;
                  const nextTotal = editBooking.pricing_mode === 'fixed' ? (parseFloat(editForm.fixed_amount) || 0) : hourPart + personPart;
                  return (
                    <div className="text-sm bg-muted/40 rounded-md p-3 space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>{t('الساعات:', 'Hours:')} {hourPart.toLocaleString()}</span>
                        <span>{t('الأفراد:', 'Persons:')} {personPart.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('الإجمالي الجديد:', 'New total:')}</span>
                        <span className="font-bold">{nextTotal.toLocaleString()} {t('ريال', 'SAR')}</span>
                      </div>
                      {nextTotal !== (editBooking.total_amount || 0) && (
                        <div className="text-[11px] text-muted-foreground">
                          {t(`الإجمالي الحالي: ${(editBooking.total_amount || 0).toLocaleString()}`, `Current total: ${(editBooking.total_amount || 0).toLocaleString()}`)}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setEditBooking(null)}>{t('إلغاء', 'Cancel')}</Button>
              <Button onClick={submitEditBooking} disabled={saving} data-testid="button-save-edit-booking">
                {saving && <Loader2 className="w-4 h-4 animate-spin ml-1" />}{t('حفظ', 'Save')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!detailCoach} onOpenChange={open => { if (!open) setDetailCoach(null); }}>
          <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto" dir={ar ? 'rtl' : 'ltr'}>
            <DialogHeader><DialogTitle>{detailCoach?.name} · {t('الحجوزات والتفاصيل', 'Bookings and details')}</DialogTitle></DialogHeader>
            {detailCoach && <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-2 text-sm">
                <div><span className="text-muted-foreground">{t('الجوال', 'Phone')}: </span><strong dir="ltr">{detailCoach.phone || '—'}</strong></div>
                <div><span className="text-muted-foreground">{t('النشاط', 'Activity')}: </span><strong>{detailCoach.activity || '—'}</strong></div>
                <div><span className="text-muted-foreground">{t('الفرع', 'Branch')}: </span><strong>{branchName(detailCoach.branch_id) || '—'}</strong></div>
                <div><span className="text-muted-foreground">{t('سعر الساعة', 'Rate/hr')}: </span><strong>{(detailCoach.hourly_rate || 0).toLocaleString()}</strong></div>
                {detailCoach.notes && <div className="sm:col-span-2"><span className="text-muted-foreground">{t('ملاحظات', 'Notes')}: </span>{detailCoach.notes}</div>}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-center text-sm">
                <div className="rounded-lg bg-slate-50 p-3"><strong className="block text-lg">{detailCoach.bookings_count || 0}</strong>{t('حجوزات', 'Bookings')}</div>
                <div className="rounded-lg bg-slate-50 p-3"><strong className="block text-lg">{detailCoach.total_hours || 0}</strong>{t('ساعات', 'Hours')}</div>
                <div className="rounded-lg bg-green-50 p-3"><strong className="block text-lg">{(detailCoach.total_amount || 0).toLocaleString()}</strong>{t('الإجمالي', 'Total')}</div>
                <div className="rounded-lg bg-amber-50 p-3"><strong className="block text-lg">{(detailCoach.unpaid_amount || 0).toLocaleString()}</strong>{t('غير مدفوع', 'Unpaid')}</div>
              </div>
              <div className="flex items-center justify-between gap-2"><h3 className="font-bold">{t('حجوزات المدرب', 'Coach bookings')}</h3><Button size="sm" variant="outline" onClick={() => { setDetailCoach(null); openCoachDialog(detailCoach); }}>{t('تعديل المدرب', 'Edit coach')}</Button></div>
              {coachBookingsLoading ? <p className="p-4 text-center text-muted-foreground">{t('جارٍ تحميل الحجوزات...', 'Loading bookings...')}</p> : coachBookings.length === 0 ? <p className="p-4 text-center text-muted-foreground">{t('لا توجد حجوزات مسجلة لهذا المدرب', 'No bookings for this coach')}</p> :
                <div className="max-h-80 space-y-2 overflow-y-auto">
                  {coachBookings.map(b => <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                    <div><strong>{b.date}</strong> · {hourLabel(b.start_hour, ar)} · {t(`حارة ${b.lane_number || '—'}`, `Lane ${b.lane_number || '—'}`)}<div className="text-muted-foreground">{branchName(b.branch_id)} · {b.duration_hours || 1} {t('ساعة', 'hours')} · {b.persons_count || 0} {t('أطفال', 'children')}</div></div>
                    <div className="flex items-center gap-2"><Badge variant="outline">{b.status === 'cancelled' ? t('ملغي', 'Cancelled') : b.payment_status === 'paid' ? t('مدفوع', 'Paid') : t('غير مدفوع', 'Unpaid')}</Badge><strong>{(b.total_amount || 0).toLocaleString()}</strong></div>
                  </div>)}
                </div>}
            </div>}
          </DialogContent>
        </Dialog>

        {/* ===== Coach dialog ===== */}
        <Dialog open={showCoach} onOpenChange={setShowCoach}>
          <DialogContent className="max-w-md" dir={ar ? 'rtl' : 'ltr'}>
            <DialogHeader><DialogTitle>{editingCoachId ? t('تعديل مدرب', 'Edit coach') : t('مدرب خارجي جديد', 'New external coach')}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>{t('الاسم', 'Name')} *</Label>
                <Input value={coachForm.name} onChange={e => setCoachForm(p => ({ ...p, name: e.target.value }))} data-testid="input-coach-name" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>{t('الجوال', 'Phone')}</Label>
                  <Input dir="ltr" value={coachForm.phone} onChange={e => setCoachForm(p => ({ ...p, phone: e.target.value }))} data-testid="input-coach-phone" />
                </div>
                <div>
                  <Label>{t('النشاط', 'Activity')}</Label>
                  <Input value={coachForm.activity} onChange={e => setCoachForm(p => ({ ...p, activity: e.target.value }))} placeholder={t('كرة قدم، سباحة...', 'Football, Swimming...')} />
                </div>
              </div>
              <div>
                <Label>{t('سعر الساعة الافتراضي', 'Default hourly rate')}</Label>
                <Input type="number" min="0" value={coachForm.hourly_rate} onChange={e => setCoachForm(p => ({ ...p, hourly_rate: e.target.value }))} data-testid="input-coach-rate" />
              </div>
              {isAdmin && !editingCoachId && branches.length > 0 && (
                <div>
                  <Label>{t('الفرع', 'Branch')}</Label>
                  <Select value={coachForm.branch_id || ''} onValueChange={v => setCoachForm(p => ({ ...p, branch_id: v }))}>
                    <SelectTrigger><SelectValue placeholder={t('اختر الفرع', 'Select branch')} /></SelectTrigger>
                    <SelectContent>
                      {branches.map(b => <SelectItem key={b.id} value={b.id}>{ar ? (b.name_ar || b.name) : (b.name || b.name_ar)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label>{t('ملاحظات', 'Notes')}</Label>
                <Textarea rows={2} value={coachForm.notes} onChange={e => setCoachForm(p => ({ ...p, notes: e.target.value }))} />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setShowCoach(false)}>{t('إلغاء', 'Cancel')}</Button>
              <Button onClick={submitCoach} disabled={saving} data-testid="button-save-coach">
                {saving && <Loader2 className="w-4 h-4 animate-spin ml-1" />}{t('حفظ', 'Save')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ===== Payment dialog ===== */}
        <Dialog open={showPayment} onOpenChange={setShowPayment}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" dir={ar ? 'rtl' : 'ltr'}>
            <DialogHeader><DialogTitle>{t('تسجيل دفعة تأجير', 'Record rental payment')}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>{t('المدرب', 'Coach')}</Label>
                <Select value={payCoach} onValueChange={v => { setPayCoach(v); setSelectedIds(new Set()); loadUnpaid(v); }}>
                  <SelectTrigger data-testid="select-payment-coach"><SelectValue placeholder={t('اختر المدرب', 'Select coach')} /></SelectTrigger>
                  <SelectContent>
                    {coaches.map(c => <SelectItem key={c.id} value={c.id}>{c.name}{c.unpaid_amount ? ` — ${t('عليه', 'owes')} ${c.unpaid_amount.toLocaleString()}` : ''}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {payCoach && (
                <div className="border rounded-md max-h-56 overflow-y-auto">
                  {unpaidBookings.length === 0 && <div className="p-4 text-center text-sm text-muted-foreground">{t('لا توجد حجوزات غير مدفوعة', 'No unpaid bookings')}</div>}
                  {unpaidBookings.map(b => (
                    <label key={b.id} className="flex items-center gap-2 p-2 border-b last:border-b-0 hover:bg-muted/30 cursor-pointer text-sm">
                      <input type="checkbox" className="w-4 h-4" checked={selectedIds.has(b.id)} onChange={() => toggleId(b.id)} />
                      <span className="font-mono text-xs">{b.date}</span>
                      <span>{WEEKDAY_AR[b.weekday] || b.weekday}</span>
                      <span>{hourLabel(b.start_hour, ar)}</span>
                      <span className="mr-auto font-bold">{(b.total_amount || 0).toLocaleString()}</span>
                    </label>
                  ))}
                </div>
              )}

              {unpaidBookings.length > 0 && (
                <div className="flex justify-between items-center text-sm">
                  <button
                    type="button"
                    className="text-primary underline"
                    onClick={() => setSelectedIds(selectedIds.size === unpaidBookings.length ? new Set() : new Set(unpaidBookings.map(b => b.id)))}
                  >
                    {selectedIds.size === unpaidBookings.length ? t('إلغاء تحديد الكل', 'Unselect all') : t('تحديد الكل', 'Select all')}
                  </button>
                  <div className="font-bold text-lg">{selectedTotal.toLocaleString()} {t('ريال', 'SAR')}</div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>{t('طريقة الدفع', 'Method')}</Label>
                  <Select value={payMethod} onValueChange={setPayMethod}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map(m => <SelectItem key={m.value} value={m.value}>{ar ? m.ar : m.en}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t('تاريخ الدفع', 'Payment date')}</Label>
                  <Input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} />
                </div>
              </div>
              <div>
                <Label>{t('ملاحظات', 'Notes')}</Label>
                <Textarea rows={2} value={payNotes} onChange={e => setPayNotes(e.target.value)} />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setShowPayment(false)}>{t('إلغاء', 'Cancel')}</Button>
              <Button onClick={submitPayment} disabled={saving || selectedIds.size === 0} data-testid="button-save-payment">
                {saving && <Loader2 className="w-4 h-4 animate-spin ml-1" />}{t('تسجيل وطباعة الإيصال', 'Record & print receipt')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
