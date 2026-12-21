import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import Layout from '../components/Layout';
import ChatMessageViewport from '../components/ChatMessageViewport';
import CloudVoiceComposer from '../components/CloudVoiceComposer';
import BranchAutomaticSendDialog from '../components/BranchAutomaticSendDialog';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Checkbox } from '../components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { toast } from 'sonner';
import { whatsappAPI, membersAPI, activitiesAPI, branchesAPI, messagesAPI, pushNotificationsAPI, levelsAPI } from '../services/api';
import { apiErrorMessage } from '../utils/apiErrorMessage';
import { memberMatchesSubscriptionFilter, subscriptionIsActive, subscriptionIsExpired } from '../utils/recipientSubscriptionFilter';
import {
  MessageSquare, CheckCircle2, XCircle, RefreshCw, Send, Settings, Loader2,
  PhoneCall, Bell, Eye, Users, History, Clock, Phone,
  AlertTriangle, Building2, ChevronDown, ChevronUp, Megaphone, Gift,
  Info, Mail, ArrowRight, ArrowLeft, RefreshCcw, User, Filter, Trash2,
  MessageCircle, CheckCircle, Search, X,
  Paperclip,
} from 'lucide-react';

const PROFILE_FIELD_LABELS = {
  name: { ar: 'الاسم', en: 'Name' },
  phone: { ar: 'رقم الجوال', en: 'Phone' },
  date_of_birth: { ar: 'تاريخ الميلاد', en: 'Date of birth' },
};

const cloudPhoneClassName = (memberLink) => {
  const status = typeof memberLink === 'object' ? memberLink?.status : memberLink;
  if (status === 'unique' || status === true) return 'text-orange-600';
  if (status === 'ambiguous') return 'text-amber-700';
  return 'text-muted-foreground';
};

const cloudChatDisplayName = (conversation, t) => {
  const name = String(conversation?.contact_name || '').trim();
  if (name && !name.includes('@lid') && !name.startsWith('lid@')) return name;
  const phone = String(conversation?.phone || '').trim();
  if (/^\d+$/.test(phone)) return phone;
  return t('جهة اتصال واتساب', 'WhatsApp contact');
};

const cloudMemberName = (member, isRTL) => (
  isRTL
    ? (member?.name_ar || member?.name || member?.member_code)
    : (member?.name || member?.name_ar || member?.member_code)
);

