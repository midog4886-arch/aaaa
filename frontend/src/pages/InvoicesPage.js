import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import PaymentLinksPanel from '../components/PaymentLinksPanel';
import { Layout } from '../components/Layout';
import { Card, CardContent } from '../components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { invoicesAPI, membersAPI, activitiesAPI, exportAPI, productsAPI, branchesAPI, registrationFormsAPI, creditNotesAPI, levelsAPI, coachesAPI } from '../services/api';
import { toast } from 'sonner';
import {
  Plus, Search, Eye, Printer, Receipt, CheckCircle, XCircle, Clock,
  Filter, MessageSquare, X, Trash2, RotateCcw, FileSpreadsheet, Edit,
  FileText, RefreshCcw, ArrowRightCircle, CreditCard, Check, Circle
} from 'lucide-react';
import { COMPANY_INFO } from './invoices/constants';
import { calcEndDate } from './invoices/hooks/useInvoiceForm';
import { useInvoiceForm } from './invoices/hooks/useInvoiceForm';
import { useInvoiceActions } from './invoices/hooks/useInvoiceActions';
import { useViewInvoiceHandlers } from './invoices/hooks/useViewInvoiceHandlers';
import { useRegFormState } from './invoices/hooks/useRegFormState';
import { useQRCardPrint } from './invoices/hooks/useQRCardPrint';
import { useMemberCardPrint } from './invoices/hooks/useMemberCardPrint';
import { AddMemberDialog } from './invoices/components/dialogs/AddMemberDialog';
import { CreateEditInvoiceDialog } from './invoices/components/dialogs/CreateEditInvoiceDialog';
import { ViewInvoiceDialog } from './invoices/components/dialogs/ViewInvoiceDialog';
import { RefundDialog } from './invoices/components/dialogs/RefundDialog';
import { InvoiceBalanceDialog } from './invoices/components/dialogs/InvoiceBalanceDialog';
import { InvoiceConsentDialog } from './invoices/components/dialogs/InvoiceConsentDialog';
import { ViewCreditNoteDialog } from './invoices/components/dialogs/ViewCreditNoteDialog';
import { RegFormsPasswordDialog } from './invoices/components/dialogs/RegFormsPasswordDialog';
import { RegistrationFormDialog } from './invoices/components/dialogs/RegistrationFormDialog';
import { ViewRegFormDialog } from './invoices/components/dialogs/ViewRegFormDialog';
import { EditRegFormDialog } from './invoices/components/dialogs/EditRegFormDialog';
import { QRCardDialog } from './invoices/components/dialogs/QRCardDialog';
import { CardPrintDialog } from './invoices/components/dialogs/CardPrintDialog';
import { RegFormCardPrintDialog } from './invoices/components/dialogs/RegFormCardPrintDialog';

import { verifyOperationPassword } from '../utils/operationPassword';

const getInvoiceMemberId = (invoice) => invoice.member_id || (invoice.items || []).find(item => item.member_id)?.member_id;

