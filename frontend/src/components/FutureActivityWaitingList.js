import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useNavigate } from 'react-router-dom';
import { whatsappAPI } from '../services/api';
import { toWhatsAppNumber, whatsappChatUrl } from '../utils/whatsapp';

export default function FutureActivityWaitingList({ activities, branches }) {
  const { selectedBranchId, user } = useAuth();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const ar = language === 'ar';
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [activityId, setActivityId] = useState('');
  const [manualActivity, setManualActivity] = useState('');
  const [branchId, setBranchId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState(false);
  const today = new Date().toLocaleDateString('en-CA');
  const currentBranch = selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : (!user?.is_admin ? user?.branch_id || '' : '');
  const load = async () => {
    setLoading(true); setError(false);
    try {
      const response = await axios.get('/api/operations/future-activities/waiting', { params: currentBranch ? { branch_filter: currentBranch } : {} });
      setRows(response.data || []);
    } catch { setError(true); } finally { setLoading(false); }
  };
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(timer);
  }, [selectedBranchId, user?.id]);
  const submit = async e => {
    e.preventDefault(); setSaving(true);
    try {
      await axios.post('/api/operations/future-activities/waiting', { member_id: memberId.trim() || null, name: name.trim(), phone: phone.trim(), activity_id: activityId === 'manual' ? null : activityId, activity_name: activityId === 'manual' ? manualActivity.trim() : null, branch_id: currentBranch || branchId || null, start_date: startDate || null, notes });
      setMemberId(''); setName(''); setPhone(''); setNotes(''); await load();
      toast.success(ar ? 'أُضيف طلب الانتظار' : 'Waiting request added');
    } catch (e) { toast.error(e.response?.data?.detail || (ar ? 'تعذر إضافة الطلب' : 'Could not add request')); }
    finally { setSaving(false); }
  };
  const remove = async id => {
    setSaving(true);
    try { await axios.delete(`/api/operations/future-activities/waiting/${encodeURIComponent(id)}`); await load(); }
    catch (e) { toast.error(e.response?.data?.detail || (ar ? 'تعذر إزالة الطلب' : 'Could not remove request')); }
    finally { setSaving(false); }
  };
  const openSavedChat = async row => {
    const number = toWhatsAppNumber(row.phone);
    if (!number || !row.branch_id) return;
    try {
      const response = await whatsappAPI.getCloudInboxConversations(row.branch_id, false, false, number.slice(-9));
      const conversation = (response.data?.conversations || []).find(item =>
        item.branch_id === row.branch_id && toWhatsAppNumber(item.phone) === number
      );
      if (conversation) {
        navigate(`/admin/whatsapp?conversation=${encodeURIComponent(conversation.id)}&branch=${encodeURIComponent(row.branch_id)}`);
      } else {
        toast.info(ar ? 'لا توجد محادثة مسجلة لهذا الرقم بعد. استخدم زر واتساب لبدء محادثة.' : 'No saved chat for this number yet. Use WhatsApp to start one.');
      }
    } catch {
      toast.error(ar ? 'تعذر فتح محادثة النظام الآن' : 'Could not open the saved chat');
    }
  };
  const visibleActivities = activities.filter(a => !a.branch_id || a.branch_id === (currentBranch || branchId) || (!currentBranch && !branchId));
  return <section className="rounded-xl border bg-white p-4 shadow-sm" aria-label={ar ? 'قائمة انتظار الأنشطة القادمة' : 'Upcoming activity waiting list'}>
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div><h2 className="text-lg font-bold">{ar ? 'قائمة انتظار الأنشطة القادمة' : 'Upcoming activity waiting list'}</h2><p className="text-sm text-muted-foreground">{ar ? 'يمكن تسجيل الاهتمام بنشاط غير متاح الآن، بدون عضوية أو موعد بداية محدد.' : 'Record interest in an activity that is not available yet, without membership or a known start date.'}</p></div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={load} disabled={loading} className="rounded border px-3 py-1 text-sm disabled:opacity-50">{ar ? 'تحديث' : 'Refresh'}</button>
        <span className="rounded-full bg-orange-100 px-3 py-1 text-sm font-semibold text-orange-800">{rows.length} {ar ? 'طلب' : 'requests'}</span>
        {rows.some(row => row.invoice_match?.found) && <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800">{rows.filter(row => row.invoice_match?.found).length} {ar ? 'لهم فواتير لاحقة' : 'with later invoices'}</span>}
      </div>
    </div>
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 items-end">
      <label className="text-sm">{ar ? 'اسم الشخص' : 'Name'}<input required minLength={2} className="mt-1 w-full rounded border p-2" value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="text-sm">{ar ? 'رقم الجوال' : 'Mobile number'}<input required type="tel" inputMode="tel" className="mt-1 w-full rounded border p-2" value={phone} onChange={e => setPhone(e.target.value)} /></label>
      <label className="text-sm">{ar ? 'رقم العضوية (إن وجد)' : 'Member code (optional)'}<input className="mt-1 w-full rounded border p-2" value={memberId} onChange={e => setMemberId(e.target.value)} /></label>
      <div className="text-sm"><span>{ar ? 'النشاط المطلوب' : 'Requested activity'}</span><div className="mt-1 flex gap-2"><button type="button" className={`rounded border px-3 py-2 ${activityId !== 'manual' ? 'border-orange-500 bg-orange-50' : ''}`} onClick={() => setActivityId('')}>{ar ? 'نشاط موجود' : 'Existing'}</button><button type="button" className={`rounded border px-3 py-2 ${activityId === 'manual' ? 'border-orange-500 bg-orange-50' : ''}`} onClick={() => setActivityId('manual')}>{ar ? 'نشاط غير متاح حاليًا' : 'Not available yet'}</button></div></div>
      {activityId === 'manual' ? <label className="text-sm">{ar ? 'اسم النشاط المطلوب' : 'Requested activity name'}<input required maxLength={150} className="mt-1 w-full rounded border p-2" value={manualActivity} onChange={e => setManualActivity(e.target.value)} /></label> : <label className="text-sm">{ar ? 'اختر نشاطًا موجودًا' : 'Select existing activity'}<select required className="mt-1 w-full rounded border p-2" value={activityId} onChange={e => setActivityId(e.target.value)}><option value="">{ar ? 'اختر النشاط' : 'Select activity'}</option>{visibleActivities.map(a => <option key={a.id} value={a.id}>{ar ? a.name_ar || a.name : a.name || a.name_ar}</option>)}</select></label>}
      {!currentBranch && <label className="text-sm">{ar ? 'الفرع' : 'Branch'}<select required className="mt-1 w-full rounded border p-2" value={branchId} onChange={e => { setBranchId(e.target.value); if (activityId !== 'manual') setActivityId(''); }}><option value="">{ar ? 'اختر الفرع' : 'Select branch'}</option>{branches.map(b => <option key={b.id} value={b.id}>{ar ? b.name_ar || b.name : b.name || b.name_ar}</option>)}</select></label>}
      <label className="text-sm">{ar ? 'تاريخ البداية المتوقع (اختياري)' : 'Expected start date (optional)'}<input type="date" min={today} className="mt-1 w-full rounded border p-2" value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
      <label className="text-sm">{ar ? 'ملاحظة' : 'Note'}<input maxLength={500} className="mt-1 w-full rounded border p-2" value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <button disabled={saving} className="rounded bg-orange-600 px-4 py-2 text-white disabled:opacity-50">{ar ? 'إضافة للانتظار' : 'Add to waiting list'}</button>
    </form>
    {loading && <p className="mt-3 text-sm">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p>}
    {error && <button type="button" className="mt-3 text-red-700" onClick={load}>{ar ? 'تعذر التحميل — أعد المحاولة' : 'Could not load — Retry'}</button>}
    {!loading && !error && <div className="mt-4 space-y-2">
      {rows.length === 0 && <p className="text-sm text-muted-foreground">{ar ? 'لا توجد طلبات انتظار للأنشطة القادمة.' : 'No upcoming activity waiting requests.'}</p>}
      {rows.map((r, i) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-slate-50 p-3 text-sm">
        <div><strong>{i + 1}. {r.member_name}</strong> {r.phone && <span className="text-muted-foreground"> — {r.phone}</span>} {r.member_code && <span className="text-muted-foreground">({r.member_code})</span>}<span className="mx-2">—</span>{r.activity_name}{!r.activity_id && <span className="mx-1 rounded bg-blue-100 px-2 py-0.5 text-xs text-blue-800">{ar ? 'نشاط غير متاح حاليًا' : 'Not available yet'}</span>}<span className="mx-2">—</span>{r.start_date ? <time>{r.start_date}</time> : <span className="text-muted-foreground">{ar ? 'الموعد لم يحدد' : 'Date not set'}</span>}{r.invoice_match?.found && <p className="mt-1 text-sm font-semibold text-green-700">{ar ? 'صدرت فاتورة لاحقًا لنفس رقم الجوال في هذا الفرع' : 'A later invoice has the same phone in this branch'}{r.invoice_match.invoice_number ? ` · #${r.invoice_match.invoice_number}` : ''}{r.invoice_match.created_at ? ` · ${r.invoice_match.created_at.slice(0, 10)}` : ''}{r.invoice_match.id && <button type="button" className="ms-2 underline" onClick={() => navigate(`/admin/invoices?view=${encodeURIComponent(r.invoice_match.id)}`)}>{ar ? 'عرض الفاتورة' : 'View invoice'}</button>}</p>}{r.notes && <p className="text-muted-foreground">{r.notes}</p>}</div>
        <div className="flex flex-wrap items-center gap-3">
          {r.phone && <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => openSavedChat(r)}>{ar ? 'شات النظام' : 'Saved chat'}</button>}
          {r.phone && <a className="font-medium text-green-700 hover:underline" href={whatsappChatUrl(r.phone)} target="_blank" rel="noopener noreferrer">{ar ? 'واتساب' : 'WhatsApp'}</a>}
          <button type="button" disabled={saving} className="text-red-700 disabled:opacity-50" onClick={() => remove(r.id)}>{ar ? 'إزالة من الانتظار' : 'Remove'}</button>
        </div>
      </div>)}
    </div>}
  </section>;
}