const CloudMemberAssociation = ({
  memberLink,
  isRTL,
  t,
  onOpenMember,
  onChooseMember,
  compact = false,
}) => {
  if (!memberLink || memberLink.status === 'none' || memberLink.status === 'restricted') return null;

  if (memberLink.status === 'ambiguous') {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${compact ? 'mt-1' : ''}`}>
        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900 text-xs">
          {t('رقم مشترك بين أعضاء', 'Phone shared by members')}
        </Badge>
        {onChooseMember && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={onChooseMember}
            data-testid="cloud-choose-member"
          >
            {t('اختيار العضو', 'Choose member')}
          </Button>
        )}
      </div>
    );
  }

  if (memberLink.status !== 'unique' || !memberLink.member) return null;
  const member = memberLink.member;
  const subscription = member.subscription_status;
  const subscriptionLabel = subscription === 'active'
    ? t('اشتراك نشط', 'Active subscription')
    : subscription === 'expired'
      ? t('اشتراك منتهٍ', 'Expired subscription')
      : subscription === 'none' || subscription === 'no_activity'
        ? t('لا يوجد اشتراك', 'No subscription')
        : subscription === 'inactive'
          ? t('اشتراك غير نشط', 'Inactive subscription')
        : t('حالة الاشتراك غير متاحة', 'Subscription status unavailable');
  const subscriptionClass = subscription === 'active'
    ? 'border-green-300 bg-green-50 text-green-800'
    : subscription === 'expired'
      ? 'border-red-300 bg-red-50 text-red-800'
      : 'border-muted-foreground/30 text-muted-foreground';

  return (
    <div className={`flex flex-wrap items-center gap-2 min-w-0 ${compact ? 'mt-1' : ''}`}>
      <div className="relative w-7 h-7 rounded-full bg-muted overflow-hidden shrink-0 flex items-center justify-center">
        <User className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        {member.photo && (
          <img
            src={member.photo}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            onError={(event) => { event.currentTarget.style.display = 'none'; }}
          />
        )}
      </div>
      <span className="font-medium text-sm truncate" data-testid="cloud-member-name">
        {cloudMemberName(member, isRTL)}
      </span>
      {member.member_code && (
        <Badge variant="outline" className="text-[10px] shrink-0">
          #{member.member_code}
        </Badge>
      )}
      <Badge variant="outline" className={`text-[10px] shrink-0 ${subscriptionClass}`} data-testid="cloud-member-subscription">
        {subscriptionLabel}
      </Badge>
      {onOpenMember && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          onClick={() => onOpenMember(member)}
          data-testid={`cloud-open-member-${member.id}`}
        >
          {t('فتح ملف العضو', 'Open member profile')}
        </Button>
      )}
    </div>
  );
};

const filenameFromContentDisposition = headers => {
  const disposition = headers?.['content-disposition']
    || headers?.['Content-Disposition']
    || headers?.get?.('content-disposition')
    || '';
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].replace(/^["']|["']$/g, ''));
    } catch (_) {
      // A malformed filename must not prevent the attachment from downloading.
    }
  }
  return disposition.match(/filename="?([^";]+)"?/i)?.[1] || '';
};

const extensionForMedia = (message, blob) => {
  const mime = String(message?.mime_type || message?.mime || blob?.type || '')
    .split(';')[0]
    .toLowerCase();
  const extensions = {
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/json': 'json',
    'text/plain': 'txt',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
  };
  if (extensions[mime]) return extensions[mime];
  if (message?.type === 'audio') return 'audio';
  if (message?.type === 'video') return 'mp4';
  if (message?.type === 'image') return 'jpg';
  return 'bin';
};

const cloudAttachmentFilename = (message, response) => {
  const supplied = message?.filename || message?.file_name
    || filenameFromContentDisposition(response?.headers);
  const fallback = `attachment-${String(message?.id || 'file')}`;
  const filename = String(supplied || fallback)
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '-')
    .replace(/^\.+$/, fallback)
    .slice(0, 160);
  return /\.[a-z0-9]{1,10}$/i.test(filename)
    ? filename
    : `${filename || fallback}.${extensionForMedia(message, response?.data)}`;
};

const cloudAttachmentArchiveStatus = (message) => {
  // Older outbound photo/voice records can have a local storage id from before
  // archive_status was introduced. They remain saved unless explicitly deleted.
  if (message?.archive_status === 'deleted') return 'deleted';
  if (message?.archive_status) return message.archive_status;
  return message?.media_storage_id ? 'archived' : null;
};

// Campaign records are projections of the campaign queue, not provider chat
// receipts. Keep this deliberately separate from ordinary outbound messages:
// a provider accepting a message is not evidence that it was delivered/read.
const campaignStatusKey = (value) => (
  ['pending', 'sent', 'delivered', 'read', 'failed', 'unknown', 'cancelled'].includes(value)
    ? value
    : 'unknown'
);

const isCampaignMessage = (message) => message?.source === 'campaign';
const isCampaignConversation = (conversation) => conversation?.last_source === 'campaign';

const campaignStatusLabel = (status, t) => ({
  pending: t('بانتظار الإرسال', 'Awaiting send'),
  sent: t('قبلها المزوّد (لم يتأكد وصولها)', 'Provider accepted (delivery not confirmed)'),
  delivered: t('وصلت', 'Delivered'),
  read: t('قُرئت', 'Read'),
  failed: t('فشلت', 'Failed'),
  unknown: t('لم يتأكد الإرسال', 'Send not confirmed'),
  cancelled: t('أُلغيت', 'Cancelled'),
})[campaignStatusKey(status)];

const campaignTimestampLabel = (kind, t) => ({
  queued: t('وقت الإضافة للطابور', 'Queued at'),
  sent: t('وقت قبول المزوّد', 'Provider accepted at'),
  delivered: t('وقت الوصول', 'Delivered at'),
  read: t('وقت القراءة', 'Read at'),
  failed: t('وقت الفشل', 'Failed at'),
  cancelled: t('وقت الإلغاء', 'Cancelled at'),
})[kind];

const outboundEvidenceLabel = (message, t) => {
  const receipt = String(message?.delivery_status || message?.receipt_status || '').toLowerCase();
  const status = String(message?.status || '').toLowerCase();
  if (receipt === 'read' || receipt === 'played' || status === 'read') {
    return t('قُرئت', 'Read');
  }
  if (receipt === 'delivered' || receipt === 'device' || status === 'delivered') {
    return t('وصلت', 'Delivered');
  }
  if (receipt === 'failed' || receipt === 'error' || status === 'failed') {
    return t('فشلت', 'Failed');
  }
  if (
    ['accepted', 'sent', 'server'].includes(receipt)
    || ['accepted', 'sent'].includes(status)
  ) {
    return t('قبلها المزوّد (لم يتأكد وصولها)', 'Provider accepted (delivery not confirmed)');
  }
  return null;
};

const campaignMessageTimestamp = (message) => {
  const status = campaignStatusKey(message?.status);
  const timestamps = {
    pending: ['queued', message?.queued_at],
    sent: ['sent', message?.sent_at],
    delivered: ['delivered', message?.delivered_at],
    read: ['read', message?.read_at],
  };
  // A terminal receipt gets its own receipt time when the provider supplied
  // one. Otherwise timestamp_kind may still describe an explicit earlier
  // queue/send event; it must never be replaced by created_at.
  if (timestamps[status]?.[1]) {
    return { kind: timestamps[status][0], value: timestamps[status][1] };
  }
  const timestampKind = String(message?.timestamp_kind || '').replace(/_at$/, '');
  const valuesByKind = {
    queued: message?.queued_at,
    sent: message?.sent_at,
    delivered: message?.delivered_at,
    read: message?.read_at,
    failed: message?.failed_at,
    cancelled: message?.cancelled_at,
  };
  return valuesByKind[timestampKind]
    ? { kind: timestampKind, value: valuesByKind[timestampKind] }
    : null;
};

const campaignConversationTimestamp = (conversation) => {
  const kind = String(conversation?.last_timestamp_kind || '').replace(/_at$/, '');
  const timestampByKind = {
    queued: conversation?.last_queued_at,
    sent: conversation?.last_sent_at,
    delivered: conversation?.last_delivered_at,
    read: conversation?.last_read_at,
    failed: conversation?.last_failed_at,
    cancelled: conversation?.last_cancelled_at,
  };
  if (timestampByKind[kind]) return { kind, value: timestampByKind[kind] };

  // Older projections may not include timestamp_kind. The dedicated queue and
  // send fields are still explicit evidence; never fall back to created_at or
  // last_message_at and present it as a delivery receipt.
  const status = campaignStatusKey(conversation?.last_status);
  if (status === 'pending' && conversation?.last_queued_at) {
    return { kind: 'queued', value: conversation.last_queued_at };
  }
  if (status === 'sent' && conversation?.last_sent_at) {
    return { kind: 'sent', value: conversation.last_sent_at };
  }
  return null;
};

const formatCloudTimestamp = (value, isRTL) => (
  value
    ? new Date(value).toLocaleString(isRTL ? 'ar-SA' : 'en-US', {
      dateStyle: 'short',
      timeStyle: 'short',
    })
    : ''
);

const ChangeRequestCard = ({ msg, language, onApply, onReject, disabled }) => {
  const cr = msg.change_request || {};
  const fieldKey = cr.field;
  const fieldLabel =
    language === 'ar'
      ? cr.field_label_ar || (PROFILE_FIELD_LABELS[fieldKey] || {}).ar || fieldKey
      : cr.field_label_en || (PROFILE_FIELD_LABELS[fieldKey] || {}).en || fieldKey;
  const status = msg.change_request_status;
  const isApplied = status === 'applied';
  const isRejected = status === 'rejected';
  const isResolved = isApplied || isRejected;
  const dash = '—';

  return (
    <div className="space-y-2 min-w-[260px]">
      <p className="text-sm font-medium">
        {language === 'ar' ? `طلب تعديل ${fieldLabel}` : `Requested change: ${fieldLabel}`}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-amber-200 bg-white/60 p-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {language === 'ar' ? 'القيمة الحالية' : 'Current value'}
          </p>
          <p className="text-sm break-words">{cr.current_value || dash}</p>
        </div>
        <div className="rounded-md border border-amber-300 bg-amber-100/70 p-2">
          <p className="text-[10px] uppercase tracking-wide text-amber-800">
            {language === 'ar' ? 'القيمة المطلوبة' : 'Requested value'}
          </p>
          <p className="text-sm font-medium break-words">{cr.new_value || dash}</p>
        </div>
      </div>
      {cr.reason && (
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold">{language === 'ar' ? 'السبب: ' : 'Reason: '}</span>
          {cr.reason}
        </p>
      )}
      {isApplied && (
        <div className="flex items-center gap-2 text-xs text-green-800 bg-green-100 border border-green-200 rounded-md px-2 py-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>
            {language === 'ar' ? 'تم تطبيق التعديل' : 'Change applied'}
            {msg.change_request_applied_at && (
              <span className="text-muted-foreground ms-1">
                · {new Date(msg.change_request_applied_at).toLocaleString('ar-SA')}
              </span>
            )}
          </span>
        </div>
      )}
      {isRejected && (
        <div className="flex flex-col gap-1 text-xs text-red-800 bg-red-100 border border-red-200 rounded-md px-2 py-1">
          <div className="flex items-center gap-2">
            <XCircle className="w-3.5 h-3.5" />
            <span>
              {language === 'ar' ? 'تم رفض الطلب' : 'Request rejected'}
              {msg.change_request_rejected_at && (
                <span className="text-muted-foreground ms-1">
                  · {new Date(msg.change_request_rejected_at).toLocaleString('ar-SA')}
                </span>
              )}
            </span>
          </div>
          {msg.change_request_rejection_reason && (
            <p className="text-xs">
              <span className="font-semibold">
                {language === 'ar' ? 'السبب: ' : 'Reason: '}
              </span>
              {msg.change_request_rejection_reason}
            </p>
          )}
        </div>
      )}
      {!isResolved && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => onApply(msg)}
            disabled={disabled}
            className="gap-1 h-8"
            data-testid={`button-apply-change-${msg.id}`}
          >
            <CheckCircle className="w-3.5 h-3.5" />
            {language === 'ar' ? 'تطبيق التعديل' : 'Apply change'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onReject(msg)}
            disabled={disabled}
            className="gap-1 h-8 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
            data-testid={`button-reject-change-${msg.id}`}
          >
            <XCircle className="w-3.5 h-3.5" />
            {language === 'ar' ? 'رفض الطلب' : 'Reject'}
          </Button>
        </div>
      )}
    </div>
  );
};

const HOURS = Array.from({ length: 24 }, (_, i) => {
  const ampm = i < 12 ? 'ص' : 'م';
  const h = i === 0 ? 12 : i > 12 ? i - 12 : i;
  return { value: i, label: `${h}:00 ${ampm}` };
});

export default function WhatsAppPage() {
  const { language } = useLanguage();
  const { user, token, selectedBranchId } = useAuth();
  const cloudAuthScope = token || user?.id || user?.username || 'current';
  const t = (ar, en) => language === 'ar' ? ar : en;
  const navigate = useNavigate();
  const isRTL = language === 'ar';
  const isAdmin = user?.is_admin === true;
  const [inboxLink] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    return { conversation: query.get('conversation'), branch: query.get('branch') };
  });
  const inboxLinkOpened = useRef(false);

  const [activeTab, setActiveTab] = useState('cloud_inbox');

  // ── WhatsApp Reminder Settings ──
  const [waSettings, setWaSettings] = useState({
    enabled: false, days_before: 3, days_before_2: 1, reminder_2_enabled: true,
    offsets: [
      { days: 7, enabled: true },
      { days: 3, enabled: true },
      { days: 1, enabled: true },
      { days: 0, enabled: true },
    ],
    message_template: 'مرحباً {name}،\nنذكركم بأن اشتراككم في نشاط {activity} سينتهي بتاريخ {end_date}.\nيرجى التواصل معنا للتجديد. 🏆',
    templates: {},
    manual_reminder_template: 'السلام عليكم {name}،\nنود تذكيركم بأن اشتراك ({activity}) في شركة اداء الابطال العالمية للرياضة قارب على الانتهاء بتاريخ {end_date}.\nنرجو التواصل معنا للتجديد.\nشكراً لكم 🏆',
    manual_reminder_expired_template: 'السلام عليكم {name}،\nنود إعلامكم بأن اشتراك ({activity}) في شركة اداء الابطال العالمية للرياضة قد انتهى بتاريخ {end_date}.\nنرجو التواصل معنا للتجديد.\nشكراً لكم 🏆',
    welcome_template: 'أهلاً وسهلاً {name} 🎉\nيسعدنا انضمامك إلى شركة اداء الابطال العالمية للرياضة في نشاط ({activity}).\nنتمنى لك تجربة رياضية ممتعة ومفيدة. 🏆',
    send_hour: 9,
    push_enabled: true,
    portal_enabled: true,
    push_title_template: 'تنبيه: اشتراكك ينتهي قريباً 🔔',
    push_body_template: 'اشتراكك في {activity} ينتهي خلال {days} أيام ({end_date})',
    admin_alert_enabled: false,
    admin_alert_phone: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [reminderSettingsBranchId, setReminderSettingsBranchId] = useState('');
  const [savingBranchReminder, setSavingBranchReminder] = useState(false);
  const [savingBranchNotification, setSavingBranchNotification] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [reminderPreview, setReminderPreview] = useState({
    open: false,
    loading: false,
    error: '',
    data: null,
  });
  const previewRequestRef = useRef(0);
  const [showPreview, setShowPreview] = useState(false);
  const [targetInfo, setTargetInfo] = useState({ count: 0, count_today: 0, target_date: '', count_2: 0, count_today_2: 0, target_date_2: '', reminder_2_enabled: true, loading: false });
  const [sendLogs, setSendLogs] = useState([]);
  const logRequestRef = useRef(0);
  const logBranchRef = useRef(selectedBranchId || 'all');
  logBranchRef.current = selectedBranchId || 'all';
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [showLogs, setShowLogs] = useState(false);

  // ── Manual WhatsApp Messages State ──
  const [members, setMembers] = useState([]);
  const [activities, setActivities] = useState([]);
  const [branches, setBranches] = useState([]);
  const [classReminderStops, setClassReminderStops] = useState([]);
  const [classReminderStop, setClassReminderStop] = useState({ branch_id: '', date: '', activity_id: 'all', time: '' });
  const [classReminderPreview, setClassReminderPreview] = useState(null);
  const [loadingClassReminderPreview, setLoadingClassReminderPreview] = useState(false);
  const [savingClassReminderStop, setSavingClassReminderStop] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [waMessage, setWaMessage] = useState('');
  const [waImage, setWaImage] = useState(null);
  const [waImagePreview, setWaImagePreview] = useState('');
  const [messageType, setMessageType] = useState('custom');
  const [filterActivities, setFilterActivities] = useState([]);
  const [filterBranch, setFilterBranch] = useState('all');
  const [filterDays, setFilterDays] = useState([]);
  const [subscriptionFilter, setSubscriptionFilter] = useState('active');
  const [selectAll, setSelectAll] = useState(false);
  const [expandedBranches, setExpandedBranches] = useState({});
  const [waQueue, setWaQueue] = useState([]);
  const [waQueueIdx, setWaQueueIdx] = useState(0);
  const [automaticSend, setAutomaticSend] = useState(null);
  const automaticAttemptKeys = useRef(new Map());

  // ── Portal Notifications State ──
  const [portalNotifications, setPortalNotifications] = useState([]);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifTarget, setNotifTarget] = useState('all_members');
  const [notifTargetMemberId, setNotifTargetMemberId] = useState('');
  const [notifPriority, setNotifPriority] = useState('info');
  const [notifType, setNotifType] = useState('announcement');
  const [sendingNotif, setSendingNotif] = useState(false);

  // ── Internal Messages State ──
  const [conversations, setConversations] = useState([]);
  const [selectedThread, setSelectedThread] = useState(null);
  const [threadMessages, setThreadMessages] = useState([]);
  const [threadMember, setThreadMember] = useState(null);
  const [newMsgSubject, setNewMsgSubject] = useState('');
  const [newMsgBody, setNewMsgBody] = useState('');
  const [newMsgRecipient, setNewMsgRecipient] = useState('');
  const [newMsgBroadcast, setNewMsgBroadcast] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [showCompose, setShowCompose] = useState(false);
  const [msgUnreadCount, setMsgUnreadCount] = useState(0);
  const [loadingConversations, setLoadingConversations] = useState(false);

  // ── Provider-neutral WhatsApp Inbox State ──
  const [cloudConversations, setCloudConversations] = useState([]);
  const [cloudUnreadCount, setCloudUnreadCount] = useState(0);
  const [cloudCurrentUnreadCount, setCloudCurrentUnreadCount] = useState(0);
  const [cloudNeedsReplyCount, setCloudNeedsReplyCount] = useState(0);
  const [cloudInboxView, setCloudInboxView] = useState('all');
  const [cloudSearchInput, setCloudSearchInput] = useState('');
  const [cloudSearch, setCloudSearch] = useState('');
  const [cloudBranchFilter, setCloudBranchFilter] = useState(
    (isAdmin && inboxLink.branch) || (selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : 'all')
  );
  const [selectedCloudThread, setSelectedCloudThread] = useState(null);
  const [cloudThread, setCloudThread] = useState(null);
  const [cloudMessages, setCloudMessages] = useState([]);
  const [phoneSync, setPhoneSync] = useState(null);
  const [phoneSyncSupported, setPhoneSyncSupported] = useState(true);
  const [syncingPhoneBranch, setSyncingPhoneBranch] = useState(false);
  const [markingPhoneUnread, setMarkingPhoneUnread] = useState(false);
  const phoneReadAttemptRef = useRef(null);
  const phoneBranchBusy = useRef(false);
  const [phoneHistory, setPhoneHistory] = useState(null);
  const phoneHistoryRef = useRef(null);
  const [loadingOlderPhone, setLoadingOlderPhone] = useState(false);
  const [visibleCloudChats, setVisibleCloudChats] = useState(100);
  useEffect(() => { setVisibleCloudChats(100); }, [cloudBranchFilter, cloudSearch, cloudInboxView]);
  const [cloudReply, setCloudReply] = useState('');
  const [loadingCloudInbox, setLoadingCloudInbox] = useState(false);
  const [sendingCloudReply, setSendingCloudReply] = useState(false);
  const [syncingPhoneReplies, setSyncingPhoneReplies] = useState(false);
  // These maps intentionally hold only in-flight work. They prevent an
  // effect, a poll, and a click from issuing the same safe GET together
  // without keeping data around across users or branch changes.
  const cloudConversationRequestsRef = useRef(new Map());
  const cloudThreadRequestsRef = useRef(new Map());
  const cloudMediaRequestsRef = useRef(new Map());
  const cloudBranchesRequestRef = useRef(null);
  const cloudBranchesLoadedRef = useRef(false);
  const cloudBranchesScopeRef = useRef(null);
  const cloudBranchesResetRef = useRef(false);
  const cloudInboxRequestRef = useRef(0);
  const cloudBranchFilterRef = useRef(cloudBranchFilter);
  cloudBranchFilterRef.current = cloudBranchFilter;
  const cloudInboxViewRef = useRef(cloudInboxView);
  cloudInboxViewRef.current = cloudInboxView;
  const cloudSearchRef = useRef(cloudSearch);
  cloudSearchRef.current = cloudSearch;
  if (cloudBranchesScopeRef.current !== cloudAuthScope) {
    if (cloudBranchesScopeRef.current !== null) cloudBranchesResetRef.current = true;
    cloudBranchesScopeRef.current = cloudAuthScope;
    cloudBranchesLoadedRef.current = false;
    cloudBranchesRequestRef.current = null;
  }
  const selectedCloudThreadRef = useRef(null);
  const cloudThreadRequestRef = useRef(0);
  const sendingCloudReplyRef = useRef(false);
  const syncingPhoneRepliesRef = useRef(false);
  const [cloudMediaUrls, setCloudMediaUrls] = useState({});
  const cloudMediaUrlsRef = useRef({});
  const [cloudMediaErrors, setCloudMediaErrors] = useState({});
  const cloudMediaErrorsRef = useRef({});
  cloudMediaErrorsRef.current = cloudMediaErrors;
  const [cloudMediaFilenames, setCloudMediaFilenames] = useState({});
  const [cloudExpandedImage, setCloudExpandedImage] = useState(null);
  // A delete can race with an already-running media GET. Keep this separate
  // from object URL state so a late response can never resurrect a tombstone.
  const cloudDeletedMediaIdsRef = useRef(new Set());
  const [cloudArchiveActions, setCloudArchiveActions] = useState({});
  const cloudArchiveActionRequestsRef = useRef(new Map());
  const [cloudTextRecoveryActions, setCloudTextRecoveryActions] = useState({});
  const cloudTextRecoveryRequestsRef = useRef(new Set());
  // Object URLs are intentionally cached only for the currently open
  // conversation and auth/branch scope. A 10-second detail poll must not
  // recreate them, otherwise it interrupts active audio playback.
  const cloudMediaScopeRef = useRef(null);
  const [cloudImage, setCloudImage] = useState(null);
  const [cloudImagePreviewUrl, setCloudImagePreviewUrl] = useState('');
  const [cloudImageCaption, setCloudImageCaption] = useState('');
  const [sendingCloudImage, setSendingCloudImage] = useState(false);
  const sendingCloudImageRef = useRef(false);
  const [cloudVoiceComposerBusy, setCloudVoiceComposerBusy] = useState(false);
  const cloudImageInputRef = useRef(null);
  const cloudImagePreviewUrlRef = useRef('');
  const [phoneLookup, setPhoneLookup] = useState({
    open: false,
    phone: '',
    members: [],
  });
  const phoneLookupRequestRef = useRef(0);

  // ── Push Notifications State ──
  const [pushSubscribersCount, setPushSubscribersCount] = useState(0);
  const [pushSending, setPushSending] = useState(false);
  const [pushResult, setPushResult] = useState(null);
  const [pushForm, setPushForm] = useState({ title: '', body: '', url: '/', branch_id: '' });
  const [showPushSubscribers, setShowPushSubscribers] = useState(false);
  const [pushSubscribers, setPushSubscribers] = useState([]);
  const [pushSubBranchFilter, setPushSubBranchFilter] = useState('all');
  const [loadingPushSubscribers, setLoadingPushSubscribers] = useState(false);

  // ── Activity Notification State ──
  const [actNotifActivity, setActNotifActivity] = useState('');
  const [actNotifLevel, setActNotifLevel] = useState('all');
  const [actNotifLevels, setActNotifLevels] = useState([]);
  const [actNotifAllActivities, setActNotifAllActivities] = useState([]);
  const [actNotifLoadingActivities, setActNotifLoadingActivities] = useState(false);
  const [actNotifChannel, setActNotifChannel] = useState('push');
  const [actNotifTitle, setActNotifTitle] = useState('');
  const [actNotifBody, setActNotifBody] = useState('');
  const [actNotifSending, setActNotifSending] = useState(false);
  const [actNotifMemberCount, setActNotifMemberCount] = useState(null);
  const [actNotifPriority, setActNotifPriority] = useState('info');
  const [actNotifMembers, setActNotifMembers] = useState([]);       // full member list with active status
  const [actNotifActivityMembers, setActNotifActivityMembers] = useState([]);
  const [actNotifLoadingActivityMembers, setActNotifLoadingActivityMembers] = useState(false);
  const [actNotifLoadingMembers, setActNotifLoadingMembers] = useState(false);
  const [actNotifActiveOnly, setActNotifActiveOnly] = useState(true); // filter to active subscribers
  const [actNotifShowList, setActNotifShowList] = useState(false);   // toggle member list visibility
  const [actNotifBranch, setActNotifBranch] = useState('');         // branch filter for activity notif
  const [actNotifWaProgress, setActNotifWaProgress] = useState({ done: 0, total: 0 }); // WhatsApp send progress

  const messageTemplates = {
    payment_reminder: {
      ar: 'السلام عليكم، نود تذكيركم بموعد سداد رسوم الاشتراك في شركة اداء الابطال العالمية للرياضة. نرجو التواصل معنا لمزيد من التفاصيل.',
      en: 'Hello, this is a reminder about your subscription payment at Champions Performance Academy. Please contact us for more details.'
    },
    expiry_alert: {
      ar: 'السلام عليكم، نود إعلامكم بأن اشتراككم سينتهي قريباً. يرجى التواصل معنا لتجديد الاشتراك.',
      en: 'Hello, your subscription is expiring soon. Please contact us to renew.'
    },
    promotion: {
      ar: 'السلام عليكم، نقدم لكم عروضاً خاصة في شركة اداء الابطال العالمية للرياضة. تواصلوا معنا للاستفادة!',
      en: 'Hello, we have special offers at Champions Performance Academy. Contact us to learn more!'
    }
  };

  // ── Load functions ──
  const loadWaSettings = async () => {
    try { const res = await whatsappAPI.getSettings(); setWaSettings(res.data); } catch { }
  };

  const loadSendLogs = async () => {
    const requestId = ++logRequestRef.current;
    const branch = logBranchRef.current;
    setLoadingLogs(true);
    try {
      const res = await whatsappAPI.getLogs(30, branch);
      if (requestId === logRequestRef.current && branch === logBranchRef.current) {
        setSendLogs(res.data || []);
      }
    } catch {
      if (requestId === logRequestRef.current && branch === logBranchRef.current) {
        setSendLogs([]);
        toast.error(t('تعذّر تحميل سجل إرسال الفرع', 'Could not load branch send logs'));
      }
    } finally {
      if (requestId === logRequestRef.current && branch === logBranchRef.current) setLoadingLogs(false);
    }
  };

  const loadTargetCount = async () => {
    setTargetInfo(p => ({ ...p, loading: true }));
    try { const res = await whatsappAPI.getTargetCount(); setTargetInfo({ ...res.data, loading: false }); }
    catch { setTargetInfo(p => ({ ...p, loading: false })); }
  };

  const loadMembers = async () => {
    setLoadingMembers(true);
    try {
      // Admins need the full member pool because this screen has its OWN branch
      // filter. Using the global header branch here made other branch choices
      // look empty. Non-admins remain server-scoped to their allowed branch.
      const params = !isAdmin && selectedBranchId && selectedBranchId !== 'all'
        ? { branch_filter: selectedBranchId }
        : {};
      const [mRes, aRes, bRes] = await Promise.all([
        membersAPI.getAll({ ...params, exclude_photo: true }),
        activitiesAPI.getAll({ branch_filter: 'all' }),
        isAdmin ? branchesAPI.getAll() : Promise.resolve({ data: [] })
      ]);
      setMembers(mRes.data);
      setActivities(aRes.data);
      setBranches(bRes.data || []);
      const exp = {};
      (bRes.data || []).forEach(b => { exp[b.id] = true; });
      exp['no_branch'] = true;
      setExpandedBranches(exp);
    } catch { }
    finally { setLoadingMembers(false); }
  };

  const loadPortalNotifications = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/member-notifications', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) setPortalNotifications(await res.json());
    } catch { }
  };

  const loadConversations = async () => {
    setLoadingConversations(true);
    try {
      const [cRes, uRes] = await Promise.all([messagesAPI.getConversations(), messagesAPI.getUnreadCount()]);
      setConversations(cRes.data || []);
      setMsgUnreadCount(uRes.data?.unread_count || 0);
    } catch { }
    finally { setLoadingConversations(false); }
  };

  const loadCloudBranches = () => {
    const requestScope = cloudAuthScope;
    if (cloudBranchesRequestRef.current) return cloudBranchesRequestRef.current;
    const ignoreExistingBranches = cloudBranchesResetRef.current;
    cloudBranchesResetRef.current = false;
    if (ignoreExistingBranches && branches.length) setBranches([]);
    if (!ignoreExistingBranches && branches.length) {
      cloudBranchesLoadedRef.current = true;
      return Promise.resolve(branches);
    }
    if (cloudBranchesLoadedRef.current) return Promise.resolve([]);

    const request = branchesAPI.getAll().then(response => {
      const branchList = response.data || [];
      if (cloudBranchesScopeRef.current === requestScope) {
        cloudBranchesLoadedRef.current = true;
        setBranches(branchList);
      }
      return branchList;
    });
    cloudBranchesRequestRef.current = request;
    request.then(
      () => {
        if (cloudBranchesRequestRef.current === request) cloudBranchesRequestRef.current = null;
      },
      () => {
        if (cloudBranchesRequestRef.current === request) cloudBranchesRequestRef.current = null;
      },
    );
    return request;
  };

  const loadCloudConversations = async (
    branchFilter = cloudBranchFilterRef.current,
    unreadOnly = cloudInboxViewRef.current === 'unread',
    needsReplyOnly = cloudInboxViewRef.current === 'needs_reply',
    search = cloudSearchRef.current,
  ) => {
    const isUnreadView = Boolean(unreadOnly);
    const isNeedsReplyView = Boolean(needsReplyOnly);
    // Unread is still scoped to the branch selected in this inbox.  "all" is
    // an explicit admin choice, not an implicit aggregation for the unread
    // tab.
    const branchKey = branchFilter && branchFilter !== 'all' ? branchFilter : 'all';
    const viewKey = isNeedsReplyView ? 'needs_reply' : (isUnreadView ? 'unread' : 'all');
    const searchKey = (search || '').trim().slice(0, 100);
    const requestKey = `${cloudAuthScope}:${viewKey}:${branchKey}:${searchKey}`;
    const requestId = ++cloudInboxRequestRef.current;
    setLoadingCloudInbox(true);

    let request = cloudConversationRequestsRef.current.get(requestKey);
    const isCurrentRequest = () => (
      requestId === cloudInboxRequestRef.current
      && cloudAuthScope === cloudBranchesScopeRef.current
      && viewKey === cloudInboxViewRef.current
      && searchKey === cloudSearchRef.current
      && branchKey === (
        cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
          ? cloudBranchFilterRef.current
          : 'all'
      )
    );

    try {
      if (!request) {
        const inboxRequest = searchKey
          ? whatsappAPI.getCloudInboxConversations(
            branchKey, isUnreadView, isNeedsReplyView, searchKey,
          )
          : (
            isNeedsReplyView
              ? whatsappAPI.getCloudInboxConversations(branchKey, isUnreadView, true)
              : whatsappAPI.getCloudInboxConversations(branchKey, isUnreadView)
          );
        // Branch names are loaded separately; do not hold the chat list until
        // that unrelated request finishes.
        if (!branches.length) loadCloudBranches().catch(() => {});
        request = inboxRequest;
        cloudConversationRequestsRef.current.set(requestKey, request);
        request.then(
          () => {
            if (cloudConversationRequestsRef.current.get(requestKey) === request) {
              cloudConversationRequestsRef.current.delete(requestKey);
            }
          },
          () => {
            if (cloudConversationRequestsRef.current.get(requestKey) === request) {
              cloudConversationRequestsRef.current.delete(requestKey);
            }
          },
        );
      }
      const inboxResponse = await request;
      if (!isCurrentRequest()) return;
      setCloudConversations(inboxResponse.data?.conversations || []);
      setPhoneSync(inboxResponse.data?.phone_sync || null);
      setPhoneSyncSupported(inboxResponse.data?.phone_sync_supported !== false);
      const unreadCount = inboxResponse.data?.unread_count || 0;
      setCloudNeedsReplyCount(inboxResponse.data?.needs_reply_count || 0);
      if (isUnreadView) {
        setCloudUnreadCount(unreadCount);
      } else {
        setCloudCurrentUnreadCount(unreadCount);
        // Every inbox filter is branch-scoped, so the unread badge can stay
        // authoritative when the selected branch changes outside that filter.
        setCloudUnreadCount(unreadCount);
      }
    } catch {
      if (isCurrentRequest()) {
        toast.error(t('تعذر تحميل شات واتساب', 'Could not load WhatsApp chats'));
      }
    } finally {
      if (isCurrentRequest()) setLoadingCloudInbox(false);
    }
  };

  const getCloudThreadRequest = (conversationId, branchKey, authScope, viewKey) => {
    const requestKey = `${authScope}:${viewKey}:${branchKey}:${conversationId}`;
    let request = cloudThreadRequestsRef.current.get(requestKey);
    if (!request) {
      request = whatsappAPI.getCloudInboxThread(conversationId);
      cloudThreadRequestsRef.current.set(requestKey, request);
      request.then(
        () => {
          if (cloudThreadRequestsRef.current.get(requestKey) === request) {
            cloudThreadRequestsRef.current.delete(requestKey);
          }
        },
        () => {
          if (cloudThreadRequestsRef.current.get(requestKey) === request) {
            cloudThreadRequestsRef.current.delete(requestKey);
          }
        },
      );
    }
    return request;
  };

  const getCloudMediaRequest = (messageId, branchKey, authScope, viewKey) => {
    const requestKey = `${authScope}:${viewKey}:${branchKey}:${messageId}`;
    let request = cloudMediaRequestsRef.current.get(requestKey);
    if (!request) {
      request = whatsappAPI.getCloudInboxMedia(messageId);
      cloudMediaRequestsRef.current.set(requestKey, request);
      request.then(
        () => {
          if (cloudMediaRequestsRef.current.get(requestKey) === request) {
            cloudMediaRequestsRef.current.delete(requestKey);
          }
        },
        () => {
          if (cloudMediaRequestsRef.current.get(requestKey) === request) {
            cloudMediaRequestsRef.current.delete(requestKey);
          }
        },
      );
    }
    return request;
  };

  const clearCloudMedia = (nextScope = null, updateState = true) => {
    if (updateState) setCloudExpandedImage(null);
    Object.values(cloudMediaUrlsRef.current).forEach(url => URL.revokeObjectURL(url));
    cloudMediaUrlsRef.current = {};
    cloudDeletedMediaIdsRef.current = new Set();
    cloudMediaScopeRef.current = nextScope;
    if (updateState) {
      setCloudMediaUrls({});
      cloudMediaErrorsRef.current = {};
      setCloudMediaErrors({});
      setCloudMediaFilenames({});
    }
  };

  const clearCloudMediaFailure = (messageId) => {
    if (!cloudMediaErrorsRef.current[messageId]) return;
    const remaining = { ...cloudMediaErrorsRef.current };
    delete remaining[messageId];
    cloudMediaErrorsRef.current = remaining;
    setCloudMediaErrors(remaining);
  };

  const removeCloudMediaForMessage = (messageId) => {
    setCloudExpandedImage(current => current?.messageId === messageId ? null : current);
    const url = cloudMediaUrlsRef.current[messageId];
    if (url) URL.revokeObjectURL(url);

    const urls = { ...cloudMediaUrlsRef.current };
    const errors = { ...cloudMediaErrorsRef.current };
    delete urls[messageId];
    delete errors[messageId];
    cloudMediaUrlsRef.current = urls;
    cloudMediaErrorsRef.current = errors;
    setCloudMediaUrls(urls);
    setCloudMediaErrors(errors);
    setCloudMediaFilenames(previous => {
      const next = { ...previous };
      delete next[messageId];
      return next;
    });
  };

  const loadCloudMedia = (
    message,
    branchKey,
    authScope,
    viewKey,
    conversationId,
    forceRetry = false,
  ) => {
    const scope = `${authScope}:${branchKey}:${conversationId}`;
    const isCurrentMediaScope = () => {
      const currentBranchKey = cloudBranchFilterRef.current
        && cloudBranchFilterRef.current !== 'all'
        ? cloudBranchFilterRef.current
        : 'all';
      return cloudMediaScopeRef.current === scope
        && authScope === cloudBranchesScopeRef.current
        && branchKey === currentBranchKey
        && selectedCloudThreadRef.current === conversationId;
    };
    if (
      (!message?.media_id && !message?.media_storage_id)
      || message.type === 'text'
      || !isCurrentMediaScope()
      || message.archive_status === 'deleted'
      || cloudDeletedMediaIdsRef.current.has(message.id)
      || cloudMediaUrlsRef.current[message.id]
      || (!forceRetry && cloudMediaErrorsRef.current[message.id]?.kind === 'fetch')
    ) return;

    getCloudMediaRequest(message.id, branchKey, authScope, viewKey)
      .then(mediaResponse => {
        // Do not create a URL for a response that arrived after a thread,
        // branch, or account change. This also prevents a late URL leak.
        if (
          !isCurrentMediaScope()
          || cloudDeletedMediaIdsRef.current.has(message.id)
          || cloudMediaUrlsRef.current[message.id]
        ) return;
        const url = URL.createObjectURL(mediaResponse.data);
        // The scope could only change on another task, but keep this guard
        // beside URL creation so a future asynchronous refactor stays safe.
        if (!isCurrentMediaScope()) {
          URL.revokeObjectURL(url);
          return;
        }
        cloudMediaUrlsRef.current = { ...cloudMediaUrlsRef.current, [message.id]: url };
        setCloudMediaUrls(previous => ({ ...previous, [message.id]: url }));
        setCloudMediaFilenames(previous => ({
          ...previous,
          [message.id]: cloudAttachmentFilename(message, mediaResponse),
        }));
        if (cloudMediaErrorsRef.current[message.id]) {
          const remaining = { ...cloudMediaErrorsRef.current };
          delete remaining[message.id];
          cloudMediaErrorsRef.current = remaining;
          setCloudMediaErrors(remaining);
        }
      })
      .catch(() => {
        if (!isCurrentMediaScope()) return;
        const errors = {
          ...cloudMediaErrorsRef.current,
          [message.id]: { kind: 'fetch' },
        };
        cloudMediaErrorsRef.current = errors;
        setCloudMediaErrors(errors);
      });
  };

  const openCloudThread = async (
    conversationId,
    { refreshInbox = false, polling = false } = {},
  ) => {
    const requestId = ++cloudThreadRequestRef.current;
    const authScope = cloudAuthScope;
    const unreadView = cloudInboxViewRef.current === 'unread';
    const needsReplyView = cloudInboxViewRef.current === 'needs_reply';
    const viewKey = needsReplyView ? 'needs_reply' : (unreadView ? 'unread' : 'all');
    const branchKey = cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
      ? cloudBranchFilterRef.current
      : 'all';
    const mediaScope = `${authScope}:${branchKey}:${conversationId}`;
    const previousThread = selectedCloudThreadRef.current;
    selectedCloudThreadRef.current = conversationId;
    setSelectedCloudThread(conversationId);
    setLoadingCloudInbox(true);
    if (cloudMediaScopeRef.current !== mediaScope) {
      clearCloudMedia(mediaScope);
    }
    if (previousThread && previousThread !== conversationId) {
      phoneLookupRequestRef.current += 1;
      setPhoneLookup({ open: false, phone: '', members: [] });
      clearCloudImage();
      setCloudImageCaption('');
      setCloudThread(null);
      setCloudMessages([]);
    }
    if (!polling) {
      const preview = cloudConversations.find(row => row.id === conversationId);
      if (preview) setCloudThread(preview);
    }

    const isCurrentRequest = () => (
      requestId === cloudThreadRequestRef.current
      && authScope === cloudBranchesScopeRef.current
      && selectedCloudThreadRef.current === conversationId
      && viewKey === cloudInboxViewRef.current
      && branchKey === (
        cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
          ? cloudBranchFilterRef.current
          : 'all'
      )
    );

    try {
      const response = await getCloudThreadRequest(conversationId, branchKey, authScope, viewKey);
      if (!isCurrentRequest()) return;

      // Associations are derived by the server for every detail request. If a
      // refresh changes the result, never leave an earlier candidate list open.
      setPhoneLookup(current => (
        current.open ? { open: false, phone: '', members: [] } : current
      ));
      const phoneConversation = response.data?.conversation || null;
      let currentConversation = phoneConversation;
      // Render the conversation as soon as its history arrives. Confirming
      // read state with the phone provider may take much longer than the read.
      setCloudThread(phoneConversation);
      const messages = response.data?.messages || [];
      if (response.data?.phone_history) {
        const previousHistory = phoneHistoryRef.current;
        const history = previousHistory?.conversation === conversationId && previousHistory.page > 1
          ? previousHistory
          : { conversation: conversationId, page: 1, ...response.data.phone_history };
        phoneHistoryRef.current = history;
        setPhoneHistory(history);
        setCloudMessages(previous => {
          const older = history.page > 1 ? previous : [];
          const merged = new Map([...older, ...messages].map(m => [m.id, m]));
          return [...merged.values()].sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
        });
        if (response.data.phone_history.syncing) {
          setTimeout(() => {
            if (isCurrentRequest()) openCloudThread(conversationId, { polling: true });
          }, 2000);
        }
      } else {
        phoneHistoryRef.current = null;
        setPhoneHistory(null);
        setCloudMessages(messages);
      }
      const supportsPhoneReadSync = phoneConversation?.phone_mirrored && ['whatsflow', 'waha'].includes(phoneConversation?.provider);
      const readFingerprint = supportsPhoneReadSync
        ? `${conversationId}:${phoneConversation.phone_last_message_key?.id || ''}:${phoneConversation.phone_unread_count}`
        : null;
      const recentReadAttempt = polling && phoneReadAttemptRef.current?.fingerprint === readFingerprint
        && Date.now() - phoneReadAttemptRef.current.at < 60000;
      const pendingReadCount = phoneConversation?.phone_unread_known
        ? Number(phoneConversation.phone_unread_count || 0)
        : Number(phoneConversation?.unread_count || 0);
      if (supportsPhoneReadSync && pendingReadCount > 0 && !recentReadAttempt) {
        phoneReadAttemptRef.current = { fingerprint: readFingerprint, at: Date.now() };
        try {
          const readResult = await whatsappAPI.markCloudPhoneRead(conversationId);
          if (!isCurrentRequest()) return;
          currentConversation = readResult.data?.conversation
            ? { ...phoneConversation, ...readResult.data.conversation }
            : phoneConversation;
          if (!readResult.data?.confirmed && !polling) {
            toast.warning(t('طلب القراءة قيد المزامنة مع الجوال؛ الحالة المعروضة من آخر تحقق.', 'Read update is pending on the phone; showing the last confirmed state.'));
          }
        } catch (error) {
          if (!isCurrentRequest()) return;
          if (!polling) toast.error(apiErrorMessage(error, t('تعذر تعليم المحادثة كمقروءة على الجوال', 'Could not mark the chat read on the phone')));
        }
      }
      setCloudThread(currentConversation);
      const mediaMessages = messages.filter(message => message.type !== 'text' && (message.media_id || message.media_storage_id));
      mediaMessages.forEach(message => {
        loadCloudMedia(message, branchKey, authScope, viewKey, conversationId);
      });
      // Keep the list aligned with the provider-confirmed device state. Polls
      // also acknowledge new inbound messages while this chat stays open.
      const threadUnreadCount = Number(response.data?.conversation?.unread_count || 0);
      if (refreshInbox || !polling || threadUnreadCount > 0) {
        await loadCloudConversations(branchKey, unreadView, needsReplyView);
      }
    } catch {
      if (isCurrentRequest()) {
        toast.error(t('تعذر تحميل المحادثة', 'Could not load conversation'));
      }
    } finally {
      if (isCurrentRequest()) setLoadingCloudInbox(false);
    }
  };

  const runCloudArchiveAction = async (message, action) => {
    const conversationId = selectedCloudThreadRef.current;
    const authScope = cloudAuthScope;
    const branchKey = cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
      ? cloudBranchFilterRef.current
      : 'all';
    const scope = `${authScope}:${branchKey}:${conversationId}`;
    const actionKey = `${scope}:${message.id}`;
    if (!conversationId || cloudArchiveActionRequestsRef.current.has(actionKey)) return;

    const request = {};
    cloudArchiveActionRequestsRef.current.set(actionKey, request);
    setCloudArchiveActions(previous => ({ ...previous, [actionKey]: action }));
    const isCurrentScope = () => (
      cloudMediaScopeRef.current === scope
      && selectedCloudThreadRef.current === conversationId
      && cloudBranchesScopeRef.current === authScope
      && (
        (cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
          ? cloudBranchFilterRef.current
          : 'all') === branchKey
      )
    );

    try {
      if (action === 'retry') {
        await whatsappAPI.retryCloudInboxMediaArchive(message.id);
        if (!isCurrentScope()) return;
        // Only discard this attachment's failed GET state. The archive retry is
        // not an outbound message retry and must not disturb another attachment.
        clearCloudMediaFailure(message.id);
        await openCloudThread(conversationId, { refreshInbox: true });
        if (isCurrentScope()) {
          toast.success(t('تمت إعادة محاولة حفظ المرفق', 'Attachment archiving was retried'));
        }
        return;
      }

      await whatsappAPI.deleteCloudInboxMediaArchive(message.id);
      if (!isCurrentScope()) return;
      cloudDeletedMediaIdsRef.current.add(message.id);
      removeCloudMediaForMessage(message.id);
      // Keep the message itself while immediately preventing its media controls
      // from rendering. The next detail refresh remains authoritative.
      setCloudMessages(previous => previous.map(current => (
        current.id === message.id
          ? { ...current, archive_status: 'deleted' }
          : current
      )));
      toast.success(t('تم حذف النسخة المحفوظة من النظام', 'Saved attachment deleted from the system'));
    } catch (error) {
      if (isCurrentScope()) {
        toast.error(apiErrorMessage(
          error,
          action === 'retry'
            ? t('تعذرت إعادة محاولة حفظ المرفق', 'Could not retry attachment archiving')
            : t('تعذر حذف النسخة المحفوظة', 'Could not delete saved attachment'),
        ));
      }
    } finally {
      if (cloudArchiveActionRequestsRef.current.get(actionKey) === request) {
        cloudArchiveActionRequestsRef.current.delete(actionKey);
        setCloudArchiveActions(previous => {
          const next = { ...previous };
          delete next[actionKey];
          return next;
        });
      }
    }
  };

  const recoverCloudMessageText = async (message) => {
    if (cloudTextRecoveryRequestsRef.current.has(message.id)) return;
    const scope = cloudMediaScopeRef.current;
    cloudTextRecoveryRequestsRef.current.add(message.id);
    setCloudTextRecoveryActions(previous => ({ ...previous, [message.id]: true }));
    try {
      const response = await whatsappAPI.recoverCloudInboxMessageText(message.id);
      if (cloudMediaScopeRef.current !== scope) return;
      const body = response.data?.body;
      if (typeof body !== 'string' || !body) {
        throw new Error('Provider returned no message text');
      }
      setCloudMessages(previous => previous.map(current => (
        current.id === message.id ? { ...current, body } : current
      )));
      toast.success(t('تم استرجاع نص الرسالة', 'Message text recovered'));
    } catch (error) {
      if (cloudMediaScopeRef.current !== scope) return;
      toast.error(apiErrorMessage(
        error,
        t('تعذر استرجاع نص الرسالة', 'Could not recover message text'),
      ));
    } finally {
      cloudTextRecoveryRequestsRef.current.delete(message.id);
      setCloudTextRecoveryActions(previous => {
        const next = { ...previous };
        delete next[message.id];
        return next;
      });
    }
  };

  const handleCloudArchiveRetry = (message) => runCloudArchiveAction(message, 'retry');

  const handleCloudArchiveDelete = (message) => {
    if (!isAdmin) return;
    if (!window.confirm(t(
      'سيُحذف المرفق المحفوظ من النظام نهائيًا مع بقاء الرسالة. هل تريد المتابعة؟',
      'The saved attachment will be permanently deleted while the message remains. Continue?',
    ))) return;
    runCloudArchiveAction(message, 'delete');
  };

  const openMemberProfile = (member) => {
    if (!member?.id) {
      toast.error(t('تعذر فتح ملف العضو', 'Could not open member profile'));
      return;
    }
    phoneLookupRequestRef.current += 1;
    setPhoneLookup({ open: false, phone: '', members: [] });
    // MembersPage already supports this focus deeplink and fetches the member
    // directly when it is not in the currently selected branch list.  That is
    // important for admins resolving a conversation from another branch.
    navigate(`/admin/members?focus=${encodeURIComponent(member.id)}`);
  };

  const chooseCloudMember = (memberLink, phone, event) => {
    event?.stopPropagation();
    // Candidates are deliberately supplied only by the conversation detail
    // endpoint. Do not use the tenant-wide phone lookup here: a shared phone
    // must stay branch-scoped and no choice is persisted onto the conversation.
    if (memberLink?.status !== 'ambiguous' || !Array.isArray(memberLink.candidates)) {
      return;
    }
    setPhoneLookup({
      open: true,
      phone: phone || '',
      members: memberLink.candidates,
    });
  };

  const handleCloudReply = async () => {
    if (
      !selectedCloudThread
      || !cloudReply.trim()
      || sendingCloudReplyRef.current
      || cloudVoiceComposerBusy
    ) return;
    const conversationId = selectedCloudThread;
    sendingCloudReplyRef.current = true;
    setSendingCloudReply(true);
    try {
      const response = await whatsappAPI.replyCloudInbox(conversationId, cloudReply.trim());
      if (!response.data?.success) {
        throw new Error(t('لم يؤكد الخادم الإرسال', 'The server did not confirm the send'));
      }
      setCloudReply('');
      if (selectedCloudThreadRef.current === conversationId) {
        await openCloudThread(conversationId, { refreshInbox: true });
      }
      toast.success(response.data?.used_template
        ? t('تم الرد باستخدام قالب Meta لأن نافذة 24 ساعة انتهت', 'Reply sent using the Meta template because the 24-hour window ended')
        : t('تم إرسال الرد من رقم الفرع', 'Reply sent from the branch number'));
    } catch (error) {
      toast.error(apiErrorMessage(error, t('فشل إرسال الرد', 'Failed to send reply')));
    } finally {
      sendingCloudReplyRef.current = false;
      setSendingCloudReply(false);
    }
  };

  const handleSyncPhoneBranch = async () => {
    const branch = cloudBranchFilterRef.current;
    const auth = cloudBranchesScopeRef.current;
    if (!branch || branch === 'all' || phoneBranchBusy.current) return;
    phoneBranchBusy.current = true;
    setSyncingPhoneBranch(true);
    try {
      const response = await whatsappAPI.syncCloudPhoneBranch(branch);
      if (branch !== cloudBranchFilterRef.current || auth !== cloudBranchesScopeRef.current) return;
      await loadCloudConversations();
      toast.success(t(`تمت مزامنة ${response.data.chats} محادثة من الجوال`, `Synced ${response.data.chats} phone conversations`));
      if (response.data.excluded) toast.warning(t(`المزود لم يُرجع حالة قراءة صالحة لـ ${response.data.excluded} سجل`, `Provider omitted valid unread data for ${response.data.excluded} records`));
    } catch (error) {
      toast.error(apiErrorMessage(error, t('تعذرت مزامنة الجوال', 'Phone synchronization failed')));
    } finally { phoneBranchBusy.current = false; setSyncingPhoneBranch(false); }
  };

  const handleMarkPhoneUnread = async () => {
    const conversationId = selectedCloudThreadRef.current;
    if (!conversationId || markingPhoneUnread) return;
    setMarkingPhoneUnread(true);
    try {
      const response = await whatsappAPI.markCloudPhoneUnread(conversationId);
      if (selectedCloudThreadRef.current !== conversationId) return;
      if (response.data?.confirmed) {
        toast.success(t('أصبحت المحادثة غير مقروءة على الجوال', 'Chat marked unread on the phone'));
      } else {
        toast.warning(t('طلب عدم القراءة قيد المزامنة؛ تحقق من حالة الجوال بعد لحظات.', 'Unread update is pending; check the phone state shortly.'));
      }
      selectedCloudThreadRef.current = null;
      cloudThreadRequestRef.current += 1;
      phoneReadAttemptRef.current = null;
      clearCloudMedia();
      setSelectedCloudThread(null);
      setCloudThread(null);
      setCloudMessages([]);
      await loadCloudConversations();
    } catch (error) {
      toast.error(apiErrorMessage(error, t('تعذر تعليم المحادثة كغير مقروءة على الجوال', 'Could not mark the chat unread on the phone')));
    } finally {
      setMarkingPhoneUnread(false);
    }
  };

  const handleOlderPhoneMessages = async () => {
    const history = phoneHistoryRef.current;
    const auth = cloudBranchesScopeRef.current;
    if (!history?.has_more || loadingOlderPhone) return;
    setLoadingOlderPhone(true);
    try {
      const response = await whatsappAPI.getCloudPhoneHistory(history.conversation, history.page + 1);
      if (selectedCloudThreadRef.current !== history.conversation || auth !== cloudBranchesScopeRef.current) return;
      const next = { ...history, page: response.data.page, has_more: response.data.has_more };
      phoneHistoryRef.current = next;
      setPhoneHistory(next);
      const messages = response.data.messages || [];
      setCloudMessages(previous => [...new Map([...messages, ...previous].map(m => [m.id, m])).values()]
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || '')));
      messages.filter(m => m.type !== 'text' && (m.media_id || m.media_storage_id)).forEach(m => loadCloudMedia(
        m, cloudBranchFilterRef.current, cloudAuthScope, cloudInboxViewRef.current, history.conversation,
      ));
    } catch (error) { toast.error(apiErrorMessage(error, t('تعذر تحميل الرسائل الأقدم', 'Could not load older messages'))); }
    finally { setLoadingOlderPhone(false); }
  };

  const handleSyncPhoneReplies = async () => {
    const conversationId = selectedCloudThreadRef.current;
    if (
      !conversationId
      || cloudThread?.provider !== 'whatsflow'
      || syncingPhoneRepliesRef.current
    ) return;
    const authScope = cloudAuthScope;
    const branchKey = cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
      ? cloudBranchFilterRef.current
      : 'all';
    const isCurrentScope = () => (
      selectedCloudThreadRef.current === conversationId
      && cloudBranchesScopeRef.current === authScope
      && (
        (cloudBranchFilterRef.current && cloudBranchFilterRef.current !== 'all'
          ? cloudBranchFilterRef.current
          : 'all') === branchKey
      )
    );
    syncingPhoneRepliesRef.current = true;
    setSyncingPhoneReplies(true);
    try {
      const response = await whatsappAPI.syncCloudInboxPhoneReplies(conversationId);
      if (!response.data?.success) {
        throw new Error(t('لم يؤكد الخادم المزامنة', 'The server did not confirm the sync'));
      }
      if (!isCurrentScope()) return;
      await openCloudThread(conversationId, { refreshInbox: true });
      if (!isCurrentScope()) return;
      const imported = Number(response.data?.imported || 0);
      const excluded = Number(response.data?.excluded || 0);
      if (excluded > 0) {
        toast.warning(t(
          `تمت مزامنة ${imported} رد واستبعاد ${excluded} سجل غير صالح أو خاص`,
          `Synced ${imported} replies; excluded ${excluded} private or invalid records`,
        ));
      } else if (imported > 0) {
        toast.success(t(
          `تمت مزامنة ${imported} رد من الجوال`,
          `Synced ${imported} phone replies`,
        ));
      } else {
        toast.info(t(
          'لا توجد ردود جوال جديدة ضمن آخر 50 رسالة صادرة',
          'No new phone replies were found in the latest 50 outbound messages',
        ));
      }
    } catch (error) {
      if (isCurrentScope()) {
        toast.error(apiErrorMessage(
          error,
          t(
            'سجل ردود الجوال غير متاح حاليًا لدى مزود واتساب',
            'Phone reply history is currently unavailable from the WhatsApp provider',
          ),
        ));
      }
    } finally {
      syncingPhoneRepliesRef.current = false;
      setSyncingPhoneReplies(false);
    }
  };

  const clearCloudImage = () => {
    if (cloudImagePreviewUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(cloudImagePreviewUrl);
    }
    setCloudImage(null);
    setCloudImagePreviewUrl('');
    cloudImagePreviewUrlRef.current = '';
    setCloudImageCaption('');
    if (cloudImageInputRef.current) cloudImageInputRef.current.value = '';
  };

  const handleCloudImageChange = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (cloudVoiceComposerBusy) return;
    if (!file) return;
    const maxBytes = 5 * 1024 * 1024;
    const mime = (file.type || '').toLowerCase();
    if (!['image/jpeg', 'image/png'].includes(mime)) {
      toast.error(t('اختر صورة JPG أو PNG فقط', 'Choose a JPG or PNG image'));
      return;
    }
    if (file.size > maxBytes) {
      toast.error(t('حجم الصورة يجب ألا يتجاوز 5 ميجابايت', 'Image must be 5 MB or smaller'));
      return;
    }
    // The server is authoritative, but reject an obvious MIME/signature
    // mismatch before creating a preview when the browser exposes arrayBuffer.
    try {
      const headerBlob = file.slice?.(0, mime === 'image/png' ? 8 : 3);
      const header = headerBlob?.arrayBuffer
        ? new Uint8Array(await headerBlob.arrayBuffer())
        : null;
      if (header) {
        const expected = mime === 'image/png'
          ? [137, 80, 78, 71, 13, 10, 26, 10]
          : [255, 216, 255];
        if (!expected.every((value, index) => header[index] === value)) {
          toast.error(t('محتوى الصورة لا يطابق نوعها', 'Image content does not match its type'));
          return;
        }
      }
    } catch {
      // Multipart upload is still sent to the server, which performs the
      // authoritative signature check.
    }
    if (cloudImagePreviewUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(cloudImagePreviewUrl);
    }
    setCloudImage(file);
    const previewUrl = (
      typeof URL !== 'undefined' && URL.createObjectURL
        ? URL.createObjectURL(file)
        : ''
    );
    setCloudImagePreviewUrl(previewUrl);
    cloudImagePreviewUrlRef.current = previewUrl;
  };

  const handleCloudImageSend = async () => {
    if (
      !selectedCloudThread
      || !cloudImage
      || sendingCloudImage
      || sendingCloudImageRef.current
      || cloudVoiceComposerBusy
    ) return;
    const conversationId = selectedCloudThread;
    sendingCloudImageRef.current = true;
    const formData = new FormData();
    // Keep this field plural to match the production FastAPI List contract,
    // even though this chat composer intentionally permits one image.
    formData.append('attachments', cloudImage);
    if (cloudImageCaption.trim()) formData.append('caption', cloudImageCaption.trim());
    setSendingCloudImage(true);
    try {
      const response = await whatsappAPI.sendCloudInboxMedia(conversationId, formData);
      if (!response.data?.success) {
        throw new Error(t('لم يؤكد الخادم الإرسال', 'The server did not confirm the send'));
      }
      clearCloudImage();
      if (selectedCloudThreadRef.current === conversationId) {
        await openCloudThread(conversationId, { refreshInbox: true });
      }
      toast.success(response.data?.used_template
        ? t('تم إرسال الصورة باستخدام قالب Meta المعتمد', 'Image sent using the approved Meta template')
        : t('تم إرسال الصورة من رقم الفرع', 'Image sent from the branch number'));
    } catch (error) {
      toast.error(apiErrorMessage(error, t(
        'تعذر تأكيد إرسال الصورة؛ لم تتم إعادة المحاولة تلقائياً',
        'Image delivery could not be confirmed; it was not retried automatically'
      )));
    } finally {
      sendingCloudImageRef.current = false;
      setSendingCloudImage(false);
    }
  };

  const handleCloudVoiceSend = async (conversationId, formData) => {
    const response = await whatsappAPI.sendCloudInboxVoice(conversationId, formData);
    if (!response.data?.success) {
      const error = new Error(t('لم يؤكد الخادم الإرسال', 'The server did not confirm the send'));
      // An HTTP response with an explicit negative acknowledgement is a known
      // rejection, unlike a timeout/5xx whose provider outcome is uncertain.
      error.definite = true;
      throw error;
    }
    // A voice send is deliberately bound to its originating conversation. A
    // late response must not refresh whichever chat the user opened afterward.
    if (selectedCloudThreadRef.current === conversationId) {
      await openCloudThread(conversationId, { refreshInbox: true });
      toast.success(response.data?.used_template
        ? t('تم إرسال المقطع الصوتي باستخدام قالب Meta المعتمد', 'Voice message sent using the approved Meta template')
        : t('تم إرسال المقطع الصوتي من رقم الفرع', 'Voice message sent from the branch number'));
    }
    return response;
  };

  const loadPushData = async () => {
    try {
      const [cRes, bRes] = await Promise.all([pushNotificationsAPI.getSubscribersCount(), branchesAPI.getAll()]);
      setPushSubscribersCount(cRes.data.count);
      if (!branches.length) setBranches(bRes.data || []);
    } catch { }
  };

  // Initial loads
  useEffect(() => {
    loadWaSettings();
    loadTargetCount();
  }, []);

  useEffect(() => {
    if (!branches.length) return;
    if (!branches.some(branch => branch.id === reminderSettingsBranchId)) {
      setReminderSettingsBranchId(
        branches.find(branch => branch.id === selectedBranchId)?.id || branches[0].id
      );
    }
  }, [branches, reminderSettingsBranchId, selectedBranchId]);

  useEffect(() => {
    setSendLogs([]);
    loadSendLogs();
    return () => { logRequestRef.current += 1; };
  }, [selectedBranchId]);

  useEffect(() => {
    previewRequestRef.current += 1;
    setReminderPreview({ open: false, loading: false, error: '', data: null });
  }, [selectedBranchId]);

  const loadActivityNotifActivities = async (branchFilter) => {
    setActNotifLoadingActivities(true);
    // reset activity/levels when branch changes
    setActNotifActivity(''); setActNotifLevels([]); setActNotifMembers([]); setActNotifActivityMembers([]);
    setActNotifMemberCount(null); setActNotifShowList(false);
    try {
      // Same source as SchedulePage: activitiesAPI.getAll — shows all registered activities
      const params = branchFilter ? { branch_filter: branchFilter } : { branch_filter: 'all' };
      const res = await activitiesAPI.getAll(params);
      const list = (res.data || []).map(a => ({
        id: a.id,
        name: a.name_ar || a.name || a.id,
      }));
      setActNotifAllActivities(list);
    } catch { }
    finally { setActNotifLoadingActivities(false); }
  };

  useEffect(() => {
    if (activeTab === 'settings') {
      Promise.all([
        whatsappAPI.getClassReminderSuppressions(),
        branchesAPI.getAll(),
        activitiesAPI.getAll({ branch_filter: 'all' }),
      ]).then(([stops, branchRows, activityRows]) => {
        setClassReminderStops(stops.data || []);
        setBranches(branchRows.data || []);
        setActivities(activityRows.data || []);
      }).catch(() => toast.error(t('تعذر تحميل استثناءات التذكير', 'Could not load reminder exceptions')));
    }
    if (activeTab === 'manual' && !members.length) loadMembers();
    if (activeTab === 'portal') loadPortalNotifications();
    if (activeTab === 'internal') loadConversations();
    if (activeTab === 'push') loadPushData();
    if (activeTab === 'activity_notif') loadActivityNotifActivities(actNotifBranch);
  }, [activeTab]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setCloudSearch(cloudSearchInput.trim().slice(0, 100));
    }, 300);
    return () => clearTimeout(timeout);
  }, [cloudSearchInput]);

  useEffect(() => {
    if (activeTab !== 'cloud_inbox') return undefined;
    let interval = null;
    let needsInitialListLoad = true;
    const refreshCloudInbox = () => {
      if (selectedCloudThreadRef.current) {
        openCloudThread(selectedCloudThreadRef.current, { polling: true });
      }
      else loadCloudConversations();
    };
    const startCloudInboxPolling = () => {
      clearInterval(interval);
      interval = null;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (needsInitialListLoad) {
        needsInitialListLoad = false;
        loadCloudConversations(
          cloudBranchFilterRef.current,
          cloudInboxViewRef.current === 'unread',
          cloudInboxViewRef.current === 'needs_reply',
          cloudSearchRef.current,
        );
      } else {
        refreshCloudInbox();
      }
      interval = setInterval(refreshCloudInbox, 10000);
    };
    startCloudInboxPolling();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', startCloudInboxPolling);
    }
    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', startCloudInboxPolling);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, cloudBranchFilter, cloudInboxView, cloudAuthScope, cloudSearch]);

  useEffect(() => {
    if (activeTab !== 'cloud_inbox' || !inboxLink.conversation || inboxLinkOpened.current) return;
    inboxLinkOpened.current = true;
    // Open the exact detail even when it is outside the inbox's first page.
    // The existing endpoint enforces branch access and handles read state.
    openCloudThread(inboxLink.conversation, { refreshInbox: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, inboxLink.conversation]);

  useEffect(() => {
    const mediaScope = cloudMediaScopeRef.current;
    if (mediaScope && !mediaScope.startsWith(`${cloudAuthScope}:`)) {
      clearCloudMedia();
    }
    // Media URLs may contain data from another signed-in account, so discard
    // them immediately when the authentication scope changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudAuthScope]);

  useEffect(() => () => {
    clearCloudMedia(null, false);
    if (cloudImagePreviewUrlRef.current && typeof URL !== 'undefined') {
      URL.revokeObjectURL(cloudImagePreviewUrlRef.current);
    }
  }, []);

  // Reload activities when branch changes (in activity_notif tab)
  useEffect(() => {
    if (activeTab === 'activity_notif') loadActivityNotifActivities(actNotifBranch);
  }, [actNotifBranch]);

  // Helper: collect all member_ids from the currently filtered levels
  const getTargetMemberIds = (levels, levelId) => {
    const targetLvls = levelId && levelId !== 'all'
      ? levels.filter(l => l.id === levelId)
      : levels;
    const seen = new Set();
    targetLvls.forEach(l => (l.members || []).forEach(mid => seen.add(mid)));
    return [...seen];
  };

  // Fetch member details + active status for a list of ids
  const fetchMemberDetails = async (memberIds) => {
    if (!memberIds.length) { setActNotifMembers([]); setActNotifMemberCount(0); return; }
    setActNotifLoadingMembers(true);
    try {
      const res = await pushNotificationsAPI.getMembersActiveStatus(memberIds);
      setActNotifMembers(res.data || []);
    } catch { setActNotifMembers([]); }
    finally { setActNotifLoadingMembers(false); }
  };

  // Load levels when actNotifActivity (or branch) changes
  // activity_name in db.levels is compound e.g. "السباحة - 8:00-9:00"
  // so we fetch ALL levels and filter client-side by includes() — same logic as LevelsPage
  useEffect(() => {
    if (!actNotifActivity) {
      setActNotifLevels([]); setActNotifLevel('all');
      setActNotifMemberCount(null); setActNotifMembers([]); setActNotifActivityMembers([]); setActNotifShowList(false);
      return;
    }
    const params = actNotifBranch ? { branch_filter: actNotifBranch } : {};
    levelsAPI.getAll(params).then(async res => {
      const allLvls = res.data || [];
      const filtered = allLvls.filter(l => (l.activity_name || '').includes(actNotifActivity));
      setActNotifLevels(filtered);
      setActNotifLevel('all');
      const ids = getTargetMemberIds(filtered, 'all');
      await fetchMemberDetails(ids);
    }).catch(() => { setActNotifLevels([]); setActNotifMembers([]); });
  }, [actNotifActivity, actNotifBranch]);

  // The "all levels" audience is the activity's subscribers, including
  // members who have not yet been assigned to a level.
  useEffect(() => {
    if (!actNotifActivity) return;
    let cancelled = false;
    setActNotifActivityMembers([]);
    setActNotifLoadingActivityMembers(true);
    const matching = actNotifAllActivities.filter(activity =>
      actNotifActivity === 'سباح'
        ? activity.name.includes('سباح') || activity.name.toLowerCase().includes('swim')
        : actNotifActivity === 'قدم'
          ? activity.name.includes('قدم') || activity.name.toLowerCase().includes('football')
          : actNotifActivity === 'كارات'
            ? activity.name.includes('كارات') || activity.name.toLowerCase().includes('karate')
            : activity.name === actNotifActivity
    );
    Promise.all(matching.map(activity => activitiesAPI.getMembers(activity.id)))
      .then(results => {
        if (cancelled) return;
        const seen = new Set();
        const members = results.flatMap(result => result.data || [])
          .filter(member => !actNotifBranch || member.branch_id === actNotifBranch)
          .filter(member => {
            if (seen.has(member.id)) return false;
            seen.add(member.id);
            return true;
          })
          .map(member => ({
            member_id: member.id,
            name: member.name_ar || member.name,
            phone: member.phone,
            branch_id: member.branch_id,
            is_active: member.active,
          }));
        setActNotifActivityMembers(members);
      })
      .catch(() => { if (!cancelled) toast.error(t('تعذر تحميل مشتركي النشاط', 'Could not load activity subscribers')); })
      .finally(() => { if (!cancelled) setActNotifLoadingActivityMembers(false); });
    return () => { cancelled = true; };
  }, [actNotifActivity, actNotifBranch, actNotifAllActivities]);

  // Update member list when level or members change
  useEffect(() => {
    if (!actNotifActivity || !actNotifLevels.length) return;
    const ids = getTargetMemberIds(actNotifLevels, actNotifLevel);
    fetchMemberDetails(ids);
  }, [actNotifLevel, actNotifLevels]);

  // Derived: filtered member list based on active-only toggle
  const actNotifSelectedMembers = actNotifLevel === 'all' ? actNotifActivityMembers : actNotifMembers;
  const actNotifAudienceLoading = actNotifLevel === 'all' ? actNotifLoadingActivityMembers : actNotifLoadingMembers;
  const actNotifFilteredMembers = actNotifActiveOnly
    ? actNotifSelectedMembers.filter(m => m.is_active)
    : actNotifSelectedMembers;

  // Sync member count with filtered list
  useEffect(() => {
    if (!actNotifAudienceLoading) {
      setActNotifMemberCount(actNotifFilteredMembers.length);
    }
  }, [actNotifFilteredMembers, actNotifAudienceLoading]);

  const handleSendActivityNotif = async () => {
    if (!actNotifActivity) { toast.error(t('اختر النشاط أولاً', 'Select an activity first')); return; }
    if (actNotifAudienceLoading) { toast.error(t('انتظر تحميل أعضاء النشاط', 'Wait for activity members to load')); return; }
    if (!actNotifBody.trim()) { toast.error(t('أدخل نص الإشعار', 'Enter notification body')); return; }
    if (actNotifChannel !== 'whatsapp' && !actNotifTitle.trim()) { toast.error(t('أدخل عنوان الإشعار', 'Enter notification title')); return; }
    // Use the filtered member list (active-only or all) — computed from actNotifMembers
    const resolvedMemberIds = actNotifFilteredMembers.map(m => m.member_id);
    if (!resolvedMemberIds.length) { toast.error(t('لا يوجد أعضاء مستهدفون', 'No target members')); return; }

    if (actNotifChannel === 'whatsapp') {
      const membersWithPhone = actNotifFilteredMembers.filter(m => m.phone);
      if (!membersWithPhone.length) { toast.error(t('لا يوجد أعضاء لديهم رقم هاتف', 'No members have phone numbers')); return; }
      if (!isAdmin) { toast.error(t('الإرسال التلقائي يتطلب اعتماد المدير من حملات واتساب', 'Automatic sending requires manager approval through WhatsApp campaigns')); return; }
      if (actNotifBody.length > 4096) { toast.error(t('الرسالة أطول من الحد المسموح', 'Message exceeds the allowed length')); return; }
      setAutomaticSend({
        recipients: membersWithPhone.map(member => ({ ...member, id: member.member_id })),
        message: actNotifBody,
      });
      return;
    }

    if (!window.confirm(t(`سيتم إرسال الإشعار لـ ${resolvedMemberIds.length} عضو. متابعة؟`, `Send notification to ${resolvedMemberIds.length} members. Continue?`))) return;
    setActNotifSending(true);
    try {
      if (actNotifChannel === 'push') {
        const res = await pushNotificationsAPI.broadcast({
          title: actNotifTitle,
          body: actNotifBody,
          url: '/portal/notifications',
          member_ids: resolvedMemberIds,
        });
        const d = res.data;
        toast.success(t(`تم الإرسال ✓ (${d.success ?? 0} ناجح، ${d.failed ?? 0} فشل)`, `Sent ✓ (${d.success ?? 0} ok, ${d.failed ?? 0} failed)`));
      } else {
        const res = await pushNotificationsAPI.createMemberNotification({
          title: actNotifTitle,
          message: actNotifBody,
          target: 'activity_members',
          target_member_ids: resolvedMemberIds,
          priority: actNotifPriority,
          notification_type: 'announcement',
        });
        const d = res.data;
        toast.success(t(`تم الإرسال ✓ (${d.target_count ?? 0} عضو)`, `Sent ✓ (${d.target_count ?? 0} members)`));
      }
      setActNotifTitle('');
      setActNotifBody('');
    } catch (err) {
      toast.error(err.response?.data?.detail || t('فشل الإرسال', 'Send failed'));
    } finally {
      setActNotifSending(false);
    }
  };

  // ── WhatsApp handlers ──
  const handleToggleEnabled = async (branchId = reminderSettingsBranchId) => {
    if (!branchId || savingBranchReminder) return;
    const branchName = branches.find(branch => branch.id === branchId)?.name_ar || branches.find(branch => branch.id === branchId)?.name || branchId;
    const current = waSettings.branch_reminders_enabled?.[branchId] ?? waSettings.enabled;
    if (current && !window.confirm(t(`هل تريد إيقاف التذكيرات التلقائية لفرع ${branchName} فقط؟`, `Disable automatic reminders for ${branchName} only?`))) return;
    setSavingBranchReminder(true);
    try {
      await whatsappAPI.updateBranchReminderEnabled(branchId, !current);
      setWaSettings(s => ({ ...s, branch_reminders_enabled: { ...s.branch_reminders_enabled, [branchId]: !current } }));
      toast.success(t('تم تحديث تذكيرات الفرع', 'Branch reminders updated'));
    } catch (error) { toast.error(apiErrorMessage(error, t('تعذر تحديث الفرع', 'Could not update branch'))); }
    finally { setSavingBranchReminder(false); }
  };

  const branchNotificationEnabled = (channel) => {
    const branch = waSettings.branch_notifications?.[reminderSettingsBranchId] || {};
    const fallback = channel === 'push_enabled' ? waSettings.push_enabled
      : channel === 'portal_enabled' ? waSettings.portal_enabled
      : channel === 'admin_alert_enabled' ? waSettings.admin_alert_enabled : true;
    return channel === 'all_enabled' ? branch.all_enabled !== false
      : branch.all_enabled !== false && (branch[channel] ?? fallback);
  };

  const handleToggleBranchNotification = async (channel) => {
    if (!reminderSettingsBranchId || savingBranchNotification) return;
    const branchId = reminderSettingsBranchId;
    const current = branchNotificationEnabled(channel);
    setSavingBranchNotification(true);
    try {
      await whatsappAPI.updateBranchNotification(branchId, channel, !current);
      setWaSettings(s => ({ ...s, branch_notifications: {
        ...s.branch_notifications,
        [branchId]: { ...s.branch_notifications?.[branchId], [channel]: !current },
      } }));
      toast.success(t('تم تحديث إشعارات الفرع', 'Branch notifications updated'));
    } catch (error) { toast.error(apiErrorMessage(error, t('تعذر تحديث إشعارات الفرع', 'Could not update branch notifications'))); }
    finally { setSavingBranchNotification(false); }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      await whatsappAPI.updateSettings(waSettings);
      toast.success(t('تم حفظ الإعدادات', 'Settings saved'));
      loadTargetCount();
    } catch { toast.error(t('فشل حفظ الإعدادات', 'Failed to save settings')); }
    finally { setSavingSettings(false); }
  };

  const handleSendTest = async () => {
    if (!testPhone.trim()) { toast.error(t('أدخل رقم الهاتف', 'Enter phone number')); return; }
    setSendingTest(true);
    try {
      await whatsappAPI.sendTest(testPhone.trim());
      toast.success(t('تم إرسال الرسالة التجريبية ✓', 'Test message sent ✓'));
    } catch (err) { toast.error(err.response?.data?.detail || t('فشل الإرسال', 'Send failed')); }
    finally { setSendingTest(false); }
  };

  const closeReminderPreview = () => {
    if (sendingNow) return;
    previewRequestRef.current += 1;
    setReminderPreview({ open: false, loading: false, error: '', data: null });
  };

  const loadReminderPreview = async () => {
    if (sendingNow || reminderPreview.loading) return;
    const requestId = ++previewRequestRef.current;
    const branchId = selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : 'all';
    setReminderPreview({ open: true, loading: true, error: '', data: null });
    try {
      const response = await whatsappAPI.previewReminders({ branch_id: branchId });
      if (requestId !== previewRequestRef.current) return;
      setReminderPreview({ open: true, loading: false, error: '', data: response.data });
    } catch (err) {
      if (requestId !== previewRequestRef.current) return;
      const message = err.response?.data?.detail || t('تعذر تحميل معاينة التذكيرات', 'Could not load reminder preview');
      setReminderPreview({ open: true, loading: false, error: message, data: null });
      toast.error(message);
    }
  };

  const handleSendNow = async () => {
    if (!reminderPreview.data?.preview_id || sendingNow) return;
    setSendingNow(true);
    setReminderPreview(previous => ({ ...previous, error: '' }));
    try {
      await whatsappAPI.sendNow({ preview_id: reminderPreview.data.preview_id, confirm: true });
      toast.success(t('جاري إرسال التذكيرات...', 'Sending reminders...'));
      previewRequestRef.current += 1;
      setReminderPreview({ open: false, loading: false, error: '', data: null });
      setTimeout(loadSendLogs, 5000);
    } catch (err) {
      const message = err.response?.data?.detail || t('فشل الإرسال', 'Send failed');
      setReminderPreview(previous => ({ ...previous, error: message }));
      toast.error(message);
    }
    finally { setSendingNow(false); }
  };

  // ── Manual WhatsApp handlers ──
  const handleMessageTypeChange = (type) => {
    setMessageType(type);
    if (type !== 'custom' && messageTemplates[type]) setWaMessage(messageTemplates[type][language]);
    else setWaMessage('');
  };

  const toggleMember = (id) => setSelectedMembers(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  const toggleSelectAll = () => {
    if (selectAll) setSelectedMembers([]);
    else setSelectedMembers(filteredMembers.map(m => m.id));
    setSelectAll(!selectAll);
  };

  const handleSendWaMessage = () => {
    if (!selectedMembers.length) { toast.error(t('اختر المستلمين أولاً', 'Select recipients first')); return; }
    if (!waMessage.trim()) { toast.error(t('أدخل نص الرسالة', 'Enter message text')); return; }
    if (waImage && !window.confirm(t('فتح واتساب يدويًا يفتح النص فقط. أرفق الصورة بنفسك داخل المحادثة. هل تريد المتابعة؟', 'Manual WhatsApp opens text only. Attach the image yourself in the chat. Continue?'))) return;
    const encoded = encodeURIComponent(waMessage);
    const selected = members.filter(m => selectedMembers.includes(m.id));
    if (selected.length === 0) return;
    const queue = selected
      .filter(m => m.phone)
      .map(m => {
        let phone = (m.phone || '').replace(/\D/g, '');
        if (phone.startsWith('00')) phone = phone.slice(2);
        if (phone.startsWith('0')) phone = '966' + phone.slice(1);
        return {
          name: (isRTL ? (m.name_ar || m.name) : (m.name || m.name_ar)) || m.phone,
          phone,
          link: `https://wa.me/${phone}?text=${encoded}`
        };
      });
    if (queue.length === 0) { toast.error(t('لا توجد أرقام جوال', 'No phone numbers')); return; }
    window.open(queue[0].link, '_blank');
    if (queue.length === 1) {
      toast.success(t('تم فتح واتساب', 'WhatsApp opened'));
      return;
    }
    setWaQueue(queue);
    setWaQueueIdx(1);
    toast.success(t(`تم فتح 1 من ${queue.length}. اضغط "التالي" للمتابعة`, `Opened 1 of ${queue.length}. Click "Next" to continue`));
  };

  const sendNextInQueue = () => {
    const next = waQueue[waQueueIdx];
    if (!next) { setWaQueue([]); setWaQueueIdx(0); return; }
    window.open(next.link, '_blank');
    const newIdx = waQueueIdx + 1;
    if (newIdx >= waQueue.length) {
      setWaQueue([]); setWaQueueIdx(0);
      toast.success(t('اكتمل الإرسال', 'Sending completed'));
    } else {
      setWaQueueIdx(newIdx);
    }
  };

  const skipNextInQueue = () => {
    const newIdx = waQueueIdx + 1;
    if (newIdx >= waQueue.length) { setWaQueue([]); setWaQueueIdx(0); }
    else setWaQueueIdx(newIdx);
  };

  const cancelQueue = () => { setWaQueue([]); setWaQueueIdx(0); };

  const [sendingToSelected, setSendingToSelected] = useState(false);
  const [sendToSelectedProgress, setSendToSelectedProgress] = useState({ done: 0, total: 0 });
  const [connTabMsgType, setConnTabMsgType] = useState('template');
  const [connTabCustomMsg, setConnTabCustomMsg] = useState('');

  const connTabTemplates = {
    payment_reminder: {
      ar: 'السلام عليكم، نود تذكيركم بموعد سداد رسوم الاشتراك في شركة اداء الابطال العالمية للرياضة. نرجو التواصل معنا لمزيد من التفاصيل.',
      en: 'Hello, this is a reminder about your subscription payment. Please contact us.'
    },
    expiry_alert: {
      ar: 'السلام عليكم، نود إعلامكم بأن اشتراككم سينتهي قريباً. يرجى التواصل معنا لتجديد الاشتراك.',
      en: 'Hello, your subscription is expiring soon. Please contact us to renew.'
    },
    promotion: {
      ar: 'السلام عليكم، نقدم لكم عروضاً خاصة في شركة اداء الابطال العالمية للرياضة. تواصلوا معنا!',
      en: 'Hello, we have special offers. Contact us to learn more!'
    }
  };

  const handleConnTabMsgTypeChange = (type) => {
    setConnTabMsgType(type);
    if (type === 'template') setConnTabCustomMsg('');
    else if (type === 'custom') setConnTabCustomMsg('');
    else if (connTabTemplates[type]) setConnTabCustomMsg(connTabTemplates[type][language]);
  };

  const handleSendToSelectedViaSession = async () => {
    if (!selectedMembers.length) { toast.error(t('اختر الأعضاء أولاً', 'Select members first')); return; }
    if (connTabMsgType === 'custom' && !connTabCustomMsg.trim()) { toast.error(t('أدخل نص الرسالة', 'Enter message')); return; }
    if (!window.confirm(t(`سيتم إرسال الرسالة لـ ${selectedMembers.length} عضو. هل تريد المتابعة؟`, `Send to ${selectedMembers.length} members. Continue?`))) return;

    const selected = members.filter(m => selectedMembers.includes(m.id));
    setSendingToSelected(true);
    setSendToSelectedProgress({ done: 0, total: selected.length });
    let success = 0;

    for (let i = 0; i < selected.length; i++) {
      const m = selected[i];
      let msg;
      if (connTabMsgType === 'template') {
        const name = m.name_ar || m.name || '';
        const activeActs = m.activities?.filter(a => a.status === 'active').map(a => a.activity_name || a.name || '').filter(Boolean);
        const activity = activeActs?.join('، ') || '';
        const endDateRaw = getMemberEndDate(m);
        const endDateFmt = endDateRaw
          ? new Date(endDateRaw).toLocaleDateString('ar-SA', { day: '2-digit', month: '2-digit', year: 'numeric' })
          : '';
        msg = waSettings.message_template
          .replace('{name}', name)
          .replace('{activity}', activity)
          .replace('{days}', waSettings.days_before)
          .replace('{end_date}', endDateFmt);
      } else {
        msg = connTabCustomMsg;
      }
      try {
        await whatsappAPI.sendTest(m.phone, msg);
        success++;
      } catch { }
      setSendToSelectedProgress({ done: i + 1, total: selected.length });
      if (i < selected.length - 1) await new Promise(r => setTimeout(r, 2000));
    }

    setSendingToSelected(false);
    setSendToSelectedProgress({ done: 0, total: 0 });
    setSelectedMembers([]);
    setSelectAll(false);
    toast.success(t(`تم الإرسال: ${success} من ${selected.length}`, `Sent: ${success} of ${selected.length}`));
    loadSendLogs();
  };

  const toggleBranchExpanded = (id) => setExpandedBranches(p => ({ ...p, [id]: !p[id] }));
  const toggleBranchMembers = (branchId, bMembers) => {
    const ids = bMembers.map(m => m.id);
    const all = ids.every(id => selectedMembers.includes(id));
    if (all) setSelectedMembers(p => p.filter(id => !ids.includes(id)));
    else setSelectedMembers(p => [...new Set([...p, ...ids])]);
  };

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dateParts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const dateValue = type => dateParts.find(part => part.type === type)?.value || '';
  const todayKey = `${dateValue('year')}-${dateValue('month')}-${dateValue('day')}`;
  const isSubscriptionActive = (a) => subscriptionIsActive(a, todayKey);

  const getMemberEndDate = (m) => {
    const active = m.activities?.filter(a => isSubscriptionActive(a));
    if (!active || active.length === 0) return null;
    const sorted = active.filter(a => a.end_date).sort((a, b) => new Date(a.end_date) - new Date(b.end_date));
    return sorted.length > 0 ? sorted[0].end_date : null;
  };

  const formatEndDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const diff = Math.ceil((d - today) / (1000 * 60 * 60 * 24));
    const label = d.toLocaleDateString('ar-SA', { day: '2-digit', month: '2-digit', year: '2-digit' });
    if (diff <= 7) return { label, color: 'text-red-500' };
    if (diff <= 14) return { label, color: 'text-orange-500' };
    return { label, color: 'text-muted-foreground' };
  };

  const DAY_OPTIONS = [
    { id: 'saturday', ar: 'السبت', en: 'Saturday', kw: ['السبت'] },
    { id: 'sunday', ar: 'الأحد', en: 'Sunday', kw: ['الأحد', 'الاحد'] },
    { id: 'monday', ar: 'الإثنين', en: 'Monday', kw: ['الإثنين', 'الاثنين', 'الأثنين'] },
    { id: 'tuesday', ar: 'الثلاثاء', en: 'Tuesday', kw: ['الثلاثاء'] },
    { id: 'wednesday', ar: 'الأربعاء', en: 'Wednesday', kw: ['الأربعاء', 'الاربعاء'] },
    { id: 'thursday', ar: 'الخميس', en: 'Thursday', kw: ['الخميس'] },
    { id: 'friday', ar: 'الجمعة', en: 'Friday', kw: ['الجمعة'] },
  ];

  const activityHasDay = (a, dayId) => {
    if (!dayId || dayId === 'all') return true;
    const opt = DAY_OPTIONS.find(d => d.id === dayId);
    if (!opt) return true;
    if (Array.isArray(a.days) && a.days.length > 0) return a.days.includes(dayId);
    const text = `${a.schedule || ''} ${a.time_slot || ''} ${a.activity_name || ''}`;
    return opt.kw.some(k => text.includes(k));
  };

  const MultiSelectPopover = ({ values, options, onChange, allLabel, placeholder, minWidth = 140, grouped = false }) => {
    const toggle = (id) => {
      if (values.includes(id)) onChange(values.filter(v => v !== id));
      else onChange([...values, id]);
    };
    const label = values.length === 0
      ? allLabel
      : values.length === 1
        ? (options.find(o => o.id === values[0])?.label || values[0])
        : `${values.length} ${t('محدد', 'selected')}`;
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className={`flex-1 justify-between font-normal h-9 text-sm`} style={{ minWidth }}>
            <span className="truncate">{label}</span>
            <ChevronDown className="w-4 h-4 opacity-50 ms-2 flex-shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-2 max-h-[300px] overflow-y-auto" align="start">
          <div className="flex items-center justify-between px-2 py-1 border-b mb-1">
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => onChange([])}>
              {t('الكل', 'All')}
            </button>
            {values.length > 0 && (
              <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => onChange([])}>
                {t('مسح', 'Clear')}
              </button>
            )}
          </div>
          {options.length === 0 ? (
            <p className="text-xs text-muted-foreground p-2">{placeholder || t('لا توجد خيارات', 'No options')}</p>
          ) : grouped ? (
            Object.entries(options.reduce((acc, option) => {
              const group = option.group || t('أنشطة مشتركة', 'Shared activities');
              (acc[group] ||= []).push(option);
              return acc;
            }, {})).map(([group, groupOptions]) => (
              <div key={group} className="mb-1 last:mb-0">
                <div
                  className="sticky top-0 z-10 flex items-center gap-2 px-2 py-1.5 text-xs font-bold text-primary bg-background border-b cursor-pointer hover:bg-muted/40"
                  onClick={() => {
                    const groupIds = groupOptions.map(o => o.id);
                    const allSelected = groupIds.every(id => values.includes(id));
                    onChange(allSelected
                      ? values.filter(id => !groupIds.includes(id))
                      : [...new Set([...values, ...groupIds])]);
                  }}
                >
                  <Checkbox
                    checked={groupOptions.every(o => values.includes(o.id))}
                    className={groupOptions.some(o => values.includes(o.id)) && !groupOptions.every(o => values.includes(o.id)) ? 'opacity-50' : ''}
                    onClick={e => e.stopPropagation()}
                    onCheckedChange={() => {
                      const groupIds = groupOptions.map(o => o.id);
                      const allSelected = groupIds.every(id => values.includes(id));
                      onChange(allSelected
                        ? values.filter(id => !groupIds.includes(id))
                        : [...new Set([...values, ...groupIds])]);
                    }}
                  />
                  {group}
                </div>
                {groupOptions.map(o => (
                  <div key={o.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-muted/40 rounded cursor-pointer" onClick={() => toggle(o.id)}>
                    <Checkbox checked={values.includes(o.id)} onCheckedChange={() => toggle(o.id)} onClick={e => e.stopPropagation()} />
                    <span className="text-sm">{o.label}</span>
                  </div>
                ))}
              </div>
            ))
          ) : options.map(o => (
            <div key={o.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-muted/40 rounded cursor-pointer" onClick={() => toggle(o.id)}>
              <Checkbox checked={values.includes(o.id)} onCheckedChange={() => toggle(o.id)} onClick={e => e.stopPropagation()} />
              <span className="text-sm">{o.label}</span>
            </div>
          ))}
        </PopoverContent>
      </Popover>
    );
  };

  const activityHasAnyDay = (a, dayIds) => {
    if (!dayIds || dayIds.length === 0) return true;
    return dayIds.some(d => activityHasDay(a, d));
  };

  const normalizeActivityIdentity = (value) => (value || '').trim().toLocaleLowerCase();
  const recipientActivities = activities.filter(activity => {
    if (filterBranch === 'all') return true;
    if (activity.branch_id && activity.branch_id !== 'all') {
      return String(activity.branch_id) === String(filterBranch);
    }
    // Legacy shared activities belong in this list only when used by this branch.
    const aliases = [activity.id, activity.name, activity.name_ar].map(normalizeActivityIdentity).filter(Boolean);
    return members.some(member => String(member.branch_id || '') === String(filterBranch)
      && member.activities?.some(subscription =>
        [subscription.activity_id, subscription.activity_name, subscription.name, subscription.name_ar]
          .some(value => aliases.includes(normalizeActivityIdentity(value)))));
  });
  const changeRecipientBranch = branchId => {
    setFilterBranch(branchId);
    setFilterActivities([]);
    setSelectedMembers([]);
    setSelectAll(false);
  };
  // Member subscriptions contain a mixture of canonical activity UUIDs and
  // legacy Arabic/English names. Treat each selected activity's id + names as
  // aliases so the filter works for both kinds of records.
  const selectedActivityAliases = new Set();
  activities.forEach(a => {
    if (!filterActivities.includes(a.id)) return;
    [a.id, a.name, a.name_ar].forEach(value => {
      const normalized = normalizeActivityIdentity(value);
      if (normalized) selectedActivityAliases.add(normalized);
    });
  });
  const activityMatchesSelected = (a) => {
    if (filterActivities.length === 0) return true;
    return [a.activity_id, a.activity_name, a.name, a.name_ar].some(value =>
      selectedActivityAliases.has(normalizeActivityIdentity(value))
    );
  };

  const filteredMembers = members.filter(m => {
    if (!memberMatchesSubscriptionFilter(m, subscriptionFilter, todayKey)) return false;
    const hasActivityFilters = filterActivities.length > 0 || filterDays.length > 0;
    const matchActDay = !hasActivityFilters || m.activities?.some(a => {
      if (subscriptionFilter === 'active' && !isSubscriptionActive(a)) return false;
      if (subscriptionFilter === 'expired' && !subscriptionIsExpired(a, todayKey)) return false;
      if (!activityMatchesSelected(a)) return false;
      if (!activityHasAnyDay(a, filterDays)) return false;
      return true;
    });
    if (!matchActDay) return false;
    const brMatch = filterBranch === 'all' || String(m.branch_id || '') === String(filterBranch);
    return brMatch;
  });

  const membersByBranch = {};
  filteredMembers.forEach(m => {
    const bid = m.branch_id || 'no_branch';
    if (!membersByBranch[bid]) membersByBranch[bid] = [];
    membersByBranch[bid].push(m);
  });

  const getBranchName = (id) => {
    if (id === 'no_branch') return t('بدون فرع', 'No Branch');
    return branches.find(b => b.id === id)?.name_ar || branches.find(b => b.id === id)?.name || id;
  };

  // ── Portal Notification handlers ──
  const handleSendPortalNotification = async () => {
    if (!notifTitle.trim() || !notifMessage.trim()) { toast.error(t('أدخل العنوان والرسالة', 'Enter title and message')); return; }
    if (notifTarget === 'specific_member' && !notifTargetMemberId) { toast.error(t('اختر العضو', 'Select member')); return; }
    setSendingNotif(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/member-notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: notifTitle, message: notifMessage, target: notifTarget, target_member_id: notifTargetMemberId || null, priority: notifPriority, notification_type: notifType })
      });
      if (res.ok) {
        toast.success(t('تم إرسال الإشعار ✓', 'Notification sent ✓'));
        setNotifTitle(''); setNotifMessage(''); setNotifTargetMemberId('');
        loadPortalNotifications();
      } else toast.error(t('فشل إرسال الإشعار', 'Failed to send'));
    } catch { toast.error(t('حدث خطأ', 'Error occurred')); }
    finally { setSendingNotif(false); }
  };

  const handleDeletePortalNotification = async (id) => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/member-notifications/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) { toast.success(t('تم الحذف', 'Deleted')); loadPortalNotifications(); }
    } catch { }
  };

  // ── Internal Message handlers ──
  const openThread = async (memberId) => {
    try {
      const res = await messagesAPI.getThread(memberId);
      setThreadMessages(res.data.messages || []);
      setThreadMember(res.data.member);
      setSelectedThread(memberId);
      loadConversations();
    } catch { toast.error(t('خطأ في تحميل المحادثة', 'Failed to load thread')); }
  };

  const handleApplyChangeRequest = async (msg) => {
    if (!selectedThread || !msg?.id) return;
    const cr = msg.change_request || {};
    const fieldLabel = (PROFILE_FIELD_LABELS[cr.field] || {})[language] || cr.field || '';
    const confirmText = language === 'ar'
      ? `تأكيد تطبيق التعديل على ${fieldLabel}؟\nسيتم تحديث بيانات العضو واعتبار الطلب منتهياً.`
      : `Apply the requested change to ${fieldLabel}?\nThe member record will be updated and the request marked resolved.`;
    if (!window.confirm(confirmText)) return;

    setSendingMsg(true);
    try {
      await membersAPI.applyChangeRequest(selectedThread, msg.id);
      toast.success(language === 'ar' ? 'تم تطبيق التعديل' : 'Change applied');
      await openThread(selectedThread);
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || (language === 'ar' ? 'فشل تطبيق التعديل' : 'Failed to apply change'));
    } finally {
      setSendingMsg(false);
    }
  };

  const handleRejectChangeRequest = async (msg) => {
    if (!selectedThread || !msg?.id) return;
    const cr = msg.change_request || {};
    const fieldLabel = (PROFILE_FIELD_LABELS[cr.field] || {})[language] || cr.field || '';
    const confirmText = language === 'ar'
      ? `رفض طلب تعديل ${fieldLabel}؟\nلن يتم تحديث بيانات العضو وسيتم اعتبار الطلب منتهياً.`
      : `Reject the change request for ${fieldLabel}?\nThe member record will not be updated and the request will be marked resolved.`;
    if (!window.confirm(confirmText)) return;

    const reasonPrompt = language === 'ar'
      ? 'سبب الرفض (اختياري) — سيُرسل للعضو كرسالة:'
      : 'Reason for rejecting (optional) — will be sent to the member as a reply:';
    const rawReason = window.prompt(reasonPrompt, '');
    if (rawReason === null) return;
    const reason = rawReason.trim();
    if (reason.length > 500) {
      toast.error(language === 'ar' ? 'السبب طويل جداً' : 'Reason is too long');
      return;
    }

    setSendingMsg(true);
    try {
      await membersAPI.rejectChangeRequest(selectedThread, msg.id, reason);
      toast.success(language === 'ar' ? 'تم رفض الطلب' : 'Request rejected');
      await openThread(selectedThread);
    } catch (error) {
      const detail = error?.response?.data?.detail;
      toast.error(detail || (language === 'ar' ? 'فشل رفض الطلب' : 'Failed to reject request'));
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSendInternalMessage = async () => {
    if (!newMsgSubject.trim() || !newMsgBody.trim()) { toast.error(t('أدخل الموضوع والرسالة', 'Enter subject and message')); return; }
    if (!newMsgBroadcast && !newMsgRecipient) { toast.error(t('اختر العضو المستلم', 'Select a recipient')); return; }
    setSendingMsg(true);
    try {
      const res = await messagesAPI.send({ subject: newMsgSubject, body: newMsgBody, recipient_member_id: newMsgBroadcast ? null : newMsgRecipient, broadcast: newMsgBroadcast });
      toast.success(res.data.message || t('تم الإرسال', 'Sent'));
      setNewMsgSubject(''); setNewMsgBody(''); setNewMsgRecipient(''); setNewMsgBroadcast(false); setShowCompose(false);
      loadConversations();
    } catch { toast.error(t('فشل إرسال الرسالة', 'Failed to send')); }
    finally { setSendingMsg(false); }
  };

  const handleReplyInThread = async () => {
    if (!replyText.trim()) return;
    setSendingMsg(true);
    try {
      await messagesAPI.reply(selectedThread, { body: replyText });
      setReplyText(''); openThread(selectedThread);
      toast.success(t('تم إرسال الرد', 'Reply sent'));
    } catch { toast.error(t('فشل إرسال الرد', 'Failed to send reply')); }
    finally { setSendingMsg(false); }
  };

  // ── Push Notification handlers ──
  const handleShowPushSubscribers = async () => {
    setShowPushSubscribers(true); setLoadingPushSubscribers(true);
    try {
      const res = await pushNotificationsAPI.getSubscribersList();
      setPushSubscribers(res.data.subscribers || []);
    } catch { toast.error(t('فشل تحميل المشتركين', 'Failed to load subscribers')); }
    finally { setLoadingPushSubscribers(false); }
  };

  const handleSendPush = async (e) => {
    e.preventDefault();
    if (!pushForm.title.trim() || !pushForm.body.trim()) { toast.error(t('أدخل العنوان والمحتوى', 'Fill title and body')); return; }
    setPushSending(true); setPushResult(null);
    try {
      const res = await pushNotificationsAPI.broadcast({ title: pushForm.title, body: pushForm.body, url: pushForm.url || '/', branch_id: pushForm.branch_id || null });
      setPushResult(res.data);
      toast.success(t(`تم الإرسال! (${res.data.success} من ${res.data.total})`, `Sent! (${res.data.success} of ${res.data.total})`));
      setPushForm({ title: '', body: '', url: '/', branch_id: '' });
    } catch { toast.error(t('فشل الإرسال', 'Failed to send')); }
    finally { setPushSending(false); }
  };

  const messagePreview = waSettings.message_template
    .replace('{name}', t('أحمد محمد', 'Ahmed Mohammed'))
    .replace('{activity}', t('كرة القدم', 'Football'))
    .replace('{days}', waSettings.days_before)
    .replace('{end_date}', new Date(Date.now() + waSettings.days_before * 86400000).toLocaleDateString('en-CA').replace(/-/g, '/'));

  const previewOldClassReminder = async (slot) => {
    setLoadingClassReminderPreview(true);
    setClassReminderPreview(null);
    try {
      const response = await whatsappAPI.previewClassReminderSuppression(slot);
      setClassReminderPreview(response.data);
    } catch (error) { toast.error(apiErrorMessage(error, t('تعذر عرض المعاينة', 'Could not load preview'))); }
    finally { setLoadingClassReminderPreview(false); }
  };

  const reminderBranchActivities = (() => {
    if (!classReminderStop.branch_id) return [];
    const branchOnly = activities.filter(a => a.branch_id === classReminderStop.branch_id);
    return branchOnly.length ? branchOnly : activities.filter(a => !a.branch_id);
  })();

  // ── Tabs definition ──
  const tabs = [
    { id: 'settings', label: t('الإعدادات', 'Settings'), icon: <Settings className="w-4 h-4" /> },
    { id: 'manual', label: t('إرسال رسائل', 'Send Messages'), icon: <Phone className="w-4 h-4" /> },
    { id: 'activity_notif', label: t('إشعار النشاط', 'Activity Alert'), icon: <Megaphone className="w-4 h-4" /> },
    { id: 'portal', label: t('إشعارات الأعضاء', 'Member Notifications'), icon: <Bell className="w-4 h-4" /> },
    { id: 'cloud_inbox', label: t('شات واتساب', 'WhatsApp Chats'), icon: <MessageCircle className="w-4 h-4" />, badge: cloudUnreadCount },
    { id: 'internal', label: t('رسائل داخلية', 'Internal Messages'), icon: <Mail className="w-4 h-4" />, badge: msgUnreadCount },
    { id: 'push', label: t('إشعارات Push', 'Push Notifications'), icon: <Megaphone className="w-4 h-4" /> },
  ];

  return (
    <Layout title={t('التواصل', 'Communications')}>
      {waQueue.length > 0 && (
        <div className="fixed bottom-4 inset-x-4 z-50 mx-auto max-w-md bg-card border-2 border-primary shadow-2xl rounded-xl p-3" dir={isRTL ? 'rtl' : 'ltr'}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-bold">{t('قائمة إرسال واتساب', 'WhatsApp send queue')}</span>
            <span className="text-xs text-muted-foreground">{waQueueIdx} / {waQueue.length}</span>
          </div>
          <div className="text-xs text-muted-foreground mb-2 truncate">
            {t('التالي:', 'Next:')} <span className="font-medium text-foreground">{waQueue[waQueueIdx]?.name}</span> — {waQueue[waQueueIdx]?.phone}
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={sendNextInQueue} className="flex-1 gap-1">
              <Send className="w-3.5 h-3.5" />
              {t('فتح التالي', 'Open Next')}
            </Button>
            <Button size="sm" variant="outline" onClick={skipNextInQueue}>{t('تخطي', 'Skip')}</Button>
            <Button size="sm" variant="ghost" onClick={cancelQueue}>{t('إلغاء', 'Cancel')}</Button>
          </div>
        </div>
      )}
      <div className="p-4 space-y-4" dir={isRTL ? 'rtl' : 'ltr'}>

        {/* ── Tabs ── */}
        <div className="flex flex-wrap gap-2 border-b pb-3">
          {tabs.map(tab => (
            <Button
              key={tab.id}
              variant={activeTab === tab.id ? 'default' : 'outline'}
              size="sm"
              onClick={() => setActiveTab(tab.id)}
              className="gap-1.5"
            >
              {tab.icon}
              {tab.label}
              {tab.badge > 0 && <Badge variant="destructive" className="text-xs px-1.5 py-0.5 ms-1">{tab.badge}</Badge>}
            </Button>
          ))}
        </div>

        {/* ══════════════════════════════════════════
            SETTINGS & AUTO REMINDERS
        ══════════════════════════════════════════ */}
        {activeTab === 'settings' && (
          <div className="space-y-5 max-w-3xl">

            <div className="rounded-2xl border p-5 bg-card space-y-3">
              <h2 className="font-bold">{t('إيقاف تذكير موعد قديم', 'Stop an old class reminder')}</h2>
              <p className="text-sm text-muted-foreground">{t('استخدمه إذا أبلغت المشتركين بتغيير الموعد برسالة عادية. لا يغيّر الاشتراك أو رصيد الحصص.', 'Use this after notifying members of a time change by ordinary message. It does not change subscriptions or class balances.')}</p>
              <div className="grid grid-cols-2 gap-2">
                <select aria-label="فرع التذكير" className="border rounded-lg p-2 bg-background" value={classReminderStop.branch_id} onChange={e => { setClassReminderStop(s => ({ ...s, branch_id: e.target.value, activity_id: 'all' })); setClassReminderPreview(null); }}>
                  <option value="">{t('اختر الفرع', 'Choose branch')}</option>
                  {branches.map(b => <option key={b.id} value={b.id}>{b.name_ar || b.name}</option>)}
                </select>
                <Input aria-label="تاريخ الحصة القديمة" type="date" value={classReminderStop.date} onChange={e => { setClassReminderStop(s => ({ ...s, date: e.target.value })); setClassReminderPreview(null); }} />
                <select aria-label="نشاط التذكير" className="border rounded-lg p-2 bg-background" value={classReminderStop.activity_id} onChange={e => { setClassReminderStop(s => ({ ...s, activity_id: e.target.value })); setClassReminderPreview(null); }}>
                  <option value="all">{t('كل الأنشطة في الموعد', 'All activities at this time')}</option>
                  {reminderBranchActivities.map(a => <option key={a.id} value={a.id}>{a.name_ar || a.name}</option>)}
                </select>
                <Input aria-label="الوقت القديم" type="time" value={classReminderStop.time} onChange={e => { setClassReminderStop(s => ({ ...s, time: e.target.value })); setClassReminderPreview(null); }} />
              </div>
              <Button variant="outline" disabled={loadingClassReminderPreview || !classReminderStop.branch_id || !classReminderStop.date || !classReminderStop.time} onClick={() => previewOldClassReminder(classReminderStop)}>{loadingClassReminderPreview ? t('جاري المعاينة...', 'Loading preview...') : t('معاينة المتأثرين', 'Preview affected members')}</Button>
              {classReminderPreview && <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-2">
                <p>{classReminderPreview.date} · {classReminderPreview.time} · {branches.find(b => b.id === classReminderPreview.branch_id)?.name_ar || classReminderPreview.branch_id} · {classReminderPreview.activity_id === 'all' ? t('كل الأنشطة', 'All activities') : (activities.find(a => a.id === classReminderPreview.activity_id)?.name_ar || classReminderPreview.activity_id)}</p>
                <p className="font-bold">{t(`${classReminderPreview.count} مشترك سيتوقف تذكير موعده القديم`, `${classReminderPreview.count} members will have the old reminder stopped`)}</p>
                {classReminderPreview.members.length > 0 && <div className="max-h-32 overflow-y-auto">{classReminderPreview.members.map(m => <div key={m.id}>{m.name} · {m.activity_name}</div>)}</div>}
              </div>}
              <Button disabled={savingClassReminderStop || !classReminderStop.branch_id || !classReminderStop.date || !classReminderStop.time} onClick={async () => {
                setSavingClassReminderStop(true);
                try {
                  const response = await whatsappAPI.addClassReminderSuppression(classReminderStop);
                  setClassReminderStops(rows => [response.data, ...rows]);
                  toast.success(t('توقف تذكير الموعد القديم', 'Old class reminder stopped'));
                } catch (error) { toast.error(apiErrorMessage(error, t('تعذر حفظ الاستثناء', 'Could not save exception'))); }
                finally { setSavingClassReminderStop(false); }
              }}>{t('إيقاف التذكير لهذا الموعد', 'Stop reminder for this slot')}</Button>
              {classReminderStops.length > 0 && <div className="space-y-1 max-h-40 overflow-y-auto">
                {classReminderStops.map(row => <div key={row.id} className="flex items-center justify-between gap-2 border rounded-lg p-2 text-sm">
                  <span>{row.date} · {row.time} · {branches.find(b => b.id === row.branch_id)?.name_ar || row.branch_id} · {row.activity_id === 'all' ? t('كل الأنشطة', 'All activities') : (activities.find(a => a.id === row.activity_id)?.name_ar || row.activity_id)}</span>
                  <div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => previewOldClassReminder(row)}>{t('معاينة', 'Preview')}</Button>
                  <Button size="sm" variant="ghost" aria-label="إلغاء استثناء التذكير" onClick={async () => {
                    try { await whatsappAPI.deleteClassReminderSuppression(row.id); setClassReminderStops(rows => rows.filter(x => x.id !== row.id)); }
                    catch (error) { toast.error(apiErrorMessage(error, t('تعذر الحذف', 'Could not remove'))); }
                  }}><Trash2 className="w-4 h-4" /></Button></div>
                </div>)}
              </div>}
            </div>

            {/* Auto Reminders Settings */}
            <div className="rounded-2xl border p-6 bg-card space-y-5">
              <div className="flex items-center gap-2">
                <Bell className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-bold">{t('إعدادات التذكيرات التلقائية', 'Auto Reminder Settings')}</h2>
              </div>

              <select aria-label={t('فرع التذكيرات التلقائية', 'Auto reminder branch')} className="w-full border rounded-lg p-2 bg-background" value={reminderSettingsBranchId} onChange={e => setReminderSettingsBranchId(e.target.value)}>
                <option value="">{t('اختر الفرع', 'Choose branch')}</option>
                {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name_ar || branch.name}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">{t('حالة كل فرع مستقلة. الفروع التي لم يُضبط مفتاحها بعد ترث حالة الإعداد العام السابق.', 'Each branch has its own switch. Branches not configured yet inherit the previous global setting.')}</p>
              <div className="rounded-xl border p-4 space-y-3 bg-muted/30">
                <div>
                  <p className="font-semibold">{t('التحكم بإشعارات الفرع المحدد', 'Selected branch notifications')}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t('كل مفتاح يُحفظ فورًا لهذا الفرع فقط. إيقاف المفتاح العام يوقف القنوات أدناه مع الاحتفاظ باختياراتها حتى تعيد تفعيله.', 'Each switch saves immediately for this branch only. Turning off the master switch pauses the channels below and keeps their choices for when you turn it back on.')}</p>
                </div>
                {[
                  ['all_enabled', t('كل إشعارات الفرع', 'All branch notifications'), t('مفتاح عام للتذكيرات والإشعارات الآلية في هذا الفرع.', 'Master switch for this branch’s reminders and automatic notifications.')],
                  ['renewal_reminder', t('تذكير تجديد الاشتراك', 'Subscription renewal reminders'), t(`رسالة واتساب تلقائية قبل انتهاء الاشتراك؛ موعد الإرسال اليومي ${HOURS[waSettings.send_hour]?.label || ''}.`, `Automatic WhatsApp message before subscription expiry; daily send time ${HOURS[waSettings.send_hour]?.label || ''}.`)],
                  ['class_reminder_enabled', t('تذكير موعد الحصة', 'Class time reminders'), t('رسالة واتساب قبل موعد التدريب. لا يغيّر الحضور أو رصيد الحصص.', 'WhatsApp message before training. Does not change attendance or class balance.')],
                  ['video_enabled', t('إشعار فيديو جديد', 'New video alert'), t('إشعار Push عند إضافة فيديو لعضو في هذا الفرع؛ يتطلب تفعيل Push أيضًا.', 'Push alert when a video is added for a member in this branch; Push must also be on.')],
                  ['push_enabled', t('إشعارات الجوال والمتصفح', 'Mobile and browser Push'), t('إشعارات المشتركين في Push، ومنها تذكير الانتهاء والفيديو.', 'Push notifications for subscribed members, including expiry and video alerts.')],
                  ['portal_enabled', t('إشعارات بوابة العضو', 'Member portal alerts'), t('تظهر داخل قسم إشعارات العضو دون الحاجة لاتصال واتساب.', 'Shown in the member notification area without a WhatsApp connection.')],
                  ...(isAdmin ? [['admin_alert_enabled', t('تنبيهات المدير على واتساب', 'Manager WhatsApp alerts'), t('ترسل إشعارات جرس لوحة التحكم إلى رقم المدير، وتتطلب اتصال واتساب.', 'Sends dashboard bell alerts to the manager number and requires WhatsApp connection.')]] : []),
                ].map(([channel, label, description]) => {
                  const enabled = channel === 'renewal_reminder'
                    ? branchNotificationEnabled('all_enabled') && (waSettings.branch_reminders_enabled?.[reminderSettingsBranchId] ?? waSettings.enabled)
                    : branchNotificationEnabled(channel);
                  const blocked = channel !== 'all_enabled' && !branchNotificationEnabled('all_enabled');
                  return <div key={channel} className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-sm ${blocked ? 'opacity-60' : 'bg-background'}`}>
                    <div>
                      <p className="font-medium">{label}</p>
                      <p className="text-xs text-muted-foreground mt-1">{description}</p>
                      {blocked && <p className="text-xs text-amber-700 mt-1">{t('متوقف بسبب المفتاح العام', 'Paused by the master switch')}</p>}
                    </div>
                    <button type="button" aria-label={label} aria-pressed={!!enabled} disabled={!reminderSettingsBranchId || savingBranchNotification || savingBranchReminder || blocked} onClick={() => channel === 'renewal_reminder' ? handleToggleEnabled() : handleToggleBranchNotification(channel)} className={`shrink-0 px-3 py-1 rounded-lg text-white ${enabled ? 'bg-green-600' : 'bg-gray-500'}`}>{enabled ? t('مفعّل', 'On') : t('متوقف', 'Off')}</button>
                  </div>;
                })}
              </div>
              <div className="rounded-xl border divide-y max-h-52 overflow-y-auto">
                {branches.map(branch => {
                  const explicit = Object.prototype.hasOwnProperty.call(waSettings.branch_reminders_enabled || {}, branch.id);
                  const enabled = (explicit ? waSettings.branch_reminders_enabled[branch.id] : waSettings.enabled)
                    && waSettings.branch_notifications?.[branch.id]?.all_enabled !== false;
                  return <div key={branch.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <span>{branch.name_ar || branch.name} <span className="text-muted-foreground">· {enabled ? t('مفعّل', 'On') : t('متوقف', 'Off')}{!explicit ? ` (${t('الإعداد السابق', 'Previous setting')})` : ''}</span></span>
                    <button type="button" disabled={savingBranchReminder || waSettings.branch_notifications?.[branch.id]?.all_enabled === false} onClick={() => handleToggleEnabled(branch.id)} className={`px-3 py-1 rounded-lg text-white ${enabled ? 'bg-green-600' : 'bg-gray-500'}`}>{enabled ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}</button>
                  </div>;
                })}
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-muted">
                <div>
                  <p className="font-medium">{t('تفعيل التذكيرات التلقائية لهذا الفرع', 'Enable Auto Reminders for This Branch')}</p>
                  <p className="text-sm text-muted-foreground">{t(`يُرسل يومياً الساعة ${HOURS[waSettings.send_hour]?.label}`, `Sent daily at ${HOURS[waSettings.send_hour]?.label}`)}</p>
                </div>
                <button onClick={() => handleToggleEnabled()} disabled={!reminderSettingsBranchId || savingBranchReminder || !branchNotificationEnabled('all_enabled')} className={`relative w-12 h-6 rounded-full transition-colors ${branchNotificationEnabled('all_enabled') && ((waSettings.branch_reminders_enabled || {})[reminderSettingsBranchId] ?? waSettings.enabled) ? 'bg-green-500' : 'bg-gray-300'}`}>
                  <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${branchNotificationEnabled('all_enabled') && ((waSettings.branch_reminders_enabled || {})[reminderSettingsBranchId] ?? waSettings.enabled) ? (isRTL ? 'right-1' : 'translate-x-6') : (isRTL ? 'right-7' : 'translate-x-1')}`} />
                </button>
              </div>

              {/* Legacy reminder fields — collapsed; offsets below are primary */}
              <details className="border rounded-xl p-3 bg-muted/30">
                <summary className="cursor-pointer text-sm font-medium text-muted-foreground select-none">
                  {t('الإعدادات القديمة (تذكير أول/ثاني) — للتوافق فقط', 'Legacy reminder fields (1st / 2nd) — backward compatibility only')}
                </summary>
                <div className="mt-3 space-y-3">
              {/* Reminder 1 */}
              <div className="border rounded-xl p-4 space-y-2">
                <p className="text-sm font-semibold text-primary">{t('التذكير الأول', 'First Reminder')}</p>
                <label className="block text-sm font-medium">{t('إرسال قبل الانتهاء بـ (أيام)', 'Days before expiry')}</label>
                <div className="flex items-center gap-3">
                  <input type="number" min={1} max={30} value={waSettings.days_before}
                    onChange={e => setWaSettings(s => ({ ...s, days_before: parseInt(e.target.value) || 3 }))}
                    className="border rounded-lg px-3 py-2 w-24 text-center focus:outline-none focus:ring-2 focus:ring-primary" />
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200">
                    <Users className="w-4 h-4 text-blue-600" />
                    {targetInfo.loading ? <Loader2 className="w-4 h-4 animate-spin text-blue-500" /> :
                      <span className="text-sm font-semibold text-blue-700">{targetInfo.count} {t('عضو', 'members')}</span>}
                    <Button variant="ghost" size="sm" className="h-6 px-1" onClick={loadTargetCount}><RefreshCw className="w-3 h-3" /></Button>
                  </div>
                </div>
                {targetInfo.target_date && (
                  <div className="space-y-0.5">
                    <p className="text-xs text-muted-foreground">
                      {t(`ينتهي خلال ${waSettings.days_before} أيام (حتى ${targetInfo.target_date})`, `Expiring within ${waSettings.days_before} days (until ${targetInfo.target_date})`)}
                    </p>
                    {targetInfo.count_today > 0 && (
                      <p className="text-xs text-orange-600 font-medium">
                        {t(`سيُرسل اليوم لـ ${targetInfo.count_today} عضو`, `Today's send: ${targetInfo.count_today} members`)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Reminder 2 */}
              <div className="border rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-primary">{t('التذكير الثاني', 'Second Reminder')}</p>
                  <button onClick={() => setWaSettings(s => ({ ...s, reminder_2_enabled: !s.reminder_2_enabled }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${waSettings.reminder_2_enabled ? 'bg-green-500' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${waSettings.reminder_2_enabled ? (isRTL ? 'right-0.5' : 'translate-x-5') : (isRTL ? 'right-5' : 'translate-x-0.5')}`} />
                  </button>
                </div>
                {waSettings.reminder_2_enabled && (
                  <>
                    <label className="block text-sm font-medium">{t('إرسال قبل الانتهاء بـ (أيام)', 'Days before expiry')}</label>
                    <div className="flex items-center gap-3">
                      <input type="number" min={1} max={30} value={waSettings.days_before_2}
                        onChange={e => setWaSettings(s => ({ ...s, days_before_2: parseInt(e.target.value) || 1 }))}
                        className="border rounded-lg px-3 py-2 w-24 text-center focus:outline-none focus:ring-2 focus:ring-primary" />
                      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-purple-50 border border-purple-200">
                        <Users className="w-4 h-4 text-purple-600" />
                        {targetInfo.loading ? <Loader2 className="w-4 h-4 animate-spin text-purple-500" /> :
                          <span className="text-sm font-semibold text-purple-700">{targetInfo.count_2} {t('عضو', 'members')}</span>}
                      </div>
                    </div>
                    {targetInfo.target_date_2 && (
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">
                          {t(`سيُرسل لمن ينتهي اشتراكهم بتاريخ ${targetInfo.target_date_2}`, `Sends to members expiring ${targetInfo.target_date_2}`)}
                        </p>
                        {targetInfo.count_today_2 > 0 && (
                          <p className="text-xs text-purple-600 font-medium">
                            {t(`سيُرسل اليوم لـ ${targetInfo.count_today_2} عضو`, `Today's send: ${targetInfo.count_today_2} members`)}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
                {!waSettings.reminder_2_enabled && (
                  <p className="text-xs text-muted-foreground">{t('التذكير الثاني معطّل', 'Second reminder disabled')}</p>
                )}
              </div>
                </div>
              </details>

              {/* Multi-offset reminders (T-7 / T-3 / T-1 / T-0 ...) */}
              <div className="border rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-primary">{t('مواعيد التذكيرات (قبل الانتهاء)', 'Reminder Offsets (days before expiry)')}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = Array.isArray(waSettings.offsets) ? waSettings.offsets : [];
                      const used = new Set(cur.map(o => Number(o.days)));
                      let candidate = 0;
                      while (used.has(candidate) && candidate <= 60) candidate += 1;
                      if (candidate > 60) return;
                      const next = [...cur, { days: candidate, enabled: true }].sort((a, b) => Number(b.days) - Number(a.days));
                      setWaSettings(s => ({ ...s, offsets: next }));
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    + {t('إضافة', 'Add offset')}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">{t('0 = يوم الانتهاء (T-0). كل صف يمكن تفعيله أو إيقافه دون حذفه.', '0 = day of expiry (T-0). Each row can be toggled on/off without deleting it.')}</p>
                <div className="space-y-2">
                  {(waSettings.offsets || []).map((o, i) => {
                    const dayKey = String(Number(o.days));
                    const tplMap = waSettings.templates || {};
                    const overrideValue = tplMap[dayKey] || '';
                    const hasOverride = overrideValue.length > 0;
                    return (
                      <div key={i} className="bg-background border rounded-lg px-2 py-1.5 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={o.days}
                            onChange={e => {
                              const v = Math.max(0, Math.min(60, parseInt(e.target.value, 10) || 0));
                              setWaSettings(s => {
                                const next = [...(s.offsets || [])];
                                next[i] = { ...next[i], days: v };
                                return { ...s, offsets: next };
                              });
                            }}
                            className="w-20 border rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                            dir="ltr"
                          />
                          <span className="text-xs text-muted-foreground flex-1">
                            {Number(o.days) === 0
                              ? t('يوم الانتهاء (T-0)', 'Day of expiry (T-0)')
                              : t(`قبل ${o.days} يوم`, `${o.days} days before`)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setWaSettings(s => {
                                const next = [...(s.offsets || [])];
                                next[i] = { ...next[i], enabled: !next[i].enabled };
                                return { ...s, offsets: next };
                              });
                            }}
                            className={`relative w-9 h-5 rounded-full transition-colors ${o.enabled ? 'bg-green-500' : 'bg-gray-300'}`}
                            title={o.enabled ? t('مفعّل', 'Enabled') : t('متوقف', 'Disabled')}
                          >
                            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${o.enabled ? (isRTL ? 'right-0.5' : 'translate-x-[18px]') : (isRTL ? 'right-[18px]' : 'translate-x-0.5')}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWaSettings(s => {
                                const next = (s.offsets || []).filter((_, j) => j !== i);
                                // Also drop the matching override entry, if any.
                                const nextTpl = { ...(s.templates || {}) };
                                delete nextTpl[String(Number(o.days))];
                                return { ...s, offsets: next, templates: nextTpl };
                              });
                            }}
                            className="text-xs text-red-600 hover:bg-red-50 rounded px-2 py-1"
                            title={t('حذف', 'Remove')}
                          >
                            ×
                          </button>
                        </div>
                        <details className="text-xs" open={hasOverride}>
                          <summary className="cursor-pointer text-muted-foreground hover:text-foreground select-none">
                            {hasOverride
                              ? t('قالب مخصص لهذا الموعد ✓', 'Custom template for this offset ✓')
                              : t('استخدام قالب مخصص لهذا الموعد', 'Use a custom template for this offset')}
                          </summary>
                          <div className="mt-1.5 space-y-1">
                            <textarea
                              value={overrideValue}
                              onChange={e => {
                                const v = e.target.value;
                                setWaSettings(s => {
                                  const nextTpl = { ...(s.templates || {}) };
                                  if (v === '') delete nextTpl[dayKey];
                                  else nextTpl[dayKey] = v;
                                  return { ...s, templates: nextTpl };
                                });
                              }}
                              rows={3}
                              maxLength={1000}
                              placeholder={t('فارغ = استخدام القالب المشترك أدناه', 'Empty = falls back to the shared template below')}
                              className="w-full border rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-primary bg-background"
                              dir="auto"
                            />
                            <p className="text-[10px] text-muted-foreground">
                              {t('المتغيرات المتاحة: {name} {activity} {days} {end_date} {fee}', 'Available variables: {name} {activity} {days} {end_date} {fee}')}
                            </p>
                          </div>
                        </details>
                      </div>
                    );
                  })}
                  {(!waSettings.offsets || waSettings.offsets.length === 0) && (
                    <p className="text-xs text-muted-foreground italic">{t('لا توجد مواعيد. أضف عرضاً واحداً على الأقل.', 'No offsets configured. Add at least one.')}</p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">{t('ساعة الإرسال اليومي', 'Daily Send Time')}</label>
                <select value={waSettings.send_hour} onChange={e => setWaSettings(s => ({ ...s, send_hour: parseInt(e.target.value) }))}
                  className="border rounded-lg px-3 py-2 w-40 focus:outline-none focus:ring-2 focus:ring-primary bg-background">
                  {HOURS.map(h => <option key={h.value} value={h.value}>{h.label}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">{t('نص الرسالة (التذكير التلقائي)', 'Message Template (auto reminders)')}</label>
                <p className="text-xs text-muted-foreground mb-2">{t('المتغيرات: {name} الاسم، {activity} النشاط، {days} الأيام، {end_date} تاريخ الانتهاء، {fee} المبلغ', 'Variables: {name}, {activity}, {days}, {end_date}, {fee}')}</p>
                <textarea value={waSettings.message_template}
                  onChange={e => setWaSettings(s => ({ ...s, message_template: e.target.value }))}
                  rows={5} dir="auto"
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none" />
                <button onClick={() => setShowPreview(p => !p)} className="flex items-center gap-1 text-xs text-primary mt-2 hover:underline">
                  <Eye className="w-3 h-3" />
                  {showPreview ? t('إخفاء المعاينة', 'Hide preview') : t('معاينة الرسالة', 'Preview message')}
                </button>
                {showPreview && (
                  <div className="mt-2 p-4 rounded-xl bg-green-50 border border-green-200 text-sm whitespace-pre-wrap" dir="auto">
                    <p className="text-xs font-semibold text-green-700 mb-2">{t('معاينة:', 'Preview:')}</p>
                    {messagePreview}
                  </div>
                )}
              </div>

              {/* Manual reminder template (used by Renewals page WA buttons) */}
              <div>
                <label className="block text-sm font-medium mb-1">{t('نص الرسالة اليدوية (صفحة التجديدات)', 'Manual Reminder Template (Renewals page)')}</label>
                <p className="text-xs text-muted-foreground mb-2">{t('يُستخدم عند الضغط على زر التذكير في صفحة التجديدات. المتغيرات: {name}، {activity}، {days}، {end_date}، {fee}', 'Used when sending reminders from the Renewals page. Variables: {name}, {activity}, {days}, {end_date}, {fee}')}</p>
                <textarea value={waSettings.manual_reminder_template}
                  onChange={e => setWaSettings(s => ({ ...s, manual_reminder_template: e.target.value }))}
                  rows={5} dir="auto"
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none" />
              </div>

              {/* Expired-subscription reminder template (past-tense wording) */}
              <div>
                <label className="block text-sm font-medium mb-1">{t('نص التذكير بعد انتهاء الاشتراك', 'Expired Subscription Reminder Template')}</label>
                <p className="text-xs text-muted-foreground mb-2">{t('يُستخدم تلقائياً بدل النص اليدوي عندما يكون تاريخ انتهاء الاشتراك قد مضى (الاشتراك انتهى بتاريخ...). المتغيرات: {name}، {activity}، {days}، {end_date}، {fee}', 'Automatically used instead of the manual template when the subscription end date has already passed. Variables: {name}, {activity}, {days}, {end_date}, {fee}')}</p>
                <textarea value={waSettings.manual_reminder_expired_template}
                  onChange={e => setWaSettings(s => ({ ...s, manual_reminder_expired_template: e.target.value }))}
                  rows={5} dir="auto"
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none" />
              </div>

              {/* Welcome template for new members (used by Members page WA button) */}
              <div>
                <label className="block text-sm font-medium mb-1">{t('نص رسالة الترحيب بالعضو الجديد (صفحة الأعضاء)', 'New Member Welcome Template (Members page)')}</label>
                <p className="text-xs text-muted-foreground mb-2">{t('يُستخدم عند الضغط على زر الترحيب بجانب رقم العضو في صفحة الأعضاء. المتغيرات: {name}، {activity}، {end_date}، {fee}', 'Used when sending a welcome from the Members page WhatsApp button. Variables: {name}, {activity}, {end_date}, {fee}')}</p>
                <textarea value={waSettings.welcome_template}
                  onChange={e => setWaSettings(s => ({ ...s, welcome_template: e.target.value }))}
                  rows={5} dir="auto"
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none" />
              </div>

              {/* Push & Portal notification channels */}
              <div className="border rounded-xl p-4 space-y-4 bg-muted/30">
                <p className="text-sm font-semibold">{t('قنوات الإشعار الإضافية (تعمل دون اتصال واتساب)', 'Extra notification channels (work without WhatsApp)')}</p>
                <p className="text-xs text-muted-foreground">{t('الفرع:', 'Branch:')} {branches.find(branch => branch.id === reminderSettingsBranchId)?.name_ar || branches.find(branch => branch.id === reminderSettingsBranchId)?.name || t('اختر الفرع أعلاه', 'Choose a branch above')}</p>

                {/* Push toggle */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{t('إشعار Push للجوال/المتصفح', 'Mobile / Browser Push')}</p>
                    <p className="text-xs text-muted-foreground">{t('يصل للأعضاء المشتركين في الإشعارات', 'Reaches members subscribed to notifications')}</p>
                  </div>
                  <button onClick={() => handleToggleBranchNotification('push_enabled')} disabled={!reminderSettingsBranchId || savingBranchNotification || !branchNotificationEnabled('all_enabled')}
                    className={`relative w-10 h-5 rounded-full transition-colors ${branchNotificationEnabled('push_enabled') ? 'bg-green-500' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${branchNotificationEnabled('push_enabled') ? (isRTL ? 'right-0.5' : 'translate-x-5') : (isRTL ? 'right-5' : 'translate-x-0.5')}`} />
                  </button>
                </div>

                {branchNotificationEnabled('push_enabled') && (
                  <div className="space-y-2 ps-2 border-s-2 border-green-400">
                    <div>
                      <label className="block text-xs font-medium mb-1">{t('عنوان الإشعار', 'Push title')}</label>
                      <input type="text" value={waSettings.push_title_template}
                        onChange={e => setWaSettings(s => ({ ...s, push_title_template: e.target.value }))}
                        className="w-full border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary" dir="auto" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">{t('نص الإشعار', 'Push body')}</label>
                      <p className="text-xs text-muted-foreground mb-1">{t('المتغيرات: {name}، {activity}، {days}، {end_date}', 'Variables: {name}, {activity}, {days}, {end_date}')}</p>
                      <input type="text" value={waSettings.push_body_template}
                        onChange={e => setWaSettings(s => ({ ...s, push_body_template: e.target.value }))}
                        className="w-full border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary" dir="auto" />
                    </div>
                  </div>
                )}

                {/* Portal toggle */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{t('إشعار بوابة العضو', 'Member portal notification')}</p>
                    <p className="text-xs text-muted-foreground">{t('يظهر داخل تطبيق العضو في قسم الإشعارات', 'Appears inside the member app under notifications')}</p>
                  </div>
                  <button onClick={() => handleToggleBranchNotification('portal_enabled')} disabled={!reminderSettingsBranchId || savingBranchNotification || !branchNotificationEnabled('all_enabled')}
                    className={`relative w-10 h-5 rounded-full transition-colors ${branchNotificationEnabled('portal_enabled') ? 'bg-green-500' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${branchNotificationEnabled('portal_enabled') ? (isRTL ? 'right-0.5' : 'translate-x-5') : (isRTL ? 'right-5' : 'translate-x-0.5')}`} />
                  </button>
                </div>
              </div>

              {/* Manager WhatsApp alerts for new admin notifications (admin-only) */}
              {user?.is_admin && (
              <div className="border rounded-xl p-4 space-y-3 bg-muted/30">
                <p className="text-xs text-muted-foreground">{t('الفرع:', 'Branch:')} {branches.find(branch => branch.id === reminderSettingsBranchId)?.name_ar || branches.find(branch => branch.id === reminderSettingsBranchId)?.name || t('اختر الفرع أعلاه', 'Choose a branch above')}</p>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">{t('تنبيه المدير على واتساب 🔔', 'Manager WhatsApp alerts 🔔')}</p>
                    <p className="text-xs text-muted-foreground">{t('يرسل كل إشعار جديد في جرس لوحة التحكم (رسائل الأعضاء، تنبيهات التجديد…) إلى رقم المدير. يتطلب اتصال الواتساب.', 'Forwards every new dashboard bell notification (member messages, renewal alerts…) to the manager. Requires WhatsApp connection.')}</p>
                  </div>
                  <button onClick={() => handleToggleBranchNotification('admin_alert_enabled')} disabled={!reminderSettingsBranchId || savingBranchNotification || !branchNotificationEnabled('all_enabled')}
                    className={`relative w-10 h-5 rounded-full transition-colors ${branchNotificationEnabled('admin_alert_enabled') ? 'bg-green-500' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${branchNotificationEnabled('admin_alert_enabled') ? (isRTL ? 'right-0.5' : 'translate-x-5') : (isRTL ? 'right-5' : 'translate-x-0.5')}`} />
                  </button>
                </div>
                {branchNotificationEnabled('admin_alert_enabled') && (
                  <div className="ps-2 border-s-2 border-green-400">
                    <label className="block text-xs font-medium mb-1">{t('رقم واتساب المدير', "Manager's WhatsApp number")}</label>
                    <input type="tel" value={waSettings.admin_alert_phone || ''}
                      onChange={e => setWaSettings(s => ({ ...s, admin_alert_phone: e.target.value }))}
                      placeholder="05xxxxxxxx" dir="ltr"
                      className="w-full sm:w-64 border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
                  </div>
                )}
              </div>
              )}

              <Button onClick={handleSaveSettings} disabled={savingSettings} className="w-full">
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin me-2" /> : <Settings className="w-4 h-4 me-2" />}
                {t('حفظ الإعدادات', 'Save Settings')}
              </Button>
            </div>

            {/* Test & Manual Send */}
            <div className="rounded-2xl border p-6 bg-card space-y-5">
              <div className="flex items-center gap-2">
                <PhoneCall className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-bold">{t('إرسال يدوي', 'Manual Send')}</h2>
              </div>

              {/* Test to single phone */}
              <div>
                <label className="block text-sm font-medium mb-2">{t('إرسال تجريبي لرقم محدد', 'Test send to number')}</label>
                <div className="flex gap-2">
                  <input type="text" placeholder={t('رقم الهاتف (0501234567)', 'Phone (0501234567)')}
                    value={testPhone} onChange={e => setTestPhone(e.target.value)} dir="ltr"
                    className="flex-1 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
                  <Button onClick={handleSendTest} disabled={sendingTest} variant="outline">
                    {sendingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span className="ms-1">{t('إرسال', 'Send')}</span>
                  </Button>
                </div>
              </div>

              {/* Send to selected members */}
              <div className="border-t pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">{t('إرسال لأعضاء محددين', 'Send to Selected Members')}</p>
                  <div className="flex items-center gap-2">
                    {selectedMembers.length > 0 && (
                      <Badge variant="secondary">{selectedMembers.length} {t('محدد', 'selected')}</Badge>
                    )}
                    {!members.length && (
                      <Button variant="ghost" size="sm" onClick={loadMembers} disabled={loadingMembers}>
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingMembers ? 'animate-spin' : ''}`} />
                        <span className="ms-1 text-xs">{t('تحميل', 'Load')}</span>
                      </Button>
                    )}
                  </div>
                </div>

                {/* Filters */}
                <div className="flex gap-2 flex-wrap">
                  <Filter className="w-4 h-4 text-muted-foreground self-center" />
                  <Select value={subscriptionFilter} onValueChange={value => { setSubscriptionFilter(value); setSelectedMembers([]); setSelectAll(false); }}>
                    <SelectTrigger className="min-w-[150px] h-9 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">{t('اشتراك سارٍ', 'Active subscription')}</SelectItem>
                      <SelectItem value="expired">{t('اشتراك منتهٍ', 'Expired subscription')}</SelectItem>
                      <SelectItem value="all">{t('الكل', 'All members')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <MultiSelectPopover
                    values={filterActivities}
                    onChange={setFilterActivities}
                    options={recipientActivities.filter(a => a.id).map(a => ({ id: a.id, label: isRTL ? a.name_ar : a.name }))}
                    allLabel={t('جميع الأنشطة', 'All Activities')}
                    minWidth={140}
                  />
                  <MultiSelectPopover
                    values={filterDays}
                    onChange={setFilterDays}
                    options={DAY_OPTIONS.map(d => ({ id: d.id, label: isRTL ? d.ar : d.en }))}
                    allLabel={t('جميع الأيام', 'All Days')}
                    minWidth={120}
                  />
                  {isAdmin && branches.length > 0 && (
                    <Select value={filterBranch} onValueChange={changeRecipientBranch}>
                      <SelectTrigger className="flex-1 min-w-[140px] h-9 text-sm"><SelectValue placeholder={t('جميع الفروع', 'All Branches')} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t('جميع الفروع', 'All Branches')}</SelectItem>
                        {branches.filter(b => b.id).map(b => <SelectItem key={b.id} value={b.id}>{b.name_ar || b.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {/* Select All */}
                {filteredMembers.length > 0 && (
                  <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg cursor-pointer" onClick={toggleSelectAll}>
                    <Checkbox checked={selectAll} onCheckedChange={toggleSelectAll} />
                    <span className="text-sm font-medium">{t('تحديد الكل', 'Select All')}</span>
                    <span className="text-xs text-muted-foreground">({filteredMembers.length})</span>
                  </div>
                )}

                {/* Members List */}
                {loadingMembers ? (
                  <div className="py-6 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></div>
                ) : members.length === 0 ? (
                  <div className="text-center py-6 text-muted-foreground text-sm border-2 border-dashed rounded-xl">
                    <Users className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p>{t('اضغط "تحميل" لعرض الأعضاء', 'Press "Load" to show members')}</p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[350px] overflow-y-auto">
                    {isAdmin && branches.length > 0 ? Object.keys(membersByBranch).map(bid => {
                      const bm = membersByBranch[bid];
                      const exp = expandedBranches[bid];
                      const allSel = bm.every(m => selectedMembers.includes(m.id));
                      const someSel = bm.some(m => selectedMembers.includes(m.id));
                      return (
                        <div key={bid} className="border rounded-xl overflow-hidden">
                          <div className="flex items-center justify-between p-3 bg-muted/40 cursor-pointer hover:bg-muted/60" onClick={() => toggleBranchExpanded(bid)}>
                            <div className="flex items-center gap-2">
                              <Checkbox checked={allSel} className={someSel && !allSel ? 'opacity-50' : ''}
                                onCheckedChange={e => { e.stopPropagation(); toggleBranchMembers(bid, bm); }}
                                onClick={e => e.stopPropagation()} />
                              <Building2 className="w-4 h-4 text-primary" />
                              <span className="font-semibold text-sm">{getBranchName(bid)}</span>
                              <Badge variant="secondary" className="text-xs">{bm.length}</Badge>
                            </div>
                            {exp ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </div>
                          {exp && (
                            <div className="divide-y">
                              {bm.map(m => {
                                const endDate = getMemberEndDate(m);
                                const fmt = endDate ? formatEndDate(endDate) : null;
                                return (
                                <div key={m.id}
                                  className={`flex items-center justify-between px-4 py-2.5 cursor-pointer transition-colors ${selectedMembers.includes(m.id) ? 'bg-primary/8' : 'hover:bg-muted/20'}`}
                                  onClick={() => toggleMember(m.id)}>
                                  <div className="flex items-center gap-3">
                                    <Checkbox checked={selectedMembers.includes(m.id)} onClick={e => e.stopPropagation()} onCheckedChange={() => toggleMember(m.id)} />
                                    <span className="text-sm font-medium">{isRTL ? m.name_ar : m.name}</span>
                                  </div>
                                  <div className="flex flex-col items-end gap-0.5">
                                    <span className="text-xs text-muted-foreground" dir="ltr">{m.phone}</span>
                                    {fmt && <span className={`text-xs font-medium ${fmt.color}`}>{t('ينتهي', 'ends')} {fmt.label}</span>}
                                  </div>
                                </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }) : filteredMembers.map(m => {
                      const endDate = getMemberEndDate(m);
                      const fmt = endDate ? formatEndDate(endDate) : null;
                      return (
                      <div key={m.id}
                        className={`flex items-center justify-between px-4 py-2.5 rounded-xl border cursor-pointer transition-colors ${selectedMembers.includes(m.id) ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`}
                        onClick={() => toggleMember(m.id)}>
                        <div className="flex items-center gap-3">
                          <Checkbox checked={selectedMembers.includes(m.id)} onClick={e => e.stopPropagation()} onCheckedChange={() => toggleMember(m.id)} />
                          <span className="text-sm font-medium">{isRTL ? m.name_ar : m.name}</span>
                        </div>
                        <div className="flex flex-col items-end gap-0.5">
                          <span className="text-xs text-muted-foreground" dir="ltr">{m.phone}</span>
                          {fmt && <span className={`text-xs font-medium ${fmt.color}`}>{t('ينتهي', 'ends')} {fmt.label}</span>}
                        </div>
                      </div>
                      );
                    })}
                    {filteredMembers.length === 0 && members.length > 0 && (
                      <div className="text-center py-6 text-muted-foreground text-sm">{t('لا يوجد أعضاء بهذا الفلتر', 'No members match filter')}</div>
                    )}
                  </div>
                )}

                {/* Message Composer */}
                <div className="border rounded-xl p-4 bg-muted/20 space-y-3">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-primary" />
                    <p className="text-sm font-semibold">{t('نص الرسالة', 'Message')}</p>
                  </div>

                  {/* Type selector */}
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">{t('نوع الرسالة', 'Message Type')}</label>
                    <Select value={connTabMsgType} onValueChange={handleConnTabMsgTypeChange}>
                      <SelectTrigger className="h-9 text-sm bg-background"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="template">{t('رسالة التذكير (من الإعدادات)', 'Reminder Template (from settings)')}</SelectItem>
                        <SelectItem value="custom">{t('مخصص', 'Custom')}</SelectItem>
                        <SelectItem value="payment_reminder">{t('تذكير دفع', 'Payment Reminder')}</SelectItem>
                        <SelectItem value="expiry_alert">{t('تنبيه انتهاء', 'Expiry Alert')}</SelectItem>
                        <SelectItem value="promotion">{t('عرض خاص', 'Promotion')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Template preview */}
                  {connTabMsgType === 'template' && (
                    <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-sm whitespace-pre-wrap text-muted-foreground" dir="auto">
                      <p className="text-xs font-semibold text-green-700 mb-1">{t('الرسالة المحفوظة:', 'Saved template:')}</p>
                      {waSettings.message_template}
                    </div>
                  )}

                  {/* Custom / preset textarea */}
                  {connTabMsgType !== 'template' && (
                    <div>
                      <Textarea
                        value={connTabCustomMsg}
                        onChange={e => setConnTabCustomMsg(e.target.value)}
                        placeholder={t('أدخل نص الرسالة...', 'Enter message text...')}
                        rows={5}
                        dir="auto"
                        className="text-sm resize-none bg-background"
                      />
                      <p className="text-xs text-muted-foreground mt-1">{connTabCustomMsg.length} {t('حرف', 'chars')}</p>
                    </div>
                  )}
                </div>

                {/* Send to selected */}
                {sendingToSelected && sendToSelectedProgress.total > 0 && (
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{t('جاري الإرسال...', 'Sending...')}</span>
                      <span>{sendToSelectedProgress.done} / {sendToSelectedProgress.total}</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-green-500 transition-all duration-300 rounded-full"
                        style={{ width: `${(sendToSelectedProgress.done / sendToSelectedProgress.total) * 100}%` }} />
                    </div>
                  </div>
                )}
                <Button
                  onClick={handleSendToSelectedViaSession}
                  disabled={!selectedMembers.length || sendingToSelected}
                  className="w-full gap-2"
                >
                  {sendingToSelected ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {sendingToSelected
                    ? t(`إرسال ${sendToSelectedProgress.done}/${sendToSelectedProgress.total}...`, `Sending ${sendToSelectedProgress.done}/${sendToSelectedProgress.total}...`)
                    : t(`إرسال الرسالة لـ ${selectedMembers.length} عضو`, `Send to ${selectedMembers.length} members`)}
                </Button>
              </div>

              {/* Send all reminders now */}
              <div className="border-t pt-4">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm font-medium">{t('إرسال التذكيرات التلقائية الآن', 'Send Auto Reminders Now')}</p>
                </div>
                <p className="text-xs text-muted-foreground mb-3">
                  {t(
                    `تعتمد التذكيرات على الفترات المفعّلة في الإعدادات (${(waSettings.offsets || []).filter(offset => offset.enabled).map(offset => offset.days).join('، ') || '—'} يوم). ستعرض المعاينة العدد النهائي والقنوات قبل الإرسال.`,
                    `Reminders use the configured enabled offsets (${(waSettings.offsets || []).filter(offset => offset.enabled).map(offset => offset.days).join(', ') || '—'} days). The preview shows the authoritative count and channels before sending.`
                  )}
                </p>
                <Button onClick={loadReminderPreview} disabled={sendingNow || reminderPreview.loading} className="w-full" variant="outline">
                  {reminderPreview.loading ? <Loader2 className="w-4 h-4 animate-spin me-2" /> : <MessageSquare className="w-4 h-4 me-2" />}
                  {t('إرسال التذكيرات الآن', 'Send Reminders Now')}
                </Button>
              </div>
            </div>

            <Dialog
              open={reminderPreview.open}
              onOpenChange={open => {
                if (!open) closeReminderPreview();
              }}
            >
              <DialogContent
                className="max-w-5xl"
                dir={isRTL ? 'rtl' : 'ltr'}
                data-testid="reminder-preview-dialog"
              >
                <DialogHeader>
                  <DialogTitle>{t('تأكيد إرسال التذكيرات', 'Confirm reminder send')}</DialogTitle>
                </DialogHeader>

                {reminderPreview.loading ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-12" role="status">
                    <Loader2 className="w-7 h-7 animate-spin text-primary" />
                    <p className="text-sm text-muted-foreground">{t('جاري إعداد المعاينة...', 'Preparing preview...')}</p>
                  </div>
                ) : reminderPreview.error && !reminderPreview.data ? (
                  <div className="space-y-4 py-6 text-center" role="alert">
                    <AlertTriangle className="w-8 h-8 mx-auto text-red-600" />
                    <p className="text-sm text-red-700">{reminderPreview.error}</p>
                    <Button type="button" variant="outline" onClick={loadReminderPreview}>
                      <RefreshCw className="w-4 h-4 me-2" />
                      {t('إعادة المحاولة', 'Try again')}
                    </Button>
                  </div>
                ) : reminderPreview.data && (
                  <div className="space-y-4">
                    <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">
                          {t(`${reminderPreview.data.member_count ?? 0} عضو`, `${reminderPreview.data.member_count ?? 0} members`)}
                        </Badge>
                        <Badge variant="secondary">
                          {t(`${reminderPreview.data.count ?? 0} تذكير مستهدف`, `${reminderPreview.data.count ?? 0} targeted reminders`)}
                        </Badge>
                        {(reminderPreview.data.channels || []).map(channel => (
                          <Badge key={channel} variant="outline">
                            {{
                              whatsapp: t('واتساب', 'WhatsApp'),
                              push: t('إشعار Push', 'Push'),
                              portal: t('بوابة العضو', 'Portal'),
                            }[channel] || channel}
                          </Badge>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t('القنوات المفعّلة موضحة أعلاه؛ وصول الإشعار يعتمد على توفر رقم صالح أو اشتراك إشعارات واتصال الخدمة.', 'Enabled channels are shown above; delivery depends on valid contact details, notification subscriptions, and service connectivity.')}
                      </p>
                      {reminderPreview.data.expires_at && (
                        <p className="text-xs text-muted-foreground">
                          {t('صلاحية المعاينة حتى:', 'Preview valid until:')}{' '}
                          <span dir="ltr">{new Date(reminderPreview.data.expires_at).toLocaleString(language === 'ar' ? 'ar-SA' : 'en-US')}</span>
                        </p>
                      )}
                    </div>

                    {(reminderPreview.data.recipients || []).length === 0 ? (
                      <div className="py-10 text-center text-sm text-muted-foreground" role="status">
                        <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        {t('لا يوجد مستلمون مطابقون لفترات التذكير الحالية.', 'No recipients match the current reminder offsets.')}
                      </div>
                    ) : (
                      <div className="max-h-[50vh] overflow-auto rounded-lg border">
                        <table className="w-full min-w-[760px] text-sm">
                          <thead className="sticky top-0 bg-background shadow-sm">
                            <tr>
                              <th className="text-start p-3">{t('العضو', 'Member')}</th>
                              <th className="text-start p-3">{t('النشاط', 'Activity')}</th>
                              <th className="text-start p-3">{t('الفرع', 'Branch')}</th>
                              <th className="text-start p-3">{t('انتهاء الاشتراك', 'Expiry')}</th>
                              <th className="text-center p-3">{t('حضور الاشتراك الحالي', 'Current subscription attended')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(reminderPreview.data.recipients || []).map((recipient, index) => (
                              <tr
                                key={`${recipient.member_id}-${recipient.activity_id}-${index}`}
                                className="border-t"
                              >
                                <td className="p-3 font-medium">{recipient.member_name || '—'}</td>
                                <td className="p-3">{recipient.activity_name || '—'}</td>
                                <td className="p-3">{recipient.branch_name || '—'}</td>
                                <td className="p-3" dir="ltr">{recipient.end_date || '—'}</td>
                                <td className="p-3 text-center">{recipient.attended_sessions ?? 0}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {reminderPreview.error && (
                      <p className="text-sm text-red-700" role="alert">{reminderPreview.error}</p>
                    )}
                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                      <Button type="button" variant="outline" onClick={closeReminderPreview} disabled={sendingNow}>
                        {t('إلغاء', 'Cancel')}
                      </Button>
                      <Button
                        type="button"
                        onClick={handleSendNow}
                        disabled={sendingNow || !(reminderPreview.data.recipients || []).length}
                        data-testid="confirm-reminder-send"
                      >
                        {sendingNow ? <Loader2 className="w-4 h-4 animate-spin me-2" /> : <Send className="w-4 h-4 me-2" />}
                        {sendingNow
                          ? t('جاري الإرسال...', 'Sending...')
                          : t('تأكيد وإرسال التذكيرات', 'Confirm and send reminders')}
                      </Button>
                    </div>
                  </div>
                )}
              </DialogContent>
            </Dialog>

            {/* Send Log */}
            <div className="rounded-2xl border p-6 bg-card">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-primary" />
                  <h2 className="text-lg font-bold">{t('سجل الإرسال', 'Send History')}</h2>
                  {sendLogs.length > 0 && <span className="text-xs bg-muted px-2 py-0.5 rounded-full">{sendLogs.length}</span>}
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => { loadSendLogs(); setShowLogs(true); }} disabled={loadingLogs}>
                    <RefreshCw className={`w-4 h-4 ${loadingLogs ? 'animate-spin' : ''}`} />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setShowLogs(p => !p)}>{showLogs ? t('إخفاء', 'Hide') : t('عرض', 'Show')}</Button>
                </div>
              </div>
              {showLogs && (
                loadingLogs ? <div className="text-center py-6"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div> :
                sendLogs.length === 0 ? <div className="text-center py-8 text-muted-foreground text-sm">{t('لا توجد رسائل بعد', 'No messages yet')}</div> :
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b">
                      <th className="text-start py-2 pe-4 font-medium text-muted-foreground">{t('الوقت', 'Time')}</th>
                      <th className="text-start py-2 pe-4 font-medium text-muted-foreground">{t('العضو', 'Member')}</th>
                      <th className="text-start py-2 pe-4 font-medium text-muted-foreground">{t('النشاط', 'Activity')}</th>
                      <th className="text-center py-2 font-medium text-muted-foreground">{t('الحالة', 'Status')}</th>
                    </tr></thead>
                    <tbody>{sendLogs.map((log, i) => (
                      <tr key={i} className="border-b last:border-0 hover:bg-muted/40">
                        <td className="py-2 pe-4 text-xs text-muted-foreground whitespace-nowrap">{new Date(log.timestamp).toLocaleString(isRTL ? 'ar-SA' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })}</td>
                        <td className="py-2 pe-4 font-medium">{log.member_name}</td>
                        <td className="py-2 pe-4 text-muted-foreground">{log.activities}</td>
                        <td className="py-2 text-center">
                          {log.success ? <span className="inline-flex items-center gap-1 text-green-600 text-xs"><CheckCircle2 className="w-3.5 h-3.5" />{t('نجح', 'Sent')}</span>
                            : <span className="inline-flex items-center gap-1 text-red-500 text-xs"><XCircle className="w-3.5 h-3.5" />{t('فشل', 'Failed')}</span>}
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {!showLogs && sendLogs.length > 0 && (
                <p className="text-xs text-muted-foreground">{t(`${sendLogs.length} رسالة — آخرها: ${new Date(sendLogs[0].timestamp).toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' })}`, `${sendLogs.length} entries — latest: ${new Date(sendLogs[0].timestamp).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' })}`)}</p>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════
            TAB 2: MANUAL WHATSAPP MESSAGES
        ══════════════════════════════════════════ */}
        {activeTab === 'manual' && (
          <div className="space-y-4">
            <Card className="border-amber-500/30 bg-amber-500/5">
              <CardContent className="p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-sm text-amber-700">{t('يمكن الإرسال تلقائيًا من رقم فرع كل مستلم إذا كان الفرع متصلًا. تظهر حالة الاتصال قبل التأكيد؛ الفروع غير المتصلة تُستبعد من الإرسال التلقائي.', 'Send automatically from each recipient’s connected branch. Review connections before confirming; disconnected branches are excluded.')}</p>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Recipients */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between">
                    <div className="flex items-center gap-2"><Users className="w-5 h-5 text-primary" />{t('اختر المستلمين', 'Select Recipients')}</div>
                    <Badge variant="outline">{selectedMembers.length} {t('محدد', 'selected')}</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex gap-2 flex-wrap">
                    <Filter className="w-4 h-4 text-muted-foreground self-center" />
                    <Select value={subscriptionFilter} onValueChange={value => { setSubscriptionFilter(value); setSelectedMembers([]); setSelectAll(false); }}>
                      <SelectTrigger className="min-w-[150px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">{t('اشتراك سارٍ', 'Active subscription')}</SelectItem>
                        <SelectItem value="expired">{t('اشتراك منتهٍ', 'Expired subscription')}</SelectItem>
                        <SelectItem value="all">{t('الكل', 'All members')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <MultiSelectPopover
                      values={filterActivities}
                      onChange={setFilterActivities}
                      options={recipientActivities
                        .filter(a => a.id)
                        .map(a => {
                          const label = (isRTL ? a.name_ar : a.name) || a.name_ar || a.name || t('نشاط بدون اسم', 'Unnamed activity');
                          const identity = `${a.name_ar || ''} ${a.name || ''}`.toLocaleLowerCase();
                          let group = t('كل الأنشطة الأخرى', 'All other activities');
                          if (/سباح|swim/.test(identity)) group = t('كل السباحة', 'All swimming');
                          else if (/قدم|كره|كرة|football|soccer/.test(identity)) group = t('كل كرة القدم', 'All football');
                          else if (/كارات|karate/.test(identity)) group = t('كل الكاراتيه', 'All karate');
                          return { id: a.id, label, group };
                        })
                        .sort((a, b) => a.group.localeCompare(b.group, isRTL ? 'ar' : 'en') || a.label.localeCompare(b.label, isRTL ? 'ar' : 'en'))}
                      allLabel={t('جميع الأنشطة', 'All Activities')}
                      minWidth={140}
                      grouped
                    />
                    <MultiSelectPopover
                      values={filterDays}
                      onChange={setFilterDays}
                      options={DAY_OPTIONS.map(d => ({ id: d.id, label: isRTL ? d.ar : d.en }))}
                      allLabel={t('جميع الأيام', 'All Days')}
                      minWidth={120}
                    />
                    {isAdmin && branches.length > 0 && (
                      <Select value={filterBranch} onValueChange={changeRecipientBranch}>
                        <SelectTrigger className="flex-1 min-w-[140px]"><SelectValue placeholder={t('الفروع', 'Branches')} /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">{t('جميع الفروع', 'All Branches')}</SelectItem>
                          {branches.filter(b => b.id).map(b => <SelectItem key={b.id} value={b.id}>{b.name_ar || b.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg cursor-pointer" onClick={toggleSelectAll}>
                    <Checkbox checked={selectAll} onClick={e => e.stopPropagation()} onCheckedChange={toggleSelectAll} />
                    <span className="font-medium text-sm">{t('تحديد الكل', 'Select All')}</span>
                    <span className="text-xs text-muted-foreground">({filteredMembers.length} {t('نتيجة', 'results')})</span>
                  </div>

                  {loadingMembers ? <div className="py-8 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div> : (
                    <div className="space-y-2 max-h-[400px] overflow-y-auto">
                      {isAdmin && branches.length > 0 ? Object.keys(membersByBranch).map(bid => {
                        const bm = membersByBranch[bid];
                        const exp = expandedBranches[bid];
                        const allSel = bm.every(m => selectedMembers.includes(m.id));
                        const someSel = bm.some(m => selectedMembers.includes(m.id));
                        return (
                          <div key={bid} className="border rounded-lg overflow-hidden">
                            <div className="flex items-center justify-between p-3 bg-muted/30 cursor-pointer hover:bg-muted/50" onClick={() => toggleBranchExpanded(bid)}>
                              <div className="flex items-center gap-2">
                                <Checkbox checked={allSel} className={someSel && !allSel ? 'opacity-50' : ''} onCheckedChange={e => { e.stopPropagation(); toggleBranchMembers(bid, bm); }} onClick={e => e.stopPropagation()} />
                                <Building2 className="w-4 h-4 text-primary" />
                                <span className="font-semibold text-sm">{getBranchName(bid)}</span>
                                <Badge variant="secondary" className="text-xs">{bm.length}</Badge>
                              </div>
                              {exp ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </div>
                            {exp && <div className="divide-y">{bm.map(m => (
                              <div key={m.id} className={`flex items-center justify-between p-3 cursor-pointer transition-colors ${selectedMembers.includes(m.id) ? 'bg-primary/5' : 'hover:bg-muted/20'}`} onClick={() => toggleMember(m.id)}>
                                <div className="flex items-center gap-2">
                                  <Checkbox checked={selectedMembers.includes(m.id)} onClick={e => e.stopPropagation()} onCheckedChange={() => toggleMember(m.id)} />
                                  <span className="text-sm font-medium">{isRTL ? m.name_ar : m.name}</span>
                                </div>
                                <span className="text-xs text-muted-foreground" dir="ltr">{m.phone}</span>
                              </div>
                            ))}</div>}
                          </div>
                        );
                      }) : filteredMembers.map(m => (
                        <div key={m.id} className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer ${selectedMembers.includes(m.id) ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`} onClick={() => toggleMember(m.id)}>
                          <div className="flex items-center gap-2">
                            <Checkbox checked={selectedMembers.includes(m.id)} onClick={e => e.stopPropagation()} onCheckedChange={() => toggleMember(m.id)} />
                            <span className="text-sm font-medium">{isRTL ? m.name_ar : m.name}</span>
                          </div>
                          <span className="text-xs text-muted-foreground" dir="ltr">{m.phone}</span>
                        </div>
                      ))}
                      {filteredMembers.length === 0 && <div className="text-center py-8 text-muted-foreground text-sm">{t('لا يوجد أعضاء', 'No members')}</div>}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Compose */}
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><MessageSquare className="w-5 h-5 text-primary" />{t('نص الرسالة', 'Message')}</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <label className="text-sm font-medium mb-1 block">{t('نوع الرسالة', 'Message Type')}</label>
                    <Select value={messageType} onValueChange={handleMessageTypeChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="custom">{t('مخصص', 'Custom')}</SelectItem>
                        <SelectItem value="payment_reminder">{t('تذكير دفع', 'Payment Reminder')}</SelectItem>
                        <SelectItem value="expiry_alert">{t('تنبيه انتهاء', 'Expiry Alert')}</SelectItem>
                        <SelectItem value="promotion">{t('عرض خاص', 'Promotion')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Textarea value={waMessage} onChange={e => setWaMessage(e.target.value)} placeholder={t('أدخل نص الرسالة...', 'Enter message...')} rows={7} dir="auto" />
                    <p className="text-xs text-muted-foreground mt-1">{waMessage.length} {t('حرف', 'chars')}</p>
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="manual-whatsapp-image" className="text-sm font-medium block">{t('صورة مع الرسالة (اختياري)', 'Image with message (optional)')}</label>
                    <Input id="manual-whatsapp-image" type="file" accept="image/jpeg,image/png" onChange={e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
                        toast.error(t('اختر صورة JPG أو PNG بحجم لا يزيد عن 5 ميجابايت', 'Choose a JPG or PNG image up to 5 MB'));
                        e.target.value = '';
                        return;
                      }
                      if (waImagePreview) URL.revokeObjectURL(waImagePreview);
                      setWaImage(file); setWaImagePreview(URL.createObjectURL(file));
                    }} />
                    {waImage && <div className="flex items-center gap-3 rounded-lg border p-2">
                      <img src={waImagePreview} alt={t('معاينة الصورة المرفقة', 'Attachment preview')} className="h-16 w-16 object-cover rounded" />
                      <span className="text-xs break-all flex-1">{waImage.name}</span>
                      <Button type="button" variant="outline" size="sm" onClick={() => { URL.revokeObjectURL(waImagePreview); setWaImage(null); setWaImagePreview(''); document.getElementById('manual-whatsapp-image').value = ''; }}>{t('إزالة', 'Remove')}</Button>
                    </div>}
                    {waImage && <p className="text-xs text-muted-foreground">{t('الصورة تُرفق بالإرسال التلقائي. الإرسال اليدوي يتطلب إرفاقها داخل واتساب.', 'The image is included in automatic sending. Manual WhatsApp requires attaching it in the chat.')}</p>}
                  </div>
                  {waMessage && (
                    <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm whitespace-pre-wrap" dir="auto">
                      <p className="text-xs font-medium text-green-700 mb-1">{t('معاينة:', 'Preview:')}</p>
                      {waMessage}
                    </div>
                  )}
                  {isAdmin && <Button className="w-full gap-2" onClick={() => setAutomaticSend({ recipients: members.filter(m => selectedMembers.includes(m.id)), message: waMessage, image: waImage })} disabled={!selectedMembers.length || !waMessage.trim() || waMessage.trim().length > (waImage ? 1024 : 4096)}>
                    <Send className="w-4 h-4" />
                    {t('معاينة الإرسال التلقائي', 'Preview automatic sending')} ({selectedMembers.length})
                  </Button>}
                  {!isAdmin && <p className="text-sm text-muted-foreground">{t('الإرسال التلقائي يحتاج اعتماد المدير من شاشة واتساب جماعي.', 'Automatic sending requires manager approval through Bulk WhatsApp.')}</p>}
                  <Button variant="outline" className="w-full gap-2" onClick={handleSendWaMessage} disabled={!selectedMembers.length || !waMessage.trim()}>
                    <Send className="w-4 h-4" />
                    {t('فتح واتساب يدويًا', 'Open WhatsApp manually')} ({selectedMembers.length})
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════
            TAB: ACTIVITY / LEVEL NOTIFICATION
        ══════════════════════════════════════════ */}
        {activeTab === 'activity_notif' && (
          <div className="max-w-xl space-y-6">
            <div className="rounded-2xl border p-6 bg-card space-y-5">
              <div className="flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-bold">{t('إشعار جماعي لأعضاء نشاط / مستوى', 'Bulk Notification for Activity / Level')}</h2>
              </div>

              {/* Branch selector — admin only */}
              {isAdmin && branches.length > 0 && (
                <div>
                  <label className="block text-sm font-medium mb-1">🏢 {t('الفرع', 'Branch')}</label>
                  <select
                    value={actNotifBranch}
                    onChange={e => setActNotifBranch(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary bg-background"
                  >
                    <option value="">{t('جميع الفروع', 'All Branches')}</option>
                    {branches.filter(b => b.id).map(b => (
                      <option key={b.id} value={b.id}>{b.name_ar || b.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Activity selector — same optgroup structure as SchedulePage */}
              <div>
                <label className="block text-sm font-medium mb-1">🏃 {t('النشاط', 'Activity')}</label>
                <select value={actNotifActivity} onChange={e => setActNotifActivity(e.target.value)}
                  disabled={actNotifLoadingActivities}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary bg-background disabled:opacity-60">
                  <option value="">{actNotifLoadingActivities ? t('جاري التحميل...', 'Loading...') : t('— اختر النشاط —', '— Select Activity —')}</option>

                  {/* Swimming group */}
                  {actNotifAllActivities.some(a => (a.name||'').includes('سباح') || (a.name||'').toLowerCase().includes('swim')) && (
                    <optgroup label={t('🏊 السباحة', '🏊 Swimming')}>
                      <option value="سباح">{t('🏊 كل السباحة', '🏊 All Swimming')}</option>
                      {actNotifAllActivities
                        .filter(a => (a.name||'').includes('سباح') || (a.name||'').toLowerCase().includes('swim'))
                        .map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                    </optgroup>
                  )}

                  {/* Football group */}
                  {actNotifAllActivities.some(a => (a.name||'').includes('قدم') || (a.name||'').toLowerCase().includes('football')) && (
                    <optgroup label={t('⚽ كرة القدم', '⚽ Football')}>
                      <option value="قدم">{t('⚽ كل كرة القدم', '⚽ All Football')}</option>
                      {actNotifAllActivities
                        .filter(a => (a.name||'').includes('قدم') || (a.name||'').toLowerCase().includes('football'))
                        .map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                    </optgroup>
                  )}

                  {/* Karate group */}
                  {actNotifAllActivities.some(a => (a.name||'').includes('كارات') || (a.name||'').toLowerCase().includes('karate')) && (
                    <optgroup label={t('🥋 الكاراتيه', '🥋 Karate')}>
                      <option value="كارات">{t('🥋 كل الكاراتيه', '🥋 All Karate')}</option>
                      {actNotifAllActivities
                        .filter(a => (a.name||'').includes('كارات') || (a.name||'').toLowerCase().includes('karate'))
                        .map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                    </optgroup>
                  )}

                  {/* Other activities */}
                  {actNotifAllActivities.filter(a => {
                    const n = (a.name||'').toLowerCase();
                    return !n.includes('سباح') && !n.includes('swim') &&
                           !n.includes('قدم') && !n.includes('football') &&
                           !n.includes('كارات') && !n.includes('karate');
                  }).length > 0 && (
                    <optgroup label={t('📋 أنشطة أخرى', '📋 Other')}>
                      {actNotifAllActivities
                        .filter(a => {
                          const n = (a.name||'').toLowerCase();
                          return !n.includes('سباح') && !n.includes('swim') &&
                                 !n.includes('قدم') && !n.includes('football') &&
                                 !n.includes('كارات') && !n.includes('karate');
                        })
                        .map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* Level selector */}
              {actNotifActivity && (
                <div>
                  <label className="block text-sm font-medium mb-1">{t('المستوى', 'Level')}</label>
                  <select value={actNotifLevel} onChange={e => setActNotifLevel(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary bg-background">
                    <option value="all">{t('جميع المستويات', 'All Levels')}</option>
                    {actNotifLevels.map(l => {
                      // Extract time slot from compound activity_name e.g. "السباحة - 8:00-9:00"
                      const parts = (l.activity_name || '').split(' - ');
                      const timeSlot = parts.length > 1 ? parts.slice(1).join(' - ') : '';
                      const label = [
                        timeSlot || l.activity_name,
                        l.custom_name ? `(${l.custom_name})` : `${t('مستوى', 'Level')} ${l.level_number}`,
                        `— ${(l.members || []).length} ${t('عضو', 'members')}`,
                      ].filter(Boolean).join(' ');
                      return (
                        <option key={l.id} value={l.id}>{label}</option>
                      );
                    })}
                  </select>
                </div>
              )}

              {/* Member count + active filter + list */}
              {actNotifActivity && (
                <div className="space-y-2">
                  {/* Active-only toggle + count */}
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <label className="flex items-center gap-2 cursor-pointer select-none text-sm">
                      <input
                        type="checkbox"
                        checked={actNotifActiveOnly}
                        onChange={e => setActNotifActiveOnly(e.target.checked)}
                        className="accent-primary w-4 h-4"
                      />
                      {t('نشطين فقط (اشتراك سارٍ)', 'Active subscribers only')}
                    </label>
                    {actNotifAudienceLoading
                      ? <span className="text-xs text-muted-foreground">{t('جاري التحقق...', 'Checking...')}</span>
                      : actNotifSelectedMembers.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {actNotifActiveOnly
                            ? t(`${actNotifFilteredMembers.length} نشط من ${actNotifSelectedMembers.length}`, `${actNotifFilteredMembers.length} active of ${actNotifSelectedMembers.length}`)
                            : t(`${actNotifSelectedMembers.length} عضو`, `${actNotifSelectedMembers.length} members`)}
                        </span>
                      )}
                  </div>

                  {/* Count badge */}
                  {!actNotifAudienceLoading && (
                    <div
                      className={`flex items-center justify-between gap-2 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer ${actNotifFilteredMembers.length > 0 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-gray-50 text-gray-500 border'}`}
                      onClick={() => setActNotifShowList(v => !v)}
                    >
                      <div className="flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        {t(`عدد الأعضاء المستهدفين: ${actNotifFilteredMembers.length}`, `Target members: ${actNotifFilteredMembers.length}`)}
                      </div>
                      <span className="text-xs opacity-60">{actNotifShowList ? '▲' : '▼'} {t('عرض', 'Show')}</span>
                    </div>
                  )}

                  {/* Member list */}
                  {actNotifShowList && actNotifFilteredMembers.length > 0 && (
                    <div className="border rounded-xl overflow-hidden">
                      <div className="max-h-48 overflow-y-auto divide-y text-sm">
                        {actNotifFilteredMembers.map((m, i) => (
                          <div key={m.member_id} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40">
                            <span className="text-xs text-muted-foreground w-6 text-center">{i + 1}</span>
                            <div className="flex-1">
                              <p className="font-medium leading-none">{m.name || m.member_id}</p>
                              {m.phone && <p className="text-xs text-muted-foreground mt-0.5">{m.phone}</p>}
                            </div>
                            <span className={`text-xs px-1.5 py-0.5 rounded-full ${m.is_active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                              {m.is_active ? t('نشط', 'Active') : t('منتهي', 'Expired')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Channel toggle */}
              <div>
                <label className="block text-sm font-medium mb-2">{t('قناة الإرسال', 'Channel')}</label>
                <div className="flex gap-2 flex-wrap">
                  <button onClick={() => setActNotifChannel('push')}
                    className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${actNotifChannel === 'push' ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'}`}>
                    <Megaphone className="w-4 h-4 inline me-1" />
                    {t('Push (جوال/متصفح)', 'Push')}
                  </button>
                  <button onClick={() => setActNotifChannel('portal')}
                    className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${actNotifChannel === 'portal' ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'}`}>
                    <Bell className="w-4 h-4 inline me-1" />
                    {t('بوابة العضو', 'Portal')}
                  </button>
                  <button onClick={() => setActNotifChannel('whatsapp')}
                    className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${actNotifChannel === 'whatsapp' ? 'bg-green-600 text-white border-green-600' : 'bg-background hover:bg-muted'}`}>
                    <span className="inline me-1">📱</span>
                    {t('واتساب', 'WhatsApp')}
                  </button>
                </div>
              </div>

              {/* WhatsApp progress */}
              {actNotifChannel === 'whatsapp' && actNotifWaProgress.total > 0 && (
                <div className="space-y-1">
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div className="bg-green-500 h-2 rounded-full transition-all" style={{ width: `${(actNotifWaProgress.done / actNotifWaProgress.total) * 100}%` }} />
                  </div>
                  <p className="text-xs text-center text-muted-foreground">
                    {t(`جاري الإرسال... ${actNotifWaProgress.done} / ${actNotifWaProgress.total}`, `Sending... ${actNotifWaProgress.done} / ${actNotifWaProgress.total}`)}
                  </p>
                </div>
              )}

              {/* Priority (portal only) */}
              {actNotifChannel === 'portal' && (
                <div>
                  <label className="block text-sm font-medium mb-1">{t('الأولوية', 'Priority')}</label>
                  <select value={actNotifPriority} onChange={e => setActNotifPriority(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary bg-background">
                    <option value="info">{t('عادي', 'Info')}</option>
                    <option value="warning">{t('تحذير', 'Warning')}</option>
                    <option value="danger">{t('عاجل', 'Urgent')}</option>
                  </select>
                </div>
              )}

              {/* Title — hidden for WhatsApp */}
              {actNotifChannel !== 'whatsapp' && (
                <div>
                  <label className="block text-sm font-medium mb-1">{t('عنوان الإشعار', 'Notification Title')}</label>
                  <input type="text" value={actNotifTitle} onChange={e => setActNotifTitle(e.target.value)}
                    placeholder={t('مثال: موعد التدريب القادم', 'e.g. Upcoming training session')}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary" dir="auto" />
                </div>
              )}

              {/* Body */}
              <div>
                <label className="block text-sm font-medium mb-1">{t('نص الإشعار', 'Notification Body')}</label>
                <textarea value={actNotifBody} onChange={e => setActNotifBody(e.target.value)}
                  placeholder={t('اكتب نص الرسالة هنا...', 'Write message here...')}
                  rows={4} dir="auto"
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none" />
              </div>

              {/* Send button */}
              <Button onClick={handleSendActivityNotif}
                disabled={actNotifSending || actNotifAudienceLoading || !actNotifActivity || (actNotifChannel !== 'whatsapp' && !actNotifTitle.trim()) || !actNotifBody.trim() || actNotifMemberCount === 0}
                className={`w-full ${actNotifChannel === 'whatsapp' ? 'bg-green-600 hover:bg-green-700 text-white' : ''}`}>
                {actNotifSending ? <Loader2 className="w-4 h-4 animate-spin me-2" /> : <Send className="w-4 h-4 me-2" />}
                {actNotifMemberCount === 0
                  ? (actNotifLevel === 'all'
                    ? t('لا يوجد مشتركون مطابقون للنشاط والفرع', 'No subscribers match this activity and branch')
                    : t('لا يوجد أعضاء في هذا المستوى', 'No members in this level'))
                  : actNotifChannel === 'whatsapp'
                    ? t(`إرسال إلى ${actNotifMemberCount} رقم عبر واتساب`, `Send to ${actNotifMemberCount} numbers via WhatsApp`)
                    : t(`إرسال${actNotifMemberCount !== null ? ` لـ ${actNotifMemberCount} عضو` : ''}`, `Send${actNotifMemberCount !== null ? ` to ${actNotifMemberCount} members` : ''}`)}
              </Button>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════
            TAB 3: PORTAL NOTIFICATIONS
        ══════════════════════════════════════════ */}
        {activeTab === 'portal' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Megaphone className="w-5 h-5 text-primary" />{t('إرسال إشعار جديد', 'Send New Notification')}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium mb-1 block">{t('عنوان الإشعار', 'Title')}</label>
                  <Input value={notifTitle} onChange={e => setNotifTitle(e.target.value)} placeholder={t('مثال: عرض خاص!', 'e.g. Special Offer!')} />
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">{t('نص الإشعار', 'Message')}</label>
                  <Textarea value={notifMessage} onChange={e => setNotifMessage(e.target.value)} placeholder={t('اكتب رسالة الإشعار هنا...', 'Write message...')} rows={4} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium mb-1 block">{t('نوع الإشعار', 'Type')}</label>
                    <Select value={notifType} onValueChange={setNotifType}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="announcement"><span className="flex items-center gap-2"><Megaphone className="w-4 h-4" />{t('إعلان', 'Announcement')}</span></SelectItem>
                        <SelectItem value="offer"><span className="flex items-center gap-2"><Gift className="w-4 h-4" />{t('عرض', 'Offer')}</span></SelectItem>
                        <SelectItem value="reminder"><span className="flex items-center gap-2"><Clock className="w-4 h-4" />{t('تذكير', 'Reminder')}</span></SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-sm font-medium mb-1 block">{t('الأهمية', 'Priority')}</label>
                    <Select value={notifPriority} onValueChange={setNotifPriority}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="info"><span className="flex items-center gap-2"><Info className="w-4 h-4 text-blue-500" />{t('عادي', 'Normal')}</span></SelectItem>
                        <SelectItem value="warning"><span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-orange-500" />{t('مهم', 'Important')}</span></SelectItem>
                        <SelectItem value="danger"><span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500" />{t('عاجل', 'Urgent')}</span></SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">{t('المستلم', 'Target')}</label>
                  <Select value={notifTarget} onValueChange={setNotifTarget}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all_members"><span className="flex items-center gap-2"><Users className="w-4 h-4" />{t('جميع الأعضاء', 'All Members')}</span></SelectItem>
                      <SelectItem value="specific_member"><span className="flex items-center gap-2"><User className="w-4 h-4" />{t('عضو محدد', 'Specific Member')}</span></SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {notifTarget === 'specific_member' && (
                  <div>
                    <label className="text-sm font-medium mb-1 block">{t('اختر العضو', 'Select Member')}</label>
                    <Select value={notifTargetMemberId} onValueChange={setNotifTargetMemberId}>
                      <SelectTrigger><SelectValue placeholder={t('اختر عضو...', 'Select member...')} /></SelectTrigger>
                      <SelectContent>{members.filter(m => m.id).map(m => <SelectItem key={m.id} value={m.id}>{m.name_ar || m.name} - #{m.member_code}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                )}
                <Button onClick={handleSendPortalNotification} className="w-full gap-2" disabled={sendingNotif}>
                  <Send className="w-4 h-4" />
                  {sendingNotif ? t('جاري الإرسال...', 'Sending...') : t('إرسال الإشعار', 'Send Notification')}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Bell className="w-5 h-5 text-primary" />
                  {t('الإشعارات المرسلة', 'Sent Notifications')}
                  <Badge variant="outline">{portalNotifications.length}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 max-h-[500px] overflow-y-auto">
                  {portalNotifications.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground"><Bell className="w-12 h-12 mx-auto mb-2 opacity-30" /><p className="text-sm">{t('لا توجد إشعارات', 'No notifications')}</p></div>
                  ) : portalNotifications.map(n => (
                    <div key={n.id} className={`p-3 rounded-lg border ${n.priority === 'danger' ? 'bg-red-50 border-red-200' : n.priority === 'warning' ? 'bg-orange-50 border-orange-200' : 'bg-blue-50 border-blue-200'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm">{n.title}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.message}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge variant="secondary" className="text-xs">{n.notification_type}</Badge>
                            <span className="text-xs text-muted-foreground">{new Date(n.created_at).toLocaleDateString(isRTL ? 'ar-SA' : 'en-US')}</span>
                          </div>
                        </div>
                        <Button variant="ghost" size="sm" className="text-red-500 hover:text-red-700 shrink-0" onClick={() => handleDeletePortalNotification(n.id)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ══════════════════════════════════════════
            WHATSAPP INBOX
        ══════════════════════════════════════════ */}
        {activeTab === 'cloud_inbox' && (
          <div className="space-y-4 max-w-5xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {selectedCloudThread && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                       clearCloudImage();
                       setCloudImageCaption('');
                       phoneLookupRequestRef.current += 1;
                       setPhoneLookup({ open: false, phone: '', members: [] });
                       selectedCloudThreadRef.current = null;
                       cloudThreadRequestRef.current += 1;
                        clearCloudMedia();
                      setSelectedCloudThread(null);
                      setCloudThread(null);
                      setCloudMessages([]);
                       loadCloudConversations();
                    }}
                  >
                    {isRTL ? <ArrowRight className="w-4 h-4 me-1" /> : <ArrowLeft className="w-4 h-4 me-1" />}
                    {t('رجوع', 'Back')}
                  </Button>
                )}
                {!selectedCloudThread && (
                  <>
                    <div className="relative w-full sm:w-80">
                      {loadingCloudInbox
                        ? <Loader2 className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                        : <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
                      <Input
                        value={cloudSearchInput}
                        onChange={event => setCloudSearchInput(event.target.value.slice(0, 100))}
                        placeholder={t('ابحث بالاسم أو الرقم أو نص الرسالة', 'Search name, phone, or message')}
                        aria-label={t('البحث في محادثات واتساب', 'Search WhatsApp conversations')}
                        className="ps-9 pe-9 text-base md:text-base"
                      />
                      {cloudSearchInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setCloudSearchInput('');
                            setCloudSearch('');
                          }}
                          aria-label={t('مسح البحث', 'Clear search')}
                          className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div role="tablist" className="flex flex-wrap items-center gap-1 rounded-lg border p-1 [&>button]:text-base">
                      <Button
                        type="button"
                        aria-label={t('الكل — الفرع الحالي', 'All — current branch')}
                        aria-pressed={cloudInboxView === 'all'}
                        variant={cloudInboxView === 'all' ? 'default' : 'ghost'}
                        size="sm"
                        onClick={() => setCloudInboxView('all')}
                      >
                        {t('الكل', 'All')}
                      </Button>
                      <Button
                        type="button"
                        aria-pressed={cloudInboxView === 'unread'}
                        variant={cloudInboxView === 'unread' ? 'default' : 'ghost'}
                        size="sm"
                        onClick={() => setCloudInboxView('unread')}
                      >
                        {phoneSync?.provider === 'waha' ? t('لم تُفتح هنا', 'Not opened here') : t('غير مقروءة', 'Unread')}
                        {cloudUnreadCount > 0 && (
                          <Badge variant="destructive" className="text-xs px-1.5 py-0.5 ms-1">
                            {cloudUnreadCount}
                          </Badge>
                        )}
                      </Button>
                      <Button
                        type="button"
                        aria-pressed={cloudInboxView === 'needs_reply'}
                        variant={cloudInboxView === 'needs_reply' ? 'default' : 'ghost'}
                        size="sm"
                        onClick={() => setCloudInboxView('needs_reply')}
                      >
                        {t('تحتاج ردًا', 'Needs reply')}
                        {cloudNeedsReplyCount > 0 && (
                          <Badge variant="secondary" className="text-xs px-1.5 py-0.5 ms-1">
                            {cloudNeedsReplyCount}
                          </Badge>
                        )}
                      </Button>
                    </div>
                    <Select value={cloudBranchFilter} onValueChange={setCloudBranchFilter}>
                      <SelectTrigger className="w-full sm:w-64 text-base">
                        <SelectValue placeholder={t('كل الفروع', 'All branches')} />
                      </SelectTrigger>
                      <SelectContent>
                        {isAdmin && <SelectItem value="all">{t('كل الفروع', 'All branches')}</SelectItem>}
                        {branches.map(branch => (
                          <SelectItem key={branch.id} value={branch.id}>{branch.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => selectedCloudThread ? openCloudThread(selectedCloudThread) : loadCloudConversations()}
                disabled={loadingCloudInbox}
                aria-label={t('تحديث المحادثات', 'Refresh conversations')}
              >
                <RefreshCcw className={`w-4 h-4 ${loadingCloudInbox ? 'animate-spin' : ''}`} />
              </Button>
            </div>

            {!selectedCloudThread ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MessageCircle className="w-5 h-5 text-green-600" />
                      {cloudInboxView === 'unread'
                        ? phoneSync?.provider === 'waha'
                          ? t('رسائل لم تُفتح في النظام', 'Messages not opened in the system')
                          : t('المحادثات غير المقروءة', 'Unread conversations')
                        : cloudInboxView === 'needs_reply'
                          ? t('محادثات تحتاج ردًا', 'Conversations needing a reply')
                          : t('محادثات واتساب الفروع', 'Branch WhatsApp conversations')}
                      {(cloudInboxView === 'unread'
                        ? cloudUnreadCount
                        : cloudInboxView === 'needs_reply'
                          ? cloudNeedsReplyCount
                          : cloudCurrentUnreadCount) > 0 && (
                        <Badge variant={cloudInboxView === 'needs_reply' ? 'secondary' : 'destructive'}>
                          {cloudInboxView === 'unread'
                            ? cloudUnreadCount
                            : cloudInboxView === 'needs_reply'
                              ? cloudNeedsReplyCount
                              : cloudCurrentUnreadCount}
                        </Badge>
                      )}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    {phoneSyncSupported ? (
                      <Button variant="outline" onClick={handleSyncPhoneBranch}
                        disabled={syncingPhoneBranch || cloudBranchFilter === 'all'}>
                        <RefreshCcw className={`w-4 h-4 me-2 ${syncingPhoneBranch ? 'animate-spin' : ''}`} />
                        {phoneSync?.provider === 'waha'
                          ? t('مزامنة المحادثات وحالة القراءة', 'Sync chats and unread state')
                          : t('مزامنة الرسائل والقراءة مع الجوال', 'Sync phone messages and unread state')}
                      </Button>
                    ) : (
                      <Button variant="outline" onClick={() => loadCloudConversations()}>
                        <RefreshCcw className="w-4 h-4 me-2" />
                        {t('تحديث المحادثات', 'Refresh conversations')}
                      </Button>
                    )}
                    {phoneSync && <span className="text-xs text-muted-foreground">
                      {phoneSync.provider === 'waha'
                        ? t(`${phoneSync.partial ? 'أحدث المحادثات' : 'المحادثات'} · ${phoneSync.chats} محادثة · ${phoneSync.visible_unread_chats ?? 0} رسالة لم تُفتح في النظام (ليست عداد الجوال)`, `${phoneSync.partial ? 'Recent chats' : 'Chats'} · ${phoneSync.chats} chats · ${phoneSync.visible_unread_chats ?? 0} messages not opened in the system (not the phone count)`)
                        : t(`${phoneSync.partial ? 'أحدث محادثات الجوال' : 'محادثات الجوال'} · ${phoneSync.chats} محادثة · ${phoneSync.visible_unread_chats ?? phoneSync.unread_chats} ظاهرة غير مقروءة`, `${phoneSync.partial ? 'Recent phone chats' : 'Phone chats'} · ${phoneSync.chats} chats · ${phoneSync.visible_unread_chats ?? phoneSync.unread_chats} shown unread`)}
                      <span className="block font-medium" title={phoneSync.synced_at || ''}>
                        {phoneSync.synced_at
                          ? t(`آخر مزامنة للجوال: ${new Date(phoneSync.synced_at).toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' })}`, `Last phone sync: ${new Date(phoneSync.synced_at).toLocaleString('en-US', { timeZone: 'Asia/Riyadh' })}`)
                          : t('وقت آخر مزامنة للجوال غير متاح', 'Last phone sync time unavailable')}
                      </span>
                      {phoneSync.stale && <span className="block text-amber-700">{t('تعذر تحديث بيانات الجوال. المعروض آخر نسخة محفوظة، وقد تتغير حالة القراءة على الجوال.', 'Phone refresh unavailable. Showing the last saved snapshot; read state may have changed on the phone.')}</span>}
                      {phoneSync.unknown_read_chats > 0 && <span className="block text-amber-700">{t(`حالة الجوال غير مؤكدة لـ ${phoneSync.unknown_read_chats} محادثة؛ قد تظهر رسائل غير مقروءة وصلت للنظام، ولا تعني تأكيدًا من الجوال.`, `Phone read state is unavailable for ${phoneSync.unknown_read_chats} chats; locally received unread messages may still appear without phone confirmation.`)}</span>}
                      {phoneSync.excluded > 0 && <span className="block text-amber-700">{t(`لم يعرض المزود بيانات مكتملة لـ ${phoneSync.excluded} سجلًا؛ المطابقة تشمل المحادثات المتاحة فقط.`, `${phoneSync.excluded} provider records are incomplete; synchronization covers available chats only.`)}</span>}
                    </span>}
                  </div>
                  {phoneSyncSupported ? <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
                    {phoneSync?.provider === 'waha'
                      ? t('WAHA لا يرسل حالة قراءة الجوال لمعظم المحادثات. «لم تُفتح هنا» عداد محلي للرسائل الواردة، وقد تكون قُرئت على الجوال. افتح المحادثة هنا لمسح العداد المحلي. «تحتاج ردًا» حالة متابعة منفصلة.', 'WAHA does not provide phone read status for most chats. “Not opened here” is a local incoming-message count; these messages may already be read on the phone. Open a chat here to clear its local count. “Needs reply” is a separate follow-up status.')
                      : t(
                        'فتح المحادثة هنا يعلّمها كمقروءة على الجوال عند تأكيد المزود، ويمكنك إعادتها كغير مقروءة من داخلها. زر المزامنة يحدّث المحادثات وحالة قراءتها من الجوال. «تحتاج ردًا» تتبع الرسائل الواردة التي لم يُرسل لها رد.',
                        'Opening a chat here marks it read on the phone once confirmed by the provider. You can mark it unread again inside the chat. Sync updates phone chats and their unread state. “Needs reply” tracks inbound messages without a reply.'
                      )}
                  </p> : <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
                    {t('يعرض WAHA الرسائل التي وصلت للنظام عبر الاتصال المباشر. مزامنة سجل الجوال وحالة قراءته غير متاحة لهذا المزود.', 'WAHA shows messages received by the system connection. Full phone history and phone read-state synchronization are unavailable for this provider.')}
                  </p>}
                  {loadingCloudInbox && !cloudConversations.length ? (
                    <div className="py-12 text-center"><Loader2 className="w-7 h-7 animate-spin mx-auto" /></div>
                  ) : cloudConversations.length === 0 ? (
                    <div className="py-12 text-center text-muted-foreground">
                      <MessageCircle className="w-16 h-16 mx-auto mb-3 opacity-20" />
                      <p>{cloudSearch
                        ? t('لا توجد نتائج مطابقة للبحث', 'No conversations match your search')
                        : t('لا توجد محادثات واتساب واردة بعد', 'No inbound WhatsApp conversations yet')}</p>
                      {!cloudSearch && (
                        <p className="text-xs mt-2">
                          {t('تأكد من اتصال مزود واتساب وإعداد استقبال الرسائل لهذا الفرع.', 'Check the branch WhatsApp provider connection and inbound message setup.')}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {cloudConversations.slice(0, visibleCloudChats).map(conversation => {
                        const campaignConversation = isCampaignConversation(conversation);
                        const campaignStatus = campaignStatusKey(conversation.last_status);
                        const campaignTime = campaignConversation
                          ? campaignConversationTimestamp(conversation)
                          : null;
                        return (
                          <button
                          type="button"
                          key={conversation.id}
                          onClick={() => openCloudThread(conversation.id)}
                          className={`w-full p-4 rounded-lg border text-start transition-colors hover:bg-accent/50 ${
                            conversation.unread_count > 0
                              ? conversation.provider === 'waha' && !conversation.phone_unread_known && !Number.isInteger(conversation.recent_unread_count)
                                ? 'border-amber-300 bg-amber-50/50'
                                : 'border-green-400 bg-green-50/60'
                              : 'border-border'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0 w-full sm:flex-1">
                              <div className="w-11 h-11 rounded-full bg-green-100 flex items-center justify-center shrink-0">
                                <Phone className="w-5 h-5 text-green-700" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-xl leading-7 font-semibold break-words min-w-0">{cloudChatDisplayName(conversation, t)}</p>
                                  <Badge variant="secondary" className="text-sm gap-1">
                                    <Building2 className="w-3 h-3" />{conversation.branch_name}
                                  </Badge>
                                  <Badge variant="outline" className="text-xs">{conversation.provider === 'waha' ? 'WAHA' : conversation.provider === 'whatsflow' ? 'Whatsflow' : 'Meta Cloud'}</Badge>
                                   {conversation.needs_reply && (
                                     <Badge variant="secondary" className="text-sm" title={t('هذه حالة المتابعة ولا تحدد إن كانت الرسالة مقروءة على الجوال', 'This is a follow-up status, not the phone read state')}>
                                       {t('تحتاج ردًا', 'Needs reply')}
                                     </Badge>
                                   )}
                                  {conversation.phone_mirrored && (
                                    <Badge
                                      variant={conversation.phone_unread_known ? 'outline' : 'secondary'}
                                      className="text-xs"
                                      title={conversation.phone_synced_at || ''}
                                    >
                                      {conversation.phone_unread_known
                                        ? Number(conversation.phone_unread_count || 0) > 0
                                          ? t('غير مقروءة على الجوال', 'Unread on phone')
                                          : t('مقروءة على الجوال', 'Read on phone')
                                        : Number.isInteger(conversation.recent_unread_count)
                                          ? t(`${conversation.recent_unread_count} غير مقروءة في آخر 30 رسالة (تقدير)`, `${conversation.recent_unread_count} unread in the last 30 messages (estimate)`)
                                          : t('قراءة الجوال غير مؤكدة', 'Phone read state unknown')}
                                    </Badge>
                                  )}
                                </div>
                                 <span
                                   dir="ltr"
                                   className={`inline-block text-base ${cloudPhoneClassName(conversation.member_link || conversation.member_phone_match)}`}
                                   data-testid="cloud-conversation-phone"
                                 >
                                  {conversation.phone}
                                </span>
                                 <CloudMemberAssociation
                                   memberLink={conversation.member_link}
                                   isRTL={isRTL}
                                   t={t}
                                   compact
                                 />
                                  <div
                                   className="text-2xl leading-9 text-foreground break-words line-clamp-2 mt-1"
                                   data-testid={campaignConversation ? `campaign-conversation-preview-${conversation.id}` : undefined}
                                 >
                                   {campaignConversation ? (
                                     <>
                                        <span>{t('حملة', 'Campaign')} · </span>
                                        <Badge
                                          variant="outline"
                                          className={`text-[10px] ${campaignStatus === 'failed' ? 'border-red-300 bg-red-50 text-red-700' : ''}`}
                                        >
                                          {campaignStatusLabel(campaignStatus, t)}
                                        </Badge>
                                       {conversation.last_message && <span> · {conversation.last_message}</span>}
                                     </>
                                   ) : (
                                     <>
                                       {conversation.last_direction === 'outbound' ? t('أنت: ', 'You: ') : ''}
                                       {conversation.last_message}
                                     </>
                                   )}
                                  </div>
                              </div>
                            </div>
                            <div className="flex sm:flex-col items-end gap-2 shrink-0 self-end sm:self-auto sm:max-w-40">
                               {campaignConversation ? (
                                 campaignTime && (
                                   <span
                                     className="text-sm text-muted-foreground text-end"
                                     data-testid={`campaign-conversation-time-${conversation.id}`}
                                   >
                                     {campaignTimestampLabel(campaignTime.kind, t)}: {formatCloudTimestamp(campaignTime.value, isRTL)}
                                   </span>
                                 )
                               ) : (
                                 <span className="text-sm text-muted-foreground">
                                   {formatCloudTimestamp(conversation.last_message_at, isRTL)}
                                 </span>
                               )}
                              {conversation.unread_count > 0 && <Badge className={`${conversation.provider === 'waha' && !conversation.phone_unread_known ? 'bg-amber-600' : 'bg-green-600'} text-sm`} title={conversation.phone_mirrored && !conversation.phone_unread_known ? (Number.isInteger(conversation.recent_unread_count) ? t('تقدير من آخر 30 رسالة؛ العدد الكامل على الجوال غير مؤكد', 'Estimate from the last 30 messages; full phone count is unconfirmed') : t('رسائل وصلت للنظام ولم تُفتح هنا؛ حالة قراءتها على الجوال غير مؤكدة', 'Messages received by the system and not opened here; phone read state unknown')) : undefined}>{conversation.unread_count}</Badge>}
                            </div>
                          </div>
                          </button>
                        );
                      })}
                      {visibleCloudChats < cloudConversations.length && <Button variant="outline" className="w-full"
                        onClick={() => setVisibleCloudChats(value => value + 100)}>
                        {t(`عرض المزيد (${cloudConversations.length - visibleCloudChats})`, `Show more (${cloudConversations.length - visibleCloudChats})`)}
                      </Button>}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader className="border-b">
                   <CardTitle className="flex flex-wrap items-center gap-2">
                    <Phone className="w-5 h-5 text-green-600" />
                    <span>{cloudChatDisplayName(cloudThread, t)}</span>
                    {cloudThread?.phone && (
                      <span
                        dir="ltr"
                        className={`font-normal text-sm ${cloudPhoneClassName(cloudThread.member_link || cloudThread.member_phone_match)}`}
                        data-testid="cloud-thread-phone"
                      >
                        {cloudThread.phone}
                      </span>
                    )}
                    <Badge variant="secondary" className="gap-1">
                      <Building2 className="w-3 h-3" />{cloudThread?.branch_name}
                    </Badge>
                     <Badge variant="outline" className="text-[10px]">{cloudThread?.provider === 'waha' ? 'WAHA' : cloudThread?.provider === 'whatsflow' ? 'Whatsflow' : 'Meta Cloud'}</Badge>
                      {cloudThread?.phone_mirrored && (
                        <Badge variant={cloudThread.phone_unread_known && cloudThread.phone_unread_count > 0 ? 'destructive' : 'outline'} className="text-[10px]" title={cloudThread.phone_synced_at || ''}>
                          {cloudThread.phone_unread_known
                            ? cloudThread.phone_unread_count > 0
                              ? t(`${cloudThread.phone_unread_count} غير مقروءة حسب مزامنة الجوال`, `${cloudThread.phone_unread_count} unread in phone sync`)
                              : t('مقروءة حسب آخر مزامنة للجوال', 'Read in last phone sync')
                            : Number.isInteger(cloudThread.recent_unread_count)
                              ? t(`${cloudThread.recent_unread_count} غير مقروءة في آخر 30 رسالة (تقدير)`, `${cloudThread.recent_unread_count} unread in the last 30 messages (estimate)`)
                              : t('حالة القراءة على الجوال غير مؤكدة', 'Phone read state unknown')}
                        </Badge>
                      )}
                      {cloudThread?.phone_mirrored && ['whatsflow', 'waha'].includes(cloudThread.provider) && cloudThread.phone_unread_known
                        && Number(cloudThread.phone_unread_count || 0) === 0 && (
                        <Button type="button" variant="outline" size="sm"
                          onClick={handleMarkPhoneUnread} disabled={markingPhoneUnread}>
                          {t('تعليم كغير مقروءة على الجوال', 'Mark unread on phone')}
                        </Button>
                      )}
                      <CloudMemberAssociation
                        memberLink={cloudThread?.member_link}
                        isRTL={isRTL}
                        t={t}
                        onOpenMember={openMemberProfile}
                        onChooseMember={(event) => chooseCloudMember(
                          cloudThread?.member_link,
                          cloudThread?.phone,
                          event,
                        )}
                      />
                       {cloudThread?.provider === 'whatsflow' && !cloudThread?.phone_mirrored && (
                         <Button
                           type="button"
                           variant="outline"
                           size="sm"
                           onClick={handleSyncPhoneReplies}
                           disabled={syncingPhoneReplies}
                           className="gap-1"
                           data-testid="button-sync-phone-replies"
                         >
                           <RefreshCcw className={`w-3.5 h-3.5 ${syncingPhoneReplies ? 'animate-spin' : ''}`} />
                           {t('مزامنة ردود الجوال', 'Sync phone replies')}
                         </Button>
                       )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <p className="mb-3 text-xs text-muted-foreground" data-testid="cloud-attachment-archive-note">
                    {t(
                      'تُحفظ المرفقات الخاصة في النظام دون انتهاء تلقائي، بحد أقصى 20 ميجابايت لكل مرفق.',
                      'Attachments are stored privately without automatic expiry (up to 20 MB each).',
                    )}
                  </p>
                  <ChatMessageViewport key={selectedCloudThread} className="max-h-[520px] overflow-y-auto mb-4 p-2 bg-muted/20 rounded-lg">
                    {phoneHistory?.syncing && !cloudMessages.length && (
                      <p className="mb-3 text-center text-sm text-muted-foreground">
                        {t('جارٍ جلب رسائل الجوال، ستظهر هنا تلقائيًا.', 'Loading phone messages; they will appear here automatically.')}
                      </p>
                    )}
                    {phoneHistory?.has_more && <Button variant="outline" onClick={handleOlderPhoneMessages} disabled={loadingOlderPhone} className="mb-3 w-full">
                      {t('تحميل رسائل الجوال الأقدم', 'Load older phone messages')}
                    </Button>}
                    {cloudMessages.map(message => {
                      const outbound = message.direction === 'outbound';
                      const campaignMessage = isCampaignMessage(message);
                      const campaignStatus = campaignStatusKey(message.status);
                      const campaignTime = campaignMessage ? campaignMessageTimestamp(message) : null;
                      const statusText = (outbound && outboundEvidenceLabel(message, t)) || {
                        sent: t('أُرسلت', 'Sent'),
                        delivered: t('وصلت', 'Delivered'),
                        read: t('قُرئت', 'Read'),
                        failed: t('فشلت', 'Failed'),
                        received: t('واردة', 'Received')
                        ,pending: t('بانتظار الإرسال', 'Pending'),
                        claimed: t('بانتظار التنفيذ', 'Queued'),
                        quota_reserving: t('بانتظار التنفيذ', 'Queued'),
                        dispatching: t('جارٍ الإرسال', 'Sending'),
                        unknown: t('نتيجة الإرسال غير مؤكدة', 'Delivery outcome unknown'),
                        cancelled: t('ملغاة', 'Cancelled')
                      }[message.status] || message.status;
                      const archiveStatus = cloudDeletedMediaIdsRef.current.has(message.id)
                        ? 'deleted'
                        : cloudAttachmentArchiveStatus(message);
                      const archiveStatusText = {
                        archived: t('محفوظ بالنظام', 'Saved in the system'),
                        pending: t('جارٍ الحفظ', 'Saving'),
                        failed: t('تعذر الحفظ', 'Could not save'),
                        unavailable: t('لم يعد متاحًا لدى المزوّد', 'No longer available from provider'),
                        unsupported: t('غير مدعوم', 'Unsupported'),
                        deleted: t('حُذف المرفق', 'Attachment deleted'),
                      }[archiveStatus];
                      const archiveActionKey = `${cloudMediaScopeRef.current}:${message.id}`;
                      const archiveAction = cloudArchiveActions[archiveActionKey];
                      const archiveCanRetry = archiveStatus === 'failed' || archiveStatus === 'unavailable';
                      const tombstoned = archiveStatus === 'deleted';
                      return (
                        <div
                          key={message.id}
                          className={`p-3 rounded-xl max-w-[82%] ${
                            outbound
                              ? 'bg-green-100 border border-green-200 me-auto'
                              : 'bg-white border border-border ms-auto'
                          } ${campaignMessage ? 'ring-1 ring-amber-200' : ''}`}
                          data-testid={campaignMessage ? `campaign-message-${message.id}` : undefined}
                        >
                          {campaignMessage && (
                            <div className="flex flex-wrap items-center gap-1.5 mb-2">
                              <Badge
                                variant="outline"
                                className="border-amber-300 bg-amber-50 text-amber-900 text-[10px]"
                              >
                                {t('رسالة حملة', 'Campaign message')}
                              </Badge>
                              <Badge
                                variant="outline"
                                className={`text-[10px] ${campaignStatus === 'failed' ? 'border-red-300 bg-red-50 text-red-700' : ''}`}
                                title={campaignStatus === 'sent'
                                  ? t('قبل المزوّد الرسالة، لكن لا يوجد تأكيد وصول أو قراءة.', 'The provider accepted the message; delivery and read are not confirmed.')
                                  : undefined}
                                data-testid={`campaign-message-status-${message.id}`}
                              >
                                {campaignStatusLabel(campaignStatus, t)}
                              </Badge>
                            </div>
                          )}
                          {typeof message.body === 'string' && message.body ? (
                            <p className="text-2xl leading-9 whitespace-pre-wrap break-words">{message.body}</p>
                          ) : message.type === 'text' ? (
                            <div className="space-y-1">
                              <p className="text-sm text-muted-foreground">
                                {t('نص الرسالة غير متاح', 'Message text unavailable')}
                              </p>
                              {((message.provider === 'whatsflow' && message.provider_message_id) || (message.provider === 'waha' && message.waha_message_id)) && !message.view_once && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2"
                                  disabled={Boolean(cloudTextRecoveryActions[message.id])}
                                  onClick={() => recoverCloudMessageText(message)}
                                  data-testid={`recover-cloud-text-${message.id}`}
                                >
                                  {cloudTextRecoveryActions[message.id]
                                    ? t('جارٍ الاسترجاع...', 'Recovering...')
                                    : t('استرجاع النص', 'Recover text')}
                                </Button>
                              )}
                            </div>
                          ) : <p className="text-sm text-muted-foreground">[{message.type}]</p>}
                          {message.type !== 'text' && (message.media_id || message.media_storage_id) && (
                            <div className="mt-2">
                              {archiveStatusText && (
                                <div className="flex flex-wrap items-center gap-2 mb-1 text-xs">
                                  <span
                                    className={
                                      archiveStatus === 'archived'
                                        ? 'text-green-700'
                                        : archiveStatus === 'pending' || archiveStatus === 'deleted'
                                          ? 'text-muted-foreground'
                                          : 'text-amber-700'
                                    }
                                    data-testid={`cloud-archive-status-${message.id}`}
                                  >
                                    {archiveStatusText}
                                  </span>
                                  {archiveCanRetry && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 px-2"
                                      disabled={Boolean(archiveAction)}
                                      data-testid={`retry-cloud-archive-${message.id}`}
                                      onClick={() => handleCloudArchiveRetry(message)}
                                    >
                                      {archiveAction === 'retry'
                                        ? <Loader2 className="w-3 h-3 animate-spin me-1" />
                                        : <RefreshCcw className="w-3 h-3 me-1" />}
                                      {t('إعادة محاولة الحفظ', 'Retry saving')}
                                    </Button>
                                  )}
                                  {archiveStatus === 'archived' && isAdmin && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 px-2 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
                                      disabled={Boolean(archiveAction)}
                                      data-testid={`delete-cloud-archive-${message.id}`}
                                      onClick={() => handleCloudArchiveDelete(message)}
                                    >
                                      {archiveAction === 'delete'
                                        ? <Loader2 className="w-3 h-3 animate-spin me-1" />
                                        : <Trash2 className="w-3 h-3 me-1" />}
                                      {t('حذف النسخة المحفوظة', 'Delete saved copy')}
                                    </Button>
                                  )}
                                  {archiveStatus && !['archived', 'pending', 'deleted'].includes(archiveStatus)
                                    && message.archive_error && (
                                    <span className="text-muted-foreground break-words">{message.archive_error}</span>
                                  )}
                                </div>
                              )}
                              {tombstoned ? (
                                <div
                                  className="text-xs text-muted-foreground border border-dashed rounded-md px-2 py-1"
                                  data-testid={`cloud-archive-tombstone-${message.id}`}
                                >
                                  {t('حُذف المرفق من النظام مع بقاء الرسالة', 'Attachment deleted from the system; message retained')}
                                </div>
                              ) : !cloudMediaUrls[message.id] && cloudMediaErrors[message.id]?.kind === 'fetch' ? (
                                <div className="flex flex-wrap items-center gap-2 text-xs text-red-600">
                                  <span>{t('تعذر تحميل المرفق', 'Could not load attachment')}</span>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2"
                                    data-testid={`retry-cloud-media-${message.id}`}
                                    onClick={() => {
                                      clearCloudMediaFailure(message.id);
                                      const branchKey = cloudBranchFilterRef.current
                                        && cloudBranchFilterRef.current !== 'all'
                                        ? cloudBranchFilterRef.current
                                        : 'all';
                                      const viewKey = cloudInboxViewRef.current;
                                      loadCloudMedia(
                                        message,
                                        branchKey,
                                        cloudAuthScope,
                                        viewKey,
                                        selectedCloudThreadRef.current,
                                        true,
                                      );
                                    }}
                                  >
                                    <RefreshCcw className="w-3 h-3 me-1" />
                                    {t('إعادة المحاولة', 'Retry')}
                                  </Button>
                                </div>
                              ) : !cloudMediaUrls[message.id] ? (
                                <span className="text-xs text-muted-foreground flex items-center gap-1">
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  {t('جاري تحميل المرفق…', 'Loading attachment…')}
                                </span>
                              ) : message.type === 'image' ? (
                                <button
                                  type="button"
                                  className="block max-w-full"
                                  aria-label={t('فتح الصورة', 'Open image')}
                                  data-testid={`open-cloud-image-${message.id}`}
                                  onClick={() => setCloudExpandedImage({ messageId: message.id, url: cloudMediaUrls[message.id] })}
                                >
                                  <img
                                    src={cloudMediaUrls[message.id]}
                                    alt={t('صورة واردة', 'Inbound image')}
                                    className="max-w-full max-h-72 rounded-lg border object-contain"
                                  />
                                </button>
                              ) : message.type === 'audio' ? (
                                <div className="space-y-1">
                                  <audio
                                    src={cloudMediaUrls[message.id]}
                                    controls
                                    className="max-w-full"
                                    onError={() => {
                                      const errors = {
                                        ...cloudMediaErrorsRef.current,
                                        [message.id]: { kind: 'audio' },
                                      };
                                      cloudMediaErrorsRef.current = errors;
                                      setCloudMediaErrors(errors);
                                    }}
                                  />
                                  {cloudMediaErrors[message.id]?.kind === 'audio' && (
                                    <p className="text-xs text-red-600">
                                      {t('تعذر تشغيل المقطع الصوتي في المتصفح. نزّله للاستماع إليه.', 'This audio cannot be played in the browser. Download it to listen.')}
                                    </p>
                                  )}
                                  <a
                                    href={cloudMediaUrls[message.id]}
                                    download={cloudMediaFilenames[message.id] || cloudAttachmentFilename(message)}
                                    className="inline-flex items-center gap-2 text-xs text-primary underline"
                                  >
                                    <Paperclip className="w-3.5 h-3.5" />
                                    {t('تحميل المقطع الصوتي', 'Download audio')}
                                  </a>
                                </div>
                              ) : message.type === 'video' ? (
                                <video src={cloudMediaUrls[message.id]} controls className="max-w-full max-h-72 rounded-lg" />
                              ) : (
                                <a
                                  href={cloudMediaUrls[message.id]}
                                  download={cloudMediaFilenames[message.id] || cloudAttachmentFilename(message)}
                                  className="inline-flex items-center gap-2 text-sm text-primary underline"
                                >
                                  <Paperclip className="w-4 h-4" />
                                  {t('تحميل الملف', 'Download file')}
                                </a>
                              )}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                            {campaignMessage ? (
                              <>
                                {campaignTime && (
                                  <span data-testid={`campaign-message-time-${message.id}`}>
                                    {campaignTimestampLabel(campaignTime.kind, t)}: {formatCloudTimestamp(campaignTime.value, isRTL)}
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <span>{formatCloudTimestamp(message.created_at, isRTL)}</span>
                                <span>· {statusText}</span>
                              </>
                            )}
                            {message.type === 'template' && <span>· {t('قالب Meta', 'Meta template')}</span>}
                            {message.error && <span className="text-red-600">· {message.error}</span>}
                          </div>
                        </div>
                      );
                    })}
                  </ChatMessageViewport>
                  {cloudThread?.read_only_chat ? <p className="text-sm text-muted-foreground">
                    {t('هذه محادثة مجموعة أو معرف جوال خاص؛ الرد عليها من واتساب الجوال.', 'This is a group or device-identifier chat; reply from phone WhatsApp.')}
                  </p> : <>
                   {(cloudThread?.voice_supported !== false && cloudThread?.capabilities?.voice !== false) && (
                     <CloudVoiceComposer
                       conversationId={selectedCloudThread}
                       resourceScope={`${cloudAuthScope}:${cloudBranchFilter}`}
                       disabled={sendingCloudReply || sendingCloudImage}
                       onBusyChange={setCloudVoiceComposerBusy}
                       onSend={handleCloudVoiceSend}
                       t={t}
                     />
                   )}
                   {cloudImage && (
                     <div className="mb-3 rounded-lg border border-green-200 bg-green-50/60 p-3">
                       <div className="flex items-start gap-3">
                         {cloudImagePreviewUrl ? (
                           <img
                             src={cloudImagePreviewUrl}
                             alt={t('معاينة الصورة', 'Image preview')}
                             className="h-24 w-24 rounded-md border bg-white object-cover"
                           />
                         ) : (
                           <div className="h-24 w-24 rounded-md border bg-white flex items-center justify-center text-xs text-muted-foreground">
                             {cloudImage.name}
                           </div>
                         )}
                         <div className="min-w-0 flex-1">
                           <p className="truncate text-sm font-medium">{cloudImage.name}</p>
                           <p className="text-xs text-muted-foreground">
                             {(cloudImage.size / 1024 / 1024).toFixed(2)} MB
                           </p>
                           <Input
                             value={cloudImageCaption}
                             onChange={e => setCloudImageCaption(e.target.value)}
                             maxLength={4096}
                             placeholder={t('تعليق اختياري للصورة…', 'Optional image caption…')}
                             className="mt-2 bg-white"
                              disabled={sendingCloudImage || cloudVoiceComposerBusy}
                           />
                         </div>
                         <Button
                           type="button"
                           variant="ghost"
                           size="sm"
                           onClick={clearCloudImage}
                            disabled={sendingCloudImage || cloudVoiceComposerBusy}
                           aria-label={t('إزالة الصورة', 'Remove image')}
                           data-testid="button-remove-cloud-image"
                         >
                           <Trash2 className="w-4 h-4 text-red-600" />
                         </Button>
                       </div>
                     </div>
                   )}
                   <div className="flex flex-wrap items-end gap-2 mb-3 border-t pt-3">
                     <input
                       ref={cloudImageInputRef}
                       type="file"
                       accept="image/jpeg,image/png"
                       className="hidden"
                       onChange={handleCloudImageChange}
                       data-testid="input-cloud-image"
                     />
                     <Button
                       type="button"
                       variant="outline"
                       onClick={() => cloudImageInputRef.current?.click()}
                        disabled={sendingCloudImage || sendingCloudReply || cloudVoiceComposerBusy}
                       className="gap-1"
                       data-testid="button-attach-cloud-image"
                     >
                       <Paperclip className="w-4 h-4" />
                       {t('إرفاق صورة', 'Attach image')}
                     </Button>
                     {cloudImage && (
                       <Button
                         type="button"
                         onClick={handleCloudImageSend}
                          disabled={sendingCloudImage || sendingCloudReply || cloudVoiceComposerBusy || !cloudImage}
                         className="gap-1 bg-green-600 hover:bg-green-700"
                         data-testid="button-send-cloud-image"
                       >
                         {sendingCloudImage
                           ? <Loader2 className="w-4 h-4 animate-spin" />
                           : <Send className="w-4 h-4" />}
                         {sendingCloudImage
                           ? t('جاري إرسال الصورة…', 'Sending image…')
                           : t('إرسال الصورة', 'Send image')}
                       </Button>
                     )}
                   </div>
                  <div className="flex gap-2 border-t pt-3">
                    <Textarea
                      value={cloudReply}
                      disabled={sendingCloudReply || cloudVoiceComposerBusy}
                      onChange={e => setCloudReply(e.target.value)}
                      rows={2}
                      maxLength={4096}
                      placeholder={t('اكتب الرد… سيُرسل من رقم هذا الفرع', 'Write a reply… it will be sent from this branch number')}
                      className="resize-none flex-1"
                    />
                    <Button
                      onClick={handleCloudReply}
                      aria-label={t('إرسال الرد', 'Send reply')}
                      disabled={sendingCloudReply || cloudVoiceComposerBusy || !cloudReply.trim()}
                      className="self-end bg-green-600 hover:bg-green-700"
                    >
                      {sendingCloudReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    {cloudThread?.provider === 'meta_cloud'
                      ? t('داخل 24 ساعة يُرسل الرد كنص عادي، وبعدها يستخدم النظام قالب Meta المعتمد للفرع.', 'Within 24 hours replies are free-form; afterward the approved branch template is used.')
                      : t('يُرسل الرد كنص عادي عبر مزود واتساب الخاص بالفرع.', 'Replies are sent as text using the branch WhatsApp provider.')}
                  </p>
                  </>}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        <Dialog open={Boolean(cloudExpandedImage)} onOpenChange={(open) => { if (!open) setCloudExpandedImage(null); }}>
          <DialogContent aria-describedby={undefined} className="max-w-[95vw] sm:max-w-4xl max-h-[95vh] flex flex-col">
            <DialogHeader>
              <DialogTitle>{t('صورة المحادثة', 'Conversation image')}</DialogTitle>
            </DialogHeader>
            {cloudExpandedImage && (
              <img
                src={cloudExpandedImage.url}
                alt={t('صورة المحادثة', 'Conversation image')}
                className="max-w-full max-h-[75vh] object-contain self-center"
                data-testid="expanded-cloud-image"
              />
            )}
            <Button type="button" variant="outline" onClick={() => setCloudExpandedImage(null)}>
              {t('إغلاق الصورة', 'Close image')}
            </Button>
          </DialogContent>
        </Dialog>

        <Dialog
          open={phoneLookup.open}
          onOpenChange={(open) => {
            if (!open) {
              phoneLookupRequestRef.current += 1;
              setPhoneLookup({ open: false, phone: '', members: [] });
            }
          }}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t('اختيار ملف العضو', 'Choose member profile')}</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground" dir="ltr">
                {phoneLookup.phone}
              </p>
              <p className="text-sm">
                {t(
                  'هذا الرقم مشترك بين عدة أعضاء في هذا الفرع. اختر الملف الذي تريد فتحه.',
                  'This phone is shared by members in this branch. Choose the profile to open.',
                )}
              </p>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {phoneLookup.members.map(member => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => openMemberProfile(member)}
                    className="w-full text-start rounded-lg border p-3 hover:bg-accent/50 transition-colors"
                    data-testid={`phone-member-choice-${member.id}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="relative w-9 h-9 rounded-full bg-muted overflow-hidden shrink-0 flex items-center justify-center">
                        <User className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                        {member.photo && (
                          <img
                            src={member.photo}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover"
                            onError={(event) => { event.currentTarget.style.display = 'none'; }}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">
                            {cloudMemberName(member, isRTL)}
                          </span>
                          {member.member_code && (
                            <Badge variant="outline" className="text-xs shrink-0">
                              #{member.member_code}
                            </Badge>
                          )}
                        </div>
                        {(member.branch_name || member.branch_name_ar || member.branch_id) && (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground mt-1">
                            <Building2 className="w-3 h-3" />
                            {isRTL
                              ? (member.branch_name_ar || member.branch_name || member.branch_id)
                              : (member.branch_name || member.branch_name_ar || member.branch_id)}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* ══════════════════════════════════════════
            INTERNAL MESSAGES
        ══════════════════════════════════════════ */}
        {activeTab === 'internal' && (
          <div className="space-y-4 max-w-4xl">
            <div className="flex items-center justify-between">
              <div>
                {selectedThread && (
                  <Button variant="outline" size="sm" onClick={() => { setSelectedThread(null); setThreadMessages([]); setThreadMember(null); }}>
                    {isRTL ? <ArrowRight className="w-4 h-4 me-1" /> : <ArrowLeft className="w-4 h-4 me-1" />}
                    {t('رجوع', 'Back')}
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={loadConversations}><RefreshCcw className="w-4 h-4" /></Button>
                {!selectedThread && (
                  <Button size="sm" onClick={() => setShowCompose(p => !p)} className="gap-2">
                    <Send className="w-4 h-4" />{t('رسالة جديدة', 'New Message')}
                  </Button>
                )}
              </div>
            </div>

            {showCompose && !selectedThread && (
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Send className="w-5 h-5 text-primary" />{t('إرسال رسالة جديدة', 'New Message')}</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center gap-3">
                    <Checkbox id="bc" checked={newMsgBroadcast} onCheckedChange={c => { setNewMsgBroadcast(c); setNewMsgRecipient(''); }} />
                    <label htmlFor="bc" className="text-sm font-medium cursor-pointer">{t('إرسال لجميع الأعضاء', 'Broadcast to all')}</label>
                  </div>
                  {!newMsgBroadcast && (
                    <div>
                      <label className="text-sm font-medium mb-1 block">{t('العضو المستلم', 'Recipient')}</label>
                      <Select value={newMsgRecipient} onValueChange={setNewMsgRecipient}>
                        <SelectTrigger><SelectValue placeholder={t('اختر عضو...', 'Select member...')} /></SelectTrigger>
                        <SelectContent>{members.filter(m => m.id).map(m => <SelectItem key={m.id} value={m.id}>{m.name_ar || m.name} - #{m.member_code}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                  <div>
                    <label className="text-sm font-medium mb-1 block">{t('الموضوع', 'Subject')}</label>
                    <Input value={newMsgSubject} onChange={e => setNewMsgSubject(e.target.value)} placeholder={t('موضوع الرسالة', 'Subject')} />
                  </div>
                  <div>
                    <label className="text-sm font-medium mb-1 block">{t('نص الرسالة', 'Message')}</label>
                    <Textarea value={newMsgBody} onChange={e => setNewMsgBody(e.target.value)} rows={4} placeholder={t('اكتب رسالتك...', 'Write message...')} />
                  </div>
                  <Button onClick={handleSendInternalMessage} disabled={sendingMsg} className="w-full gap-2">
                    <Send className="w-4 h-4" />
                    {sendingMsg ? t('جاري الإرسال...', 'Sending...') : t('إرسال', 'Send')}
                  </Button>
                </CardContent>
              </Card>
            )}

            {!selectedThread && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Mail className="w-5 h-5 text-primary" />{t('المحادثات', 'Conversations')}
                    {msgUnreadCount > 0 && <Badge variant="destructive">{msgUnreadCount} {t('غير مقروءة', 'unread')}</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loadingConversations ? <div className="text-center py-8"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div> :
                   conversations.length === 0 ? <div className="text-center py-12 text-muted-foreground"><Mail className="w-16 h-16 mx-auto mb-3 opacity-20" /><p>{t('لا توجد محادثات', 'No conversations')}</p></div> :
                   <div className="space-y-2">{conversations.map(conv => (
                    <div key={conv.member_id} onClick={() => openThread(conv.member_id)}
                      className={`p-4 rounded-lg border cursor-pointer transition-colors hover:bg-accent/50 ${conv.unread_count > 0 ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                            <User className="w-5 h-5 text-primary" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="font-semibold truncate">{conv.member_name || conv.recipient_name}</p>
                              {conv.member_code && <Badge variant="outline" className="text-xs">#{conv.member_code}</Badge>}
                              {conv.member_branch_name && (
                                <Badge variant="secondary" className="text-xs gap-1">
                                  <Building2 className="w-3 h-3" />{conv.member_branch_name}
                                </Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground truncate">
                              {conv.last_sender_type === 'member' ? t('العضو: ', 'Member: ') : t('أنت: ', 'You: ')}{conv.last_message}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0 ms-2">
                          <span className="text-xs text-muted-foreground">{new Date(conv.last_date).toLocaleDateString('ar-SA')}</span>
                          {conv.unread_count > 0 && <Badge variant="destructive" className="text-xs">{conv.unread_count}</Badge>}
                        </div>
                      </div>
                    </div>
                  ))}</div>}
                </CardContent>
              </Card>
            )}

            {selectedThread && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <User className="w-5 h-5 text-primary" />
                    <button
                      type="button"
                      onClick={() => selectedThread && navigate(`/admin/members?focus=${selectedThread}`)}
                      className="hover:underline hover:text-primary transition-colors"
                      title={t('فتح ملف العضو', 'Open member profile')}
                    >
                      {threadMember?.name}
                    </button>
                    {threadMember?.member_code && <Badge variant="outline" className="text-xs">#{threadMember.member_code}</Badge>}
                    {threadMember?.branch_name && (
                      <Badge variant="secondary" className="text-xs gap-1">
                        <Building2 className="w-3 h-3" />{threadMember.branch_name}
                      </Badge>
                    )}
                    {threadMember?.phone && <span className="text-sm text-muted-foreground font-normal" dir="ltr">{threadMember.phone}</span>}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3 max-h-[400px] overflow-y-auto mb-4 p-2">
                    {threadMessages.length === 0 ? <div className="text-center py-8 text-muted-foreground text-sm">{t('لا توجد رسائل', 'No messages')}</div> :
                     threadMessages.map(msg => {
                      const isChangeRequest = msg.kind === 'profile_change_request' && msg.change_request;
                      return (
                      <div key={msg.id} className={`p-3 rounded-lg max-w-[80%] ${msg.sender_type === 'admin' ? 'bg-primary/10 border border-primary/20 me-auto' : isChangeRequest ? 'bg-amber-50 border border-amber-200 ms-auto' : 'bg-accent border border-border ms-auto'}`}>
                        <p className="text-xs font-medium mb-1 text-muted-foreground">{msg.sender_type === 'admin' ? t('أنت', 'You') : threadMember?.name}</p>
                        {isChangeRequest ? (
                          <ChangeRequestCard
                            msg={msg}
                            language={language}
                            onApply={handleApplyChangeRequest}
                            onReject={handleRejectChangeRequest}
                            disabled={sendingMsg}
                          />
                        ) : (
                          <>
                            {msg.subject && <p className="text-xs font-bold mb-1">{msg.subject}</p>}
                            <p className="text-sm whitespace-pre-wrap">{msg.body}</p>
                          </>
                        )}
                        <p className="text-xs text-muted-foreground mt-1">{new Date(msg.created_at).toLocaleString(isRTL ? 'ar-SA' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })}</p>
                      </div>
                      );
                    })}
                  </div>
                  <div className="flex gap-2 border-t pt-3">
                    <Textarea value={replyText} onChange={e => setReplyText(e.target.value)} rows={2} placeholder={t('اكتب ردك...', 'Write reply...')} className="resize-none flex-1" />
                    <Button onClick={handleReplyInThread} disabled={sendingMsg || !replyText.trim()} className="self-end">
                      {sendingMsg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════
            TAB 5: PUSH NOTIFICATIONS
        ══════════════════════════════════════════ */}
        {activeTab === 'push' && (
          <div className="space-y-6 max-w-2xl">
            <Card className="bg-blue-50 border-blue-200 cursor-pointer hover:bg-blue-100 hover:shadow-md transition-all" onClick={handleShowPushSubscribers}>
              <CardContent className="p-4 text-center">
                <Users className="w-8 h-8 text-blue-600 mx-auto mb-2" />
                <p className="text-2xl font-bold text-blue-700">{pushSubscribersCount}</p>
                <p className="text-sm text-blue-600">{t('مشترك في الإشعارات', 'Active Subscribers')}</p>
                <p className="text-xs text-blue-400 mt-1">{t('اضغط لعرض القائمة', 'Click to view list')}</p>
              </CardContent>
            </Card>

            <Dialog open={showPushSubscribers} onOpenChange={setShowPushSubscribers}>
              <DialogContent className="max-w-lg max-h-[80vh] overflow-hidden flex flex-col">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Users className="w-5 h-5 text-blue-600" />
                    {t(`المشتركون (${(pushSubBranchFilter === 'all' ? pushSubscribers : pushSubscribers.filter(s => (s.branch_id || '') === pushSubBranchFilter)).length})`, `Subscribers (${(pushSubBranchFilter === 'all' ? pushSubscribers : pushSubscribers.filter(s => (s.branch_id || '') === pushSubBranchFilter)).length})`)}
                  </DialogTitle>
                </DialogHeader>
                {branches.length > 1 && (
                  <Select value={pushSubBranchFilter} onValueChange={setPushSubBranchFilter}>
                    <SelectTrigger className="w-full"><SelectValue placeholder={t('كل الفروع', 'All branches')} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('كل الفروع', 'All branches')}</SelectItem>
                      {branches.map(b => (
                        <SelectItem key={b.id} value={b.id}>{getBranchName(b.id) || b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <div className="overflow-y-auto flex-1">
                  {loadingPushSubscribers ? <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div> :
                   pushSubscribers.length === 0 ? <div className="text-center py-12 text-muted-foreground">{t('لا يوجد مشتركين', 'No subscribers')}</div> :
                   <div className="space-y-2 p-1">{(pushSubBranchFilter === 'all' ? pushSubscribers : pushSubscribers.filter(s => (s.branch_id || '') === pushSubBranchFilter)).map((sub, i) => (
                    <div key={i}
                      onClick={() => { if (sub.member_id) { setShowPushSubscribers(false); navigate(`/admin/members?focus=${sub.member_id}`); } }}
                      className={`flex items-center justify-between p-3 bg-gray-50 rounded-lg border hover:bg-blue-50 ${sub.member_id ? 'cursor-pointer' : ''}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center"><Users className="w-4 h-4 text-blue-600" /></div>
                        <div>
                          <p className="font-medium text-sm text-blue-700">{sub.name}</p>
                          {sub.phone && <p className="text-xs text-muted-foreground" dir="ltr"><Phone className="w-3 h-3 inline me-1" />{sub.phone}</p>}
                        </div>
                      </div>
                      {sub.branch_id && getBranchName(sub.branch_id) && (
                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded-full">{getBranchName(sub.branch_id)}</span>
                      )}
                    </div>
                  ))}</div>}
                </div>
              </DialogContent>
            </Dialog>

            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Send className="w-5 h-5" />{t('إرسال إشعار جماعي', 'Broadcast Notification')}</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={handleSendPush} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('العنوان', 'Title')} *</label>
                    <Input value={pushForm.title} onChange={e => setPushForm({ ...pushForm, title: e.target.value })} placeholder={t('عنوان الإشعار...', 'Notification title...')} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('المحتوى', 'Body')} *</label>
                    <Textarea value={pushForm.body} onChange={e => setPushForm({ ...pushForm, body: e.target.value })} rows={3} placeholder={t('محتوى الإشعار...', 'Notification body...')} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('رابط الفتح (اختياري)', 'Open URL (optional)')}</label>
                    <Input value={pushForm.url} onChange={e => setPushForm({ ...pushForm, url: e.target.value })} placeholder="/" dir="ltr" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('الفرع (اتركه فارغاً للكل)', 'Branch (empty = all)')}</label>
                    <Select value={pushForm.branch_id} onValueChange={v => setPushForm({ ...pushForm, branch_id: v === 'all' ? '' : v })}>
                      <SelectTrigger><SelectValue placeholder={t('جميع الفروع', 'All branches')} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t('جميع الفروع', 'All branches')}</SelectItem>
                        {branches.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" disabled={pushSending} className="w-full gap-2">
                    {pushSending ? <><Loader2 className="w-4 h-4 animate-spin" />{t('جاري الإرسال...', 'Sending...')}</> : <><Send className="w-4 h-4" />{t('إرسال الإشعار', 'Send Notification')}</>}
                  </Button>
                </form>
                {pushResult && (
                  <div className="mt-4 p-4 bg-green-50 border border-green-200 rounded-lg">
                    <div className="flex items-center gap-2 text-green-700 font-bold mb-2">
                      <CheckCircle className="w-5 h-5" />{t('تم الإرسال', 'Sent Successfully')}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-sm text-center">
                      <div><p className="font-bold">{pushResult.total}</p><p className="text-muted-foreground">{t('الإجمالي', 'Total')}</p></div>
                      <div><p className="font-bold text-green-600">{pushResult.success}</p><p className="text-muted-foreground">{t('نجح', 'Success')}</p></div>
                      <div><p className="font-bold text-red-600">{pushResult.failed}</p><p className="text-muted-foreground">{t('فشل', 'Failed')}</p></div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

      </div>
      {automaticSend && <BranchAutomaticSendDialog recipients={automaticSend.recipients} message={automaticSend.message} image={automaticSend.image}
        branches={branches} language={language} attemptKeys={automaticAttemptKeys} onClose={() => setAutomaticSend(null)}
        onQueued={ids => { setSelectedMembers(current => current.filter(id => !ids.includes(id))); setSelectAll(false); }} />}
    </Layout>
  );
}