export const InvoicesPage = () => {
  const { t, language } = useLanguage();
  const { user, selectedBranchId, isAdmin } = useAuth();
  const canRefund = isAdmin || (user?.permissions || []).includes('invoices-refund');
  const printRef = useRef();
  const invoiceTableTopRef = useRef(null);

  const [invoices, setInvoices] = useState([]);
  const [members, setMembers] = useState([]);
  const [activities, setActivities] = useState([]);
  const [branches, setBranches] = useState([]);
  const [levels, setLevels] = useState([]);
  const [coaches, setCoaches] = useState([]);
  const [products, setProducts] = useState([]);
  const [registrationForms, setRegistrationForms] = useState([]);
  const [creditNotes, setCreditNotes] = useState([]);
  const [loyaltySettings, setLoyaltySettings] = useState(null);
  const [loyaltyLevelSettings, setLoyaltyLevelSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const loadSequenceRef = useRef(0);
  const lastAutoRefreshRef = useRef(0);
  const displayedBranchRef = useRef(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [balanceInvoice, setBalanceInvoice] = useState(null);
  const [consentInvoice, setConsentInvoice] = useState(null);
  const [filterRenewalOnly, setFilterRenewalOnly] = useState(false);
  const [filterActivity, setFilterActivity] = useState('all');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [showAdvancedSearch, setShowAdvancedSearch] = useState(false);
  const [activeTab, setActiveTab] = useState('invoices');
  const [invoicePage, setInvoicePage] = useState(1);
  const invoicesPerPage = 30;

  const [isAddMemberDialogOpen, setIsAddMemberDialogOpen] = useState(false);
  const [addMemberSource, setAddMemberSource] = useState('invoice');
  const [newMemberData, setNewMemberData] = useState({ name_ar: '', name: '', age: '', guardian_name_ar: '', guardian_name: '', phone: '', nationality: '', preferred_language: '', is_vip: false });

  const [showRegFormsPasswordDialog, setShowRegFormsPasswordDialog] = useState(false);
  const [regFormsPasswordInput, setRegFormsPasswordInput] = useState('');
  const [regFormsPasswordAction, setRegFormsPasswordAction] = useState('forms');

  const loadData = async (invoicesOnly = false) => {
    const sequence = ++loadSequenceRef.current;
    lastAutoRefreshRef.current = Date.now();
    const branchKey = selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : 'all';
    if (displayedBranchRef.current !== branchKey) {
      displayedBranchRef.current = branchKey;
      setInvoices([]);
      setLoading(true);
    }
    const branchParams = selectedBranchId && selectedBranchId !== 'all' ? { branch_filter: selectedBranchId } : {};
    try {
      const invRes = await invoicesAPI.getAll(branchParams);
      if (sequence === loadSequenceRef.current) setInvoices(invRes.data || []);
    } catch {
      if (sequence === loadSequenceRef.current) toast.error(t('error'));
    } finally {
      if (sequence === loadSequenceRef.current) setLoading(false);
    }
    if (invoicesOnly === true) return;
    // The invoice list is usable before form, member, and settings lookups finish.
    const supplemental = [
      [membersAPI.getAll({ ...branchParams, exclude_photo: true }), setMembers],
      [activitiesAPI.getAll(branchParams), setActivities],
      [productsAPI.getAll(branchParams), setProducts],
      [branchesAPI.getAll(), setBranches],
      [registrationFormsAPI.getAll(branchParams), setRegistrationForms],
      [creditNotesAPI.getAll(branchParams), setCreditNotes],
      [levelsAPI.getAll(branchParams), setLevels],
      [coachesAPI.getAll({ exclude_photo: true }), setCoaches],
      [fetch('/api/loyalty/settings/points').then(r => r.ok ? r.json() : null), setLoyaltySettings, null],
      [fetch('/api/loyalty/settings/levels').then(r => r.ok ? r.json() : null), setLoyaltyLevelSettings, null],
    ];
    await Promise.allSettled(supplemental.map(async ([request, setter, fallback = []]) => {
      const result = await request;
      if (sequence === loadSequenceRef.current) setter(result?.data ?? result ?? fallback);
    }));
  };

  useEffect(() => { loadData(); }, [selectedBranchId]);

  useEffect(() => {
    const refreshWhenReturning = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastAutoRefreshRef.current < 60_000) return;
      loadData(true);
    };
    window.addEventListener('focus', refreshWhenReturning);
    document.addEventListener('visibilitychange', refreshWhenReturning);
    return () => {
      window.removeEventListener('focus', refreshWhenReturning);
      document.removeEventListener('visibilitychange', refreshWhenReturning);
    };
  }, [selectedBranchId]);

  const handleConsentStatusChange = useCallback((invoiceId, consent) => {
    setInvoices(current => current.map(inv => inv.id === invoiceId ? {
      ...inv,
      consent_signed: Boolean(consent.signed && !consent.needs_resign),
      consent_needs_resign: Boolean(consent.signed && consent.needs_resign),
      consent_family: Boolean(consent.family_signed),
    } : inv));
  }, []);

  const location = useLocation();
  const navigate = useNavigate();
  const handledViewIdRef = useRef(null);

  const getBranchName = (branchId) => {
    if (!branchId) return language === 'ar' ? 'الفرع الرئيسي' : 'Main Branch';
    const branch = branches.find(b => b.id === branchId);
    return branch?.name_ar || branch?.name || branchId;
  };

  const getStatusBadge = (status) => {
    const map = {
      paid: { label: t('paid'), icon: CheckCircle, cls: 'bg-green-500/15 text-green-600 border-green-500/30' },
      pending: { label: t('unpaid'), icon: Clock, cls: 'bg-amber-500/15 text-amber-600 border-amber-500/30' },
      partial: { label: language === 'ar' ? 'مدفوعة جزئيًا' : 'Partially paid', icon: Clock, cls: 'bg-orange-500/15 text-orange-700 border-orange-500/30' },
      cancelled: { label: t('cancelled'), icon: XCircle, cls: 'bg-red-500/15 text-red-600 border-red-500/30' },
      refunded: { label: language === 'ar' ? 'مسترجع' : 'Refunded', icon: RefreshCcw, cls: 'bg-purple-500/15 text-purple-600 border-purple-500/30' },
      partially_refunded: { label: language === 'ar' ? 'مسترجع جزئياً' : 'Partially Refunded', icon: RefreshCcw, cls: 'bg-purple-500/15 text-purple-600 border-purple-500/30' }
    };
    const { label, icon: Icon, cls } = map[status] || map.pending;
    return <Badge variant="outline" className={cls}><Icon className="w-3 h-3 me-1" />{label}</Badge>;
  };

  const todayRiyadh = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  const filteredInvoices = useMemo(() => invoices.filter(inv => {
    const matchSearch = !searchTerm || inv.member_name?.toLowerCase().includes(searchTerm.toLowerCase()) || inv.id?.includes(searchTerm) || inv.customer_phone?.includes(searchTerm);
    const matchStatus = filterStatus === 'all' || (filterStatus === 'due' ? ['pending', 'partial'].includes(inv.status) && ((inv.total || 0) - (inv.paid_amount || 0)) > 0 : inv.status === filterStatus);
    const isRenewalInv = inv.is_renewal || (inv.notes || '').includes('تجديد');
    const matchRenewal = !filterRenewalOnly || isRenewalInv;
    const matchActivity = filterActivity === 'all' || inv.items?.some(item => item.activity_id === filterActivity);
    const invDate = inv.created_at ? inv.created_at.split('T')[0] : '';
    const matchStart = !filterStartDate || invDate >= filterStartDate;
    const matchEnd = !filterEndDate || invDate <= filterEndDate;
    return matchSearch && matchStatus && matchRenewal && matchActivity && matchStart && matchEnd;
  }).sort((a, b) => filterStatus === 'due' ? Number(Boolean(b.payment_due_date && b.payment_due_date < todayRiyadh)) - Number(Boolean(a.payment_due_date && a.payment_due_date < todayRiyadh)) : 0), [invoices, searchTerm, filterStatus, filterRenewalOnly, filterActivity, filterStartDate, filterEndDate, todayRiyadh]);
  const invoicePageCount = Math.max(1, Math.ceil(filteredInvoices.length / invoicesPerPage));
  const visibleInvoicePage = Math.min(invoicePage, invoicePageCount);
  const visibleInvoices = useMemo(() => filteredInvoices.slice((visibleInvoicePage - 1) * invoicesPerPage, visibleInvoicePage * invoicesPerPage), [filteredInvoices, visibleInvoicePage]);
  useEffect(() => { setInvoicePage(1); }, [selectedBranchId, searchTerm, filterStatus, filterRenewalOnly, filterActivity, filterStartDate, filterEndDate]);

  const qrCardHook = useQRCardPrint({ language });
  const { isQRCardDialogOpen, setIsQRCardDialogOpen, qrCardMember, setQrCardMember, qrCardSubscription, setQrCardSubscription, handleOpenQRCard, handlePrintQRCard, handleSendQRCardWhatsApp } = qrCardHook;

  const memberCardHook = useMemberCardPrint({ members, branches, language });
  const { showCardPrintDialog, setShowCardPrintDialog, cardPrintMember, showRegFormCardPrintDialog, setShowRegFormCardPrintDialog, regFormCardData, setRegFormCardData, handleOpenCardPrint, handleStickerPrint, handleRegFormStickerPrint, handlePrintRegFormCard } = memberCardHook;

  const invoiceActions = useInvoiceActions({ loadData, language, t, isAdmin, getBranchName, setInvoices });
  const {
    selectedInvoice, setSelectedInvoice, qrCode, isViewDialogOpen, setIsViewDialogOpen,
    isRefundDialogOpen, setIsRefundDialogOpen, refundType, setRefundType,
    refundAmount, setRefundAmount, refundReason, setRefundReason, refundSaving,
    isViewCreditNoteDialogOpen, setIsViewCreditNoteDialogOpen, selectedCreditNote,
    handleViewInvoice, handleMarkPaid, handleRestoreInvoice, handleCancelInvoice,
    handleDeleteInvoice, openRefundDialog, handleRefund,
    handleViewCreditNote, handleDeleteCreditNote, handlePrintCreditNote,
    handleExportAllData, handleToggleInvoiceCheck,
  } = invoiceActions;

  const regFormHook = useRegFormState({
    activities, products, levels, selectedBranchId, language, t, loadData,
    loyaltySettings, loyaltyLevelSettings, branches, getBranchName,
    setRegistrationForms
  });

  const invoiceForm = useInvoiceForm({
    members, activities, products, levels, selectedBranchId, language, t, loadData,
    setIsViewDialogOpen, setIsAddMemberDialogOpen, setAddMemberSource,
    setQrCardMember, setQrCardSubscription, setIsQRCardDialogOpen
  });

  const [langOverride, setLangOverride] = useState(null);
  useEffect(() => { setLangOverride(null); }, [selectedInvoice?.id]);
  const viewHandlers = useViewInvoiceHandlers({
    selectedInvoice, printRef, qrCode, loyaltySettings, loyaltyLevelSettings,
    language, t, getBranchName, setIsViewDialogOpen, langOverride, branches
  });

  const { isCreateDialogOpen, setIsCreateDialogOpen, pendingDraft, setPendingDraft, continueDraft, startFreshInvoice,
    isEditMode, selectedMember, setSelectedMember, invoiceItems, setInvoiceItems,
    notes, setNotes, paymentMethod, setPaymentMethod, splitEnabled, setSplitEnabled, paymentSplit, setPaymentSplit, saving, setSaving, couponCode, setCouponCode, appliedCoupon, setAppliedCoupon,
    couponDiscount, setCouponDiscount, marketerDiscount, marketerDiscountPercent, setMarketerDiscountPercent, marketerName, setMarketerName,
    validatingCoupon, itemType, setItemType, feeEditUnlocked,
    levelCapacityWarnings, levelSelectorState, customerNameAr, setCustomerNameAr,
    customerPhone, setCustomerPhone, customerAddress, setCustomerAddress, MAIN_ACTIVITIES_FOR_LEVELS, groupedLevelsForSelector, getGroupedLevelsForDays,
    parseActivityForLevel, subtotal, vatAmount, totalBeforeDiscount, totalDiscount, total, handleMemberSelect, addProductToInvoice,
    addActivityToInvoice, validateCoupon, removeCoupon, clearScopedCoupon, updateItemFee, updateItemDate, updateItemWeeks, removeItem, updateItemSchedule,
    updateItemLevel, handleAcceptFullLevel, handleRejectFullLevel, initLevelSelector, selectLevelActivity, selectLevelTime,
    goBackLevelSelector, resetLevelSelector, unlockFeeEdit, handleCreateInvoice, openEditDialog, closeCreateDialog,
    openCreateDialog, setRegistrationRequestId
  } = invoiceForm;

  const { savingPdf, handleSaveAsPdf, handleSendWhatsApp, handlePrint } = viewHandlers;

  // Auto-open an invoice when navigated here with ?view=<invoice_id> (e.g. from global search).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const viewId = params.get('view');
    if (!viewId || loading) return;
    if (handledViewIdRef.current === viewId) return;
    const inv = invoices.find(i => i.id === viewId || String(i.invoice_number) === String(viewId));
    handledViewIdRef.current = viewId;
    // Direct links may target an old invoice outside the loaded page or a
    // different branch. Fetch by ID in that case; the API enforces access.
    const open = inv ? Promise.resolve(inv) : invoicesAPI.getById(viewId).then(response => response.data);
    open.then(record => {
      handleViewInvoice(record);
      params.delete('view');
      const next = params.toString();
      navigate({ pathname: location.pathname, search: next ? `?${next}` : '' }, { replace: true });
    }).catch(() => { handledViewIdRef.current = null; });
  }, [location.search, loading, invoices, handleViewInvoice, navigate, location.pathname]);

  const { isRegistrationFormDialogOpen, setIsRegistrationFormDialogOpen, isViewRegFormDialogOpen, setIsViewRegFormDialogOpen,
    isEditRegFormDialogOpen, setIsEditRegFormDialogOpen, selectedRegForm, editRegFormId, regFormData, setRegFormData,
    regFormItems, setRegFormItems, regFormDiscount, setRegFormDiscount, regFormNotes, setRegFormNotes, regFormPaymentMethod,
    setRegFormPaymentMethod, regFormCouponCode, setRegFormCouponCode, regFormAppliedCoupon, setRegFormAppliedCoupon,
    regFormCouponDiscount, setRegFormCouponDiscount, regFormItemType, setRegFormItemType,
    regFormLevelWarnings, regFormLevelSelectorState,
    addActivityToRegForm, addProductToRegForm, removeActivityFromRegForm, initRegFormLevelSelector, selectRegFormLevelActivity,
    selectRegFormLevelTime, goBackRegFormLevelSelector, resetRegFormLevelSelector, updateRegFormItemLevel,
    handleAcceptRegFormFullLevel, handleRejectRegFormFullLevel, validateRegFormCoupon, closeRegistrationFormDialog, closeEditRegFormDialog,
    handlePrintNewRegistrationForm, handleSaveRegistrationFormOnly, handleConvertFormToInvoice, handleDeleteRegForm,
    handleViewRegForm, handleSaveRegFormPdf, handlePrintViewedRegForm, handleSendRegFormWhatsApp, handleEditRegForm, handleSaveEditedRegForm,
    handleToggleRegFormCheck
  } = regFormHook;

  // Marketer (affiliate) carried in from a referred registration request. Stored
  // so the quick-created member is tagged; the discount is auto-applied server-side.
  const [prefillMarketerId, setPrefillMarketerId] = useState('');
  // Branch the visitor registered on via the public link — the quick-created
  // member must land on that branch, not the admin's current branch filter.
  const [prefillBranchId, setPrefillBranchId] = useState('');
  // True while the auto-opened quick-add dialog is showing registration-request
  // data. If the staff dismisses it without saving (e.g. the member already
  // exists), the prefilled name/phone and branch override must be cleared so a
  // later unrelated quick-create can't inherit the wrong person/branch.
  const [prefillAddMemberActive, setPrefillAddMemberActive] = useState(false);

  const handleAddMemberDialogOpenChange = (open) => {
    setIsAddMemberDialogOpen(open);
    if (!open && prefillAddMemberActive) {
      setPrefillAddMemberActive(false);
      setPrefillBranchId('');
      setPrefillMarketerId('');
      setNewMemberData({ name_ar: '', name: '', age: '', guardian_name_ar: '', guardian_name: '', phone: '', nationality: '', preferred_language: '', is_vip: false });
    }
  };

  // Prefill the invoice creation dialog when arriving from a public registration request
  useEffect(() => {
    let raw = null;
    try { raw = sessionStorage.getItem('prefill_registration'); } catch (e) { raw = null; }
    if (!raw) return;
    try { sessionStorage.removeItem('prefill_registration'); } catch (e) {}
    let data;
    try { data = JSON.parse(raw); } catch (e) { return; }
    if (!data) return;
    setSelectedMember(null);
    setRegistrationRequestId(data.request_id || '');
    setCustomerNameAr(data.customer_name || '');
    setCustomerPhone(data.customer_phone || '');
    // Prefill the quick-add member form with the visitor's data and open it
    // right away: a subscription invoice must be linked to a member, so guide
    // the staff to confirm the new member first instead of hitting the
    // "invoice must be linked to a member" error at save time.
    setNewMemberData((prev) => ({
      ...prev,
      name_ar: data.customer_name || '',
      phone: data.customer_phone || '',
      nationality: data.nationality || prev.nationality || '',
      age: data.age || '',
    }));
    if (data.branch_id) setPrefillBranchId(data.branch_id);
    if (data.notes) setNotes(data.notes);
    if (data.expected_start_date) {
      setInvoiceItems((prev) => prev.map(item => item.is_product ? item : { ...item, start_date: data.expected_start_date }));
    }
    if (data.marketer_id) setPrefillMarketerId(data.marketer_id);
    if (data.marketer_discount_percent) setMarketerDiscountPercent(Number(data.marketer_discount_percent) || 0);
    if (data.marketer_name) setMarketerName(data.marketer_name);
    setIsCreateDialogOpen(true);
    setAddMemberSource('invoice');
    setPrefillAddMemberActive(true);
    setIsAddMemberDialogOpen(true);
    const marketerNote = data.marketer_name
      ? (language === 'ar'
          ? ` — مُحال من المسوّق ${data.marketer_name}${data.marketer_discount_percent ? ` وسيُطبّق خصم ${data.marketer_discount_percent}% تلقائياً على أول فاتورة` : ''}`
          : ` — referred by ${data.marketer_name}${data.marketer_discount_percent ? `, a ${data.marketer_discount_percent}% discount will be applied automatically on the first invoice` : ''}`)
      : '';
    toast.info((language === 'ar'
      ? 'تم تحميل بيانات طلب التسجيل — احفظ العضو الجديد أولاً ثم أكمل الفاتورة، وبعدها احذف الطلب من قائمة طلبات التسجيل'
      : 'Registration request loaded — save the new member first, complete the invoice, then delete the request from the queue') + marketerNote);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTabChange = (tab) => {
    if (tab === 'forms') { setRegFormsPasswordAction('forms'); setRegFormsPasswordInput(''); setShowRegFormsPasswordDialog(true); return; }
    setActiveTab(tab);
  };

  const handleRegFormsPasswordConfirm = async () => {
    const ok = await verifyOperationPassword('reg_forms', regFormsPasswordInput, selectedBranchId);
    if (!ok) { toast.error(language === 'ar' ? 'كلمة المرور غير صحيحة' : 'Incorrect password'); setRegFormsPasswordInput(''); return; }
    setShowRegFormsPasswordDialog(false); setRegFormsPasswordInput('');
    if (regFormsPasswordAction === 'create') { setIsRegistrationFormDialogOpen(true); }
    else { setActiveTab('forms'); }
  };

  const handleCreateMember = async () => {
    if (!newMemberData.name_ar || !newMemberData.phone) { toast.error(language === 'ar' ? 'أدخل الاسم ورقم الجوال' : 'Enter name and phone'); return; }
    if (!newMemberData.nationality || !newMemberData.nationality.trim()) { toast.error(language === 'ar' ? 'اختر الجنسية' : 'Select nationality'); return; }
    if (!['ar', 'en'].includes(newMemberData.preferred_language)) { toast.error(language === 'ar' ? 'اختر لغة المشترك' : 'Select member language'); return; }
    setSaving(true);
    try {
      const itemsToUse = addMemberSource === 'registration' ? regFormItems : invoiceItems;
      const memberActivities = itemsToUse.filter(item => !item.is_product && item.activity_id).map(item => ({ activity_id: item.activity_id, activity_name: item.activity_name, start_date: item.start_date || new Date().toISOString().split('T')[0], end_date: item.end_date || new Date(Date.now() + 30*24*60*60*1000).toISOString().split('T')[0], fee: item.fee || 0, status: 'active', coach_id: '', schedule: item.schedule || '', training_days: item.training_days || [], training_time: item.training_time || '', day_times: item.day_times || {} }));
      const res = await membersAPI.quickCreate({ ...newMemberData, age: parseInt(newMemberData.age) || 0, activities: memberActivities, branch_id: prefillBranchId || (selectedBranchId !== 'all' ? selectedBranchId : null), marketer_id: prefillMarketerId || '' });
      const memRes = await membersAPI.getAll({ exclude_photo: true }); setMembers(memRes.data);
      if (addMemberSource === 'registration') { setRegFormData({ ...regFormData, customer_name: res.data.name_ar, customer_phone: res.data.phone }); }
      else { setSelectedMember(res.data); setCustomerNameAr(res.data.name_ar); setCustomerPhone(res.data.phone); }
      setIsAddMemberDialogOpen(false); setNewMemberData({ name_ar: '', name: '', age: '', guardian_name_ar: '', guardian_name: '', phone: '', nationality: '', preferred_language: '', is_vip: false });
      setPrefillMarketerId('');
      setPrefillBranchId('');
      setPrefillAddMemberActive(false);
      toast.success(language === 'ar' ? 'تم إضافة العضو وحفظه في قائمة الأعضاء' : 'Member added and saved to members list');
    } catch (e) {
      const detail = e?.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : t('error'));
    } finally { setSaving(false); }
  };

  if (loading) return <Layout title={t('invoices')}><div className="flex items-center justify-center h-64"><div className="spinner" /></div></Layout>;

  return (
    <Layout title={t('invoices')}>
      <div className="space-y-6" data-testid="invoices-page">
        <PaymentLinksPanel invoices={invoices} branchId={selectedBranchId} />
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
            <div className="flex flex-1 flex-wrap gap-3 w-full sm:w-auto items-center">
              <div className="relative flex-1 min-w-[160px] sm:max-w-xs">
                <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input placeholder={language === 'ar' ? 'بحث...' : 'Search...'} value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="ps-10" />
              </div>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{language === 'ar' ? 'الكل' : 'All'}</SelectItem>
                  <SelectItem value="pending">{t('unpaid')}</SelectItem>
                  <SelectItem value="partial">{language === 'ar' ? 'مدفوعة جزئيًا' : 'Partially paid'}</SelectItem>
                  <SelectItem value="due">{language === 'ar' ? 'مبالغ مستحقة' : 'Balances due'}</SelectItem>
                  <SelectItem value="paid">{t('paid')}</SelectItem>
                  <SelectItem value="cancelled">{t('cancelled')}</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant={filterRenewalOnly ? 'default' : 'outline'}
                className={filterRenewalOnly ? 'bg-purple-600 hover:bg-purple-700 text-white' : 'border-purple-300 text-purple-700 hover:bg-purple-50'}
                onClick={() => setFilterRenewalOnly(v => !v)}
                title={language === 'ar' ? 'عرض فواتير التجديد فقط' : 'Show renewal invoices only'}
                data-testid="filter-renewal-only-btn"
              >
                <RefreshCcw className="w-4 h-4 me-1" />
                {language === 'ar' ? 'تجديد فقط' : 'Renewals'}
              </Button>
              <Button variant="outline" onClick={() => setShowAdvancedSearch(!showAdvancedSearch)}><Filter className="w-4 h-4" /></Button>
              <div className="flex flex-wrap items-center gap-2" data-testid="inline-date-filter">
                <Label className="whitespace-nowrap text-muted-foreground">{t('from')}</Label>
                <Input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} className="w-36 sm:w-40" data-testid="filter-date-from" />
                <Label className="whitespace-nowrap text-muted-foreground">{t('to')}</Label>
                <Input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} className="w-36 sm:w-40" data-testid="filter-date-to" />
                {(filterStartDate || filterEndDate) && (
                  <Button variant="ghost" size="icon" onClick={() => { setFilterStartDate(''); setFilterEndDate(''); }} title={language === 'ar' ? 'مسح فلتر التاريخ' : 'Clear date filter'} data-testid="clear-date-filter-btn"><X className="w-4 h-4" /></Button>
                )}
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              {isAdmin && (<>
              <Button variant="outline" onClick={handleExportAllData} data-testid="export-all-btn"><FileSpreadsheet className="w-4 h-4 me-2" />{language === 'ar' ? 'تصدير Excel' : 'Export Excel'}</Button>
              <Button variant="outline" onClick={() => { const token = localStorage.getItem('token'); window.open(exportAPI.invoicesPdf() + `&token=${token}`, '_blank'); }}><FileSpreadsheet className="w-4 h-4 me-2" />{language === 'ar' ? 'تصدير PDF' : 'Export PDF'}</Button>
              </>)}
              <Button onClick={() => openCreateDialog()} data-testid="create-invoice-btn"><Plus className="w-4 h-4 me-2" />{t('create_invoice')}</Button>
            </div>
          </div>
          {showAdvancedSearch && (
            <Card className="p-4">
              <div className="flex flex-wrap gap-4 items-end">
                <div className="space-y-2"><Label>{t('activity_name')}</Label>
                  <Select value={filterActivity} onValueChange={setFilterActivity}><SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="all">{language === 'ar' ? 'الكل' : 'All'}</SelectItem>
                      {(activities || []).filter(a => a.id).map(a => <SelectItem key={a.id} value={a.id}>{language === 'ar' ? a.name_ar : a.name}</SelectItem>)}
                    </SelectContent></Select></div>
                <div className="space-y-2"><Label>{t('from')}</Label><Input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} className="h-14 text-lg w-48" /></div>
                <div className="space-y-2"><Label>{t('to')}</Label><Input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} className="h-14 text-lg w-48" /></div>
                <Button onClick={loadData}><Search className="w-4 h-4 me-2" />{t('search')}</Button>
              </div>
            </Card>
          )}
        </div>

        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList>
            <TabsTrigger value="invoices"><Receipt className="w-4 h-4 me-2" />{t('invoices')}</TabsTrigger>
            <TabsTrigger value="credit_notes"><RefreshCcw className="w-4 h-4 me-2" />{language === 'ar' ? 'إشعارات الدائن' : 'Credit Notes'}</TabsTrigger>
          </TabsList>

          <TabsContent value="invoices">
            <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="invoice-balance-summary">
              <button type="button" onClick={() => setFilterStatus('due')} className="rounded-xl border bg-white p-3 text-start text-sm">مبالغ مستحقة<strong className="block text-xl text-amber-700">{invoices.filter(i => ['pending', 'partial'].includes(i.status)).reduce((sum, i) => sum + Math.max(0, (i.total || 0) - (i.paid_amount || 0)), 0).toFixed(2)} ر.س</strong></button>
              <button type="button" onClick={() => setFilterStatus('partial')} className="rounded-xl border bg-white p-3 text-start text-sm">مدفوعة جزئيًا<strong className="block text-xl">{invoices.filter(i => i.status === 'partial').length}</strong></button>
              <button type="button" onClick={() => setFilterStatus('due')} className="rounded-xl border bg-white p-3 text-start text-sm">متأخرة عن موعد السداد<strong className="block text-xl text-red-600">{invoices.filter(i => ['pending', 'partial'].includes(i.status) && i.payment_due_date && i.payment_due_date < todayRiyadh).length}</strong></button>
            </div>
            {filterRenewalOnly && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-purple-200 bg-purple-50 px-4 py-2 text-sm text-purple-800" data-testid="renewal-summary-bar">
                <RefreshCcw className="w-4 h-4" />
                <span className="font-semibold">
                  {language === 'ar'
                    ? `${filteredInvoices.length} فاتورة تجديد — الإجمالي ${filteredInvoices.reduce((s, inv) => s + (inv.total || 0), 0).toFixed(2)} ر.س`
                    : `${filteredInvoices.length} renewal invoice(s) — total ${filteredInvoices.reduce((s, inv) => s + (inv.total || 0), 0).toFixed(2)} SAR`}
                </span>
              </div>
            )}
            {filteredInvoices.length > invoicesPerPage && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>{language === 'ar' ? `عرض ${(visibleInvoicePage - 1) * invoicesPerPage + 1}–${Math.min(visibleInvoicePage * invoicesPerPage, filteredInvoices.length)} من ${filteredInvoices.length} فاتورة` : `Showing ${(visibleInvoicePage - 1) * invoicesPerPage + 1}–${Math.min(visibleInvoicePage * invoicesPerPage, filteredInvoices.length)} of ${filteredInvoices.length} invoices`}</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={visibleInvoicePage <= 1} onClick={() => setInvoicePage(page => Math.max(1, page - 1))}>{language === 'ar' ? 'السابق' : 'Previous'}</Button>
                <span>{visibleInvoicePage} / {invoicePageCount}</span>
                <Button variant="outline" size="sm" disabled={visibleInvoicePage >= invoicePageCount} onClick={() => setInvoicePage(page => Math.min(invoicePageCount, page + 1))}>{language === 'ar' ? 'التالي' : 'Next'}</Button>
              </div>
            </div>}
            <div ref={invoiceTableTopRef} />
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="p-3 text-start">{language === 'ar' ? 'رقم الفاتورة' : 'Invoice #'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'العميل' : 'Customer'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'المبلغ' : 'Amount'}</th>
                        <th className="p-3 text-start">{t('status')}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'التاريخ' : 'Date'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleInvoices.map(inv => (
                        <tr key={inv.id} className="border-t hover:bg-muted/30">
                          <td className="p-3">
                            <div className="flex items-center gap-2">
                              <button onClick={() => handleToggleInvoiceCheck(inv.id)} className="text-gray-400 hover:text-green-500 transition-colors">
                                {inv.is_checked ? <Check className="w-4 h-4 text-green-500" /> : <Circle className="w-4 h-4" />}
                              </button>
                              <span className="font-mono text-xs">{inv.invoice_number || inv.id?.slice(-6)}</span>
                            </div>
                          </td>
                          <td className="p-3">
                            {getInvoiceMemberId(inv) ? (
                              <button
                                type="button"
                                className="font-medium text-blue-700 hover:text-blue-900 hover:underline underline-offset-2 text-start"
                                onClick={() => {
                                  const memberId = getInvoiceMemberId(inv);
                                  navigate(`/admin/members?focus=${encodeURIComponent(memberId)}`);
                                }}
                                title={language === 'ar' ? 'فتح ملف العضو' : 'Open member profile'}
                              >
                                {inv.customer_name_ar || inv.member_name}
                              </button>
                            ) : (
                              <div className="font-medium">{inv.customer_name_ar || inv.member_name}</div>
                            )}
                            {inv.member_card_printed_at && (
                              <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700" title={inv.member_card_printed_at}>
                                <Printer className="h-3 w-3" />{language === 'ar' ? 'طُلبت طباعة الكارت' : 'Card print requested'}
                              </span>
                            )}
                            {(inv.guardian_name_ar || inv.guardian_name) && (
                              <div className="text-xs text-blue-600">{language === 'ar' ? 'ولي الأمر' : 'Guardian'}: {inv.guardian_name_ar || inv.guardian_name}</div>
                            )}
                            <div className="text-xs text-muted-foreground">{inv.customer_phone}</div>
                          </td>
                          <td className="p-3 font-semibold">{inv.total?.toFixed(2)} {language === 'ar' ? 'ر.س' : 'SAR'}{['pending', 'partial'].includes(inv.status) && <span className="block text-xs text-amber-700">المتبقي: {Math.max(0, (inv.total || 0) - (inv.paid_amount || 0)).toFixed(2)} ر.س</span>}{inv.payment_due_date && <span className="block text-xs text-muted-foreground">الاستحقاق: {inv.payment_due_date}</span>}</td>
                          <td className="p-3">
                            <div className="flex flex-col items-start gap-1">
                              {getStatusBadge(inv.status)}
                              {(inv.is_renewal || (inv.notes || '').includes('تجديد')) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-purple-100 text-purple-700" data-testid={`inv-row-renewal-${inv.invoice_number}`}>
                                  <RotateCcw className="w-3 h-3" />
                                  {language === 'ar' ? 'تجديد' : 'Renewal'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-xs text-muted-foreground whitespace-nowrap">
                            <span className="block font-medium text-foreground/80" dir="ltr" data-testid={`inv-row-date-${inv.invoice_number}`}>
                              {new Date(inv.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Riyadh' })}
                            </span>
                            <span className="block text-[11px]" dir="ltr" data-testid={`inv-row-time-${inv.invoice_number}`}>
                              {(() => {
                                const t = new Date(inv.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Riyadh' });
                                return language === 'ar' ? t.replace(/am/i, 'ص').replace(/pm/i, 'م') : t.toUpperCase();
                              })()}
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => handleViewInvoice(inv)}><Eye className="w-4 h-4" />{language === 'ar' ? 'عرض' : 'View'}</Button>
                              {(inv.items || []).some(item => !item.is_product) && <Button variant="outline" size="sm" className={`gap-1.5 ${inv.consent_signed ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : ''}`} onClick={() => setConsentInvoice(inv)}><FileText className="w-4 h-4" />{inv.consent_signed ? inv.consent_family ? (language === 'ar' ? 'استمارة عائلية موقّعة' : 'Signed family form') : (language === 'ar' ? 'استمارة موقّعة' : 'Signed form') : inv.consent_needs_resign ? (language === 'ar' ? 'إعادة توقيع الاستمارة' : 'Sign updated form') : (language === 'ar' ? 'الاستمارة' : 'Form')}</Button>}
                              {inv.status === 'paid' && getInvoiceMemberId(inv) && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => handleOpenCardPrint({ ...inv, member_id: getInvoiceMemberId(inv) })}><Printer className="w-4 h-4" />{language === 'ar' ? 'طباعة الكرت' : 'Print card'}</Button>}
                              {['pending', 'partial'].includes(inv.status) && <Button variant="outline" size="sm" onClick={() => setBalanceInvoice(inv)}>{language === 'ar' ? 'دفعة / متابعة' : 'Payment / Follow-up'}</Button>}
                              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => openEditDialog(inv)}><Edit className="w-4 h-4" />{language === 'ar' ? 'تعديل' : 'Edit'}</Button>
                              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => handleSendWhatsApp(inv)}><MessageSquare className="w-4 h-4" />{language === 'ar' ? 'واتساب' : 'WhatsApp'}</Button>
                              {inv.status === 'pending' && <Button variant="outline" size="sm" className="gap-1.5 text-green-700" onClick={() => handleMarkPaid(inv.id)}><CheckCircle className="w-4 h-4" />{language === 'ar' ? 'تسجيل الدفع' : 'Mark paid'}</Button>}
                              {inv.status === 'cancelled' && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => handleRestoreInvoice(inv.id)}><RotateCcw className="w-4 h-4" />{language === 'ar' ? 'استعادة' : 'Restore'}</Button>}
                              {inv.status === 'pending' && <Button variant="outline" size="sm" className="gap-1.5 text-orange-700" onClick={() => handleCancelInvoice(inv.id)}><XCircle className="w-4 h-4" />{language === 'ar' ? 'إلغاء' : 'Cancel'}</Button>}
                              {inv.status === 'paid' && canRefund && <Button variant="outline" size="sm" className="gap-1.5 text-purple-700" onClick={() => openRefundDialog(inv)}><RefreshCcw className="w-4 h-4" />{language === 'ar' ? 'استرداد' : 'Refund'}</Button>}
                              {isAdmin && <Button variant="outline" size="sm" className="gap-1.5 text-red-600 hover:text-red-700" onClick={() => handleDeleteInvoice(inv.id, inv.status, inv.branch_id)}><Trash2 className="w-4 h-4" />{language === 'ar' ? 'حذف' : 'Delete'}</Button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredInvoices.length === 0 && (
                        <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">{language === 'ar' ? 'لا توجد فواتير' : 'No invoices found'}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
            {filteredInvoices.length > invoicesPerPage && <nav aria-label={language === 'ar' ? 'صفحات الفواتير' : 'Invoice pages'} className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3 text-sm">
              <span>{language === 'ar' ? `عرض ${(visibleInvoicePage - 1) * invoicesPerPage + 1}–${Math.min(visibleInvoicePage * invoicesPerPage, filteredInvoices.length)} من ${filteredInvoices.length} فاتورة` : `Showing ${(visibleInvoicePage - 1) * invoicesPerPage + 1}–${Math.min(visibleInvoicePage * invoicesPerPage, filteredInvoices.length)} of ${filteredInvoices.length} invoices`}</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={visibleInvoicePage <= 1} onClick={() => { setInvoicePage(page => Math.max(1, page - 1)); invoiceTableTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{language === 'ar' ? 'السابق' : 'Previous'}</Button>
                <span>{visibleInvoicePage} / {invoicePageCount}</span>
                <Button variant="outline" size="sm" disabled={visibleInvoicePage >= invoicePageCount} onClick={() => { setInvoicePage(page => Math.min(invoicePageCount, page + 1)); invoiceTableTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{language === 'ar' ? 'التالي' : 'Next'}</Button>
              </div>
            </nav>}
          </TabsContent>

          <TabsContent value="credit_notes">
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="p-3 text-start">{language === 'ar' ? 'رقم الإشعار' : 'Credit Note #'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'الفاتورة الأصلية' : 'Original Invoice'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'العميل' : 'Customer'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'المبلغ' : 'Amount'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'التاريخ' : 'Date'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {creditNotes.map(cn => (
                        <tr key={cn.id} className="border-t hover:bg-muted/30">
                          <td className="p-3 font-mono text-xs">{cn.credit_note_number}</td>
                          <td className="p-3 font-mono text-xs">{cn.original_invoice_number}</td>
                          <td className="p-3">
                            <div className="font-medium">{cn.customer_name_ar}</div>
                            <div className="text-xs text-muted-foreground">{cn.customer_phone}</div>
                          </td>
                          <td className="p-3 font-semibold text-purple-600">{cn.refund_amount?.toFixed(2)} {language === 'ar' ? 'ر.س' : 'SAR'}</td>
                          <td className="p-3 text-xs text-muted-foreground">{new Date(cn.created_at).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-US')}</td>
                          <td className="p-3">
                            <div className="flex gap-1">
                              <Button variant="ghost" size="sm" onClick={() => handleViewCreditNote(cn)}><Eye className="w-4 h-4" /></Button>
                              <Button variant="ghost" size="sm" onClick={() => handlePrintCreditNote(cn)}><Printer className="w-4 h-4" /></Button>
                              {isAdmin && <Button variant="ghost" size="sm" onClick={() => handleDeleteCreditNote(cn.id)} className="text-red-500"><Trash2 className="w-4 h-4" /></Button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {creditNotes.length === 0 && (
                        <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">{language === 'ar' ? 'لا توجد إشعارات دائن' : 'No credit notes found'}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="forms">
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="p-3 text-start">{language === 'ar' ? 'رقم الاستمارة' : 'Form #'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'العميل' : 'Customer'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'الإجمالي' : 'Total'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'التاريخ' : 'Date'}</th>
                        <th className="p-3 text-start">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {registrationForms.map(form => (
                        <tr key={form.id} className="border-t hover:bg-muted/30">
                          <td className="p-3">
                            <div className="flex items-center gap-2">
                              <button onClick={() => handleToggleRegFormCheck(form.id)} className="text-gray-400 hover:text-green-500 transition-colors">
                                {form.is_checked ? <Check className="w-4 h-4 text-green-500" /> : <Circle className="w-4 h-4" />}
                              </button>
                              <span className="font-mono text-xs">{form.form_number || form.id?.slice(-6)}</span>
                            </div>
                          </td>
                          <td className="p-3">
                            <div className="font-medium">{form.customer_name}</div>
                            <div className="text-xs text-muted-foreground">{form.customer_phone}</div>
                          </td>
                          <td className="p-3 font-semibold">{form.total?.toFixed(2)} {language === 'ar' ? 'ر.س' : 'SAR'}</td>
                          <td className="p-3 text-xs text-muted-foreground">{new Date(form.created_at).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-US')}</td>
                          <td className="p-3">
                            <div className="flex gap-1 flex-wrap">
                              <Button variant="ghost" size="sm" onClick={() => handleViewRegForm(form)}><Eye className="w-4 h-4" /></Button>
                              <Button variant="ghost" size="sm" onClick={() => handleEditRegForm(form)}><Edit className="w-4 h-4" /></Button>
                              <Button variant="ghost" size="sm" onClick={() => handleSendRegFormWhatsApp(form)} className="text-green-500"><MessageSquare className="w-4 h-4" /></Button>
                              <Button variant="ghost" size="sm" onClick={() => handlePrintRegFormCard(form)} className="text-blue-500"><CreditCard className="w-4 h-4" /></Button>
                              <Button variant="ghost" size="sm" onClick={() => handleConvertFormToInvoice(form.id)} className="text-blue-600"><ArrowRightCircle className="w-4 h-4" /></Button>
                              {isAdmin && <Button variant="ghost" size="sm" onClick={() => handleDeleteRegForm(form.id)} className="text-red-500"><Trash2 className="w-4 h-4" /></Button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {registrationForms.length === 0 && (
                        <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">{language === 'ar' ? 'لا توجد استمارات تسجيل' : 'No registration forms found'}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <Dialog open={!!pendingDraft} onOpenChange={open => { if (!open) setPendingDraft(null); }}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>{language === 'ar' ? 'مسودة فاتورة محفوظة' : 'Saved invoice draft'}</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{language === 'ar' ? 'هل تريد استكمال المسودة أو بدء فاتورة جديدة؟' : 'Continue the draft or start a new invoice?'}</p>
            <div className="flex flex-wrap gap-2 justify-end">
              <Button variant="outline" onClick={startFreshInvoice}>{language === 'ar' ? 'فاتورة جديدة' : 'New invoice'}</Button>
              <Button onClick={continueDraft}>{language === 'ar' ? 'استكمال المسودة' : 'Continue draft'}</Button>
            </div>
          </DialogContent>
        </Dialog>

        <CreateEditInvoiceDialog
          isOpen={isCreateDialogOpen} onOpenChange={open => { if (!open) closeCreateDialog(); else setIsCreateDialogOpen(true); }}
          isEditMode={isEditMode} members={members} activities={activities} products={products} levels={levels} coaches={coaches}
          selectedMember={selectedMember} handleMemberSelect={handleMemberSelect}
          customerNameAr={customerNameAr} setCustomerNameAr={setCustomerNameAr}
          customerPhone={customerPhone} setCustomerPhone={setCustomerPhone}
          invoiceItems={invoiceItems} setInvoiceItems={setInvoiceItems}
          itemType={itemType} setItemType={setItemType}
          paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod}
          splitEnabled={splitEnabled} setSplitEnabled={setSplitEnabled}
          paymentSplit={paymentSplit} setPaymentSplit={setPaymentSplit}
          couponCode={couponCode} setCouponCode={setCouponCode}
          appliedCoupon={appliedCoupon} setAppliedCoupon={setAppliedCoupon}
          couponDiscount={couponDiscount} setCouponDiscount={setCouponDiscount}
          marketerDiscount={marketerDiscount} marketerDiscountPercent={marketerDiscountPercent} marketerName={marketerName}
          validatingCoupon={validatingCoupon} notes={notes} setNotes={setNotes}
          subtotal={subtotal} vatAmount={vatAmount} total={total}
          saving={saving}
          levelSelectorState={levelSelectorState} levelCapacityWarnings={levelCapacityWarnings}
          feeEditUnlocked={feeEditUnlocked} groupedLevelsForSelector={groupedLevelsForSelector} getGroupedLevelsForDays={getGroupedLevelsForDays}
          addActivityToInvoice={addActivityToInvoice} addProductToInvoice={addProductToInvoice} removeItem={removeItem}
          updateItemDate={updateItemDate} updateItemWeeks={updateItemWeeks} updateItemFee={updateItemFee}
          initLevelSelector={initLevelSelector} goBackLevelSelector={goBackLevelSelector} resetLevelSelector={resetLevelSelector}
          selectLevelActivity={selectLevelActivity} selectLevelTime={selectLevelTime} updateItemLevel={updateItemLevel}
          handleAcceptFullLevel={handleAcceptFullLevel} handleRejectFullLevel={handleRejectFullLevel}
          unlockFeeEdit={unlockFeeEdit} validateCoupon={validateCoupon} removeCoupon={removeCoupon}
          closeCreateDialog={closeCreateDialog} handleCreateInvoice={handleCreateInvoice}
          calcEndDate={calcEndDate} parseActivityForLevel={parseActivityForLevel}
          language={language} t={t}
        />

        <ViewInvoiceDialog
          isOpen={isViewDialogOpen} onOpenChange={setIsViewDialogOpen}
          selectedInvoice={selectedInvoice} qrCode={qrCode} printRef={printRef}
          getBranchName={getBranchName} getStatusBadge={getStatusBadge}
          onPrint={handlePrint} onSaveAsPdf={handleSaveAsPdf}
          onEdit={openEditDialog} onMarkPaid={handleMarkPaid}
          onRestoreInvoice={handleRestoreInvoice} onOpenRefund={openRefundDialog}
          onDelete={handleDeleteInvoice} canRefund={canRefund}
          savingPdf={savingPdf} saving={saving} isAdmin={isAdmin}
          langOverride={langOverride} setLangOverride={setLangOverride}
          language={language} t={t}
        />

        <RefundDialog
          isOpen={isRefundDialogOpen} onOpenChange={setIsRefundDialogOpen}
          selectedInvoice={selectedInvoice} refundType={refundType} setRefundType={setRefundType}
          refundAmount={refundAmount} setRefundAmount={setRefundAmount}
          refundReason={refundReason} setRefundReason={setRefundReason}
          saving={refundSaving} onRefund={handleRefund} language={language} t={t}
        />
        <InvoiceBalanceDialog invoice={balanceInvoice} open={Boolean(balanceInvoice)} onOpenChange={open => { if (!open) setBalanceInvoice(null); }} onChanged={loadData} />
        <InvoiceConsentDialog invoice={consentInvoice} open={Boolean(consentInvoice)} isAdmin={isAdmin} onStatusChange={handleConsentStatusChange} onOpenChange={open => { if (!open) { setConsentInvoice(null); loadData(); } }} />

        <ViewCreditNoteDialog
          isOpen={isViewCreditNoteDialogOpen} onOpenChange={setIsViewCreditNoteDialogOpen}
          selectedCreditNote={selectedCreditNote} onPrint={handlePrintCreditNote}
          language={language} t={t}
        />

        <RegFormsPasswordDialog
          isOpen={showRegFormsPasswordDialog} onOpenChange={setShowRegFormsPasswordDialog}
          passwordInput={regFormsPasswordInput} setPasswordInput={setRegFormsPasswordInput}
          onConfirm={handleRegFormsPasswordConfirm} language={language}
        />

        <RegistrationFormDialog
          isOpen={isRegistrationFormDialogOpen} onOpenChange={open => { if (!open) closeRegistrationFormDialog(); else setIsRegistrationFormDialogOpen(true); }}
          editRegFormId={null}
          members={members} activities={activities} products={products} levels={levels}
          regFormData={regFormData} setRegFormData={setRegFormData}
          regFormItems={regFormItems} setRegFormItems={setRegFormItems}
          regFormItemType={regFormItemType} setRegFormItemType={setRegFormItemType}
          regFormPaymentMethod={regFormPaymentMethod} setRegFormPaymentMethod={setRegFormPaymentMethod}
          regFormNotes={regFormNotes} setRegFormNotes={setRegFormNotes}
          regFormCouponCode={regFormCouponCode} setRegFormCouponCode={setRegFormCouponCode}
          regFormAppliedCoupon={regFormAppliedCoupon} setRegFormAppliedCoupon={setRegFormAppliedCoupon}
          regFormCouponDiscount={regFormCouponDiscount} setRegFormCouponDiscount={setRegFormCouponDiscount}
          regFormDiscount={regFormDiscount}
          regFormLevelSelectorState={regFormLevelSelectorState} regFormLevelWarnings={regFormLevelWarnings}
          addActivityToRegForm={addActivityToRegForm} addProductToRegForm={addProductToRegForm} removeActivityFromRegForm={removeActivityFromRegForm}
          initRegFormLevelSelector={initRegFormLevelSelector} goBackRegFormLevelSelector={goBackRegFormLevelSelector}
          resetRegFormLevelSelector={resetRegFormLevelSelector} selectRegFormLevelActivity={selectRegFormLevelActivity}
          selectRegFormLevelTime={selectRegFormLevelTime} updateRegFormItemLevel={updateRegFormItemLevel}
          handleAcceptRegFormFullLevel={handleAcceptRegFormFullLevel} handleRejectRegFormFullLevel={handleRejectRegFormFullLevel}
          validateRegFormCoupon={validateRegFormCoupon}
          closeRegistrationFormDialog={closeRegistrationFormDialog}
          handleSaveRegistrationFormOnly={handleSaveRegistrationFormOnly}
          handlePrintNewRegistrationForm={handlePrintNewRegistrationForm}
          calcEndDate={calcEndDate} groupedLevelsForSelector={groupedLevelsForSelector} getGroupedLevelsForDays={getGroupedLevelsForDays}
          setAddMemberSource={setAddMemberSource} setIsAddMemberDialogOpen={setIsAddMemberDialogOpen}
          coaches={coaches} selectedBranchId={selectedBranchId}
          language={language} t={t}
        />

        <ViewRegFormDialog
          isOpen={isViewRegFormDialogOpen} onOpenChange={setIsViewRegFormDialogOpen}
          selectedRegForm={selectedRegForm}
          onPrint={handlePrintViewedRegForm} onSavePdf={handleSaveRegFormPdf}
          onSendWhatsApp={handleSendRegFormWhatsApp} onEdit={handleEditRegForm}
          onConvert={id => handleConvertFormToInvoice(id)}
          language={language} t={t}
        />

        <EditRegFormDialog
          isOpen={isEditRegFormDialogOpen} onOpenChange={open => { if (!open) closeEditRegFormDialog(); }}
          regFormData={regFormData} setRegFormData={setRegFormData}
          regFormItems={regFormItems} setRegFormItems={setRegFormItems}
          regFormItemType={regFormItemType} setRegFormItemType={setRegFormItemType}
          regFormPaymentMethod={regFormPaymentMethod} setRegFormPaymentMethod={setRegFormPaymentMethod}
          regFormNotes={regFormNotes} setRegFormNotes={setRegFormNotes}
          regFormDiscount={regFormDiscount} regFormCouponDiscount={regFormCouponDiscount}
          activities={activities} products={products}
          addActivityToRegForm={addActivityToRegForm} addProductToRegForm={addProductToRegForm}
          removeActivityFromRegForm={removeActivityFromRegForm}
          closeEditRegFormDialog={closeEditRegFormDialog} handleSaveEditedRegForm={handleSaveEditedRegForm}
          language={language} t={t}
        />

        <AddMemberDialog
          isOpen={isAddMemberDialogOpen} onOpenChange={handleAddMemberDialogOpenChange}
          newMemberData={newMemberData} setNewMemberData={setNewMemberData}
          saving={saving} onSubmit={handleCreateMember} language={language} t={t}
        />

        <QRCardDialog
          isOpen={isQRCardDialogOpen} onOpenChange={open => { if (!open) { setIsQRCardDialogOpen(false); setQrCardSubscription(null); } else setIsQRCardDialogOpen(true); }}
          qrCardMember={qrCardMember} onPrint={handlePrintQRCard} onSendWhatsApp={handleSendQRCardWhatsApp} language={language}
        />

        <CardPrintDialog
          isOpen={showCardPrintDialog} onOpenChange={setShowCardPrintDialog}
          cardPrintMember={cardPrintMember} onPrint={handleStickerPrint} language={language}
        />

        <RegFormCardPrintDialog
          isOpen={showRegFormCardPrintDialog} onOpenChange={setShowRegFormCardPrintDialog}
          regFormCardData={regFormCardData} onPrint={handleRegFormStickerPrint} language={language}
        />
      </div>
    </Layout>
  );
};

export default InvoicesPage;
