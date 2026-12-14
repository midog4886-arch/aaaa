import React, { useState, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { Layout } from '../components/Layout';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { Checkbox } from '../components/ui/checkbox';
import api from '../services/api';
import { toast } from 'sonner';
import { 
  Plus, 
  Edit, 
  Trash2, 
  User,
  Shield,
  Building2,
  Loader2,
  Eye,
  EyeOff,
  Check
} from 'lucide-react';

const ALL_PERMISSIONS = [
  { key: 'dashboard', label_ar: 'لوحة التحكم', label_en: 'Dashboard' },
  { key: 'members', label_ar: 'الأعضاء', label_en: 'Members' },
  { key: 'members-edit', label_ar: 'تعديل الاشتراكات ونقل الحصص', label_en: 'Edit Subscriptions & Transfer Sessions' },
  { key: 'members-schedule-edit', label_ar: 'تعديل مواعيد الأعضاء فقط', label_en: 'Edit Member Schedules Only' },
  { key: 'members-create', label_ar: 'إضافة عضو جديد', label_en: 'Add New Member' },
  { key: 'members-add-activity', label_ar: 'إضافة نشاط لعضو', label_en: 'Add Activity to Member' },
  { key: 'attendance-delete', label_ar: 'حذف سجل حضور', label_en: 'Delete Attendance Record' },
  { key: 'member-phones', label_ar: 'رؤية أرقام الجوال', label_en: 'View Member Phones' },
  { key: 'invoices', label_ar: 'الفواتير', label_en: 'Invoices' },
  { key: 'invoices-refund', label_ar: 'استرجاع الفواتير (إشعار دائن)', label_en: 'Refund Invoices (Credit Note)' },
  { key: 'activities', label_ar: 'الأنشطة', label_en: 'Activities' },
  { key: 'levels', label_ar: 'المستويات', label_en: 'Levels' },
  { key: 'certificates', label_ar: 'إصدار الشهادات', label_en: 'Issue Certificates' },
  { key: 'schedule', label_ar: 'الجدول', label_en: 'Schedule' },
  { key: 'attendance', label_ar: 'الحضور', label_en: 'Attendance' },
  { key: 'scanner-station', label_ar: 'محطة المسح (تابلت)', label_en: 'Scanner Station (Tablet)' },
  { key: 'marketers', label_ar: 'المسوّقون بالعمولة', label_en: 'Marketers' },
  { key: 'coach-ratings', label_ar: 'تقييم المدربين', label_en: 'Coach Ratings' },
  { key: 'coach-attendance', label_ar: 'حضور المدربين', label_en: 'Coach Attendance' },
  { key: 'coach-notes', label_ar: 'ملاحظات المدربين', label_en: 'Coach Notes' },
  { key: 'coaches', label_ar: 'المدربين والمشرفين', label_en: 'Coaches & Supervisors' },
  { key: 'tournaments', label_ar: 'البطولات', label_en: 'Tournaments' },
  { key: 'advertisements', label_ar: 'الإعلانات', label_en: 'Advertisements' },
  { key: 'daily-videos', label_ar: 'الفيديوهات', label_en: 'Daily Videos' },
  { key: 'social-publisher', label_ar: 'النشر الاجتماعي', label_en: 'Social Publisher' },
  { key: 'loyalty', label_ar: 'نقاط الولاء', label_en: 'Loyalty' },
  { key: 'store', label_ar: 'المخزن', label_en: 'Store' },
  { key: 'accounting', label_ar: 'المحاسبة', label_en: 'Accounting' },
  { key: 'reports', label_ar: 'التقارير', label_en: 'Reports' },
  { key: 'messages', label_ar: 'الرسائل', label_en: 'Messages' },
  { key: 'branches', label_ar: 'الفروع', label_en: 'Branches' },
  { key: 'users', label_ar: 'المستخدمين', label_en: 'Users' },
  { key: 'settings', label_ar: 'الإعدادات', label_en: 'Settings' },
  { key: 'renewals', label_ar: 'التجديدات', label_en: 'Renewals' },
  { key: 'daily-ledger', label_ar: 'اليومية المالية', label_en: 'Daily Ledger' },
  { key: 'rentals', label_ar: 'تأجير الحارات والساعات', label_en: 'Lane and Hour Rentals' },
  { key: 'rented-venues', label_ar: 'إيجار الملاعب (الملاعب المستأجرة)', label_en: 'Rented Venues' },
  { key: 'day-extensions', label_ar: 'ترحيل الأيام', label_en: 'Day Extensions' },
  { key: 'backup', label_ar: 'النسخ الاحتياطي', label_en: 'Backup' },
  { key: 'push-notifications', label_ar: 'الإشعارات', label_en: 'Push Notifications' },
  { key: 'member-card', label_ar: 'بطاقة العضو', label_en: 'Member Card' },
  { key: 'salaries', label_ar: 'رواتب المدربين', label_en: 'Coach Salaries' },
  { key: 'internal-expenses-create', label_ar: 'تقديم مصروفات (بانتظار الاعتماد)', label_en: 'Submit Expenses (pending approval)' },
  { key: 'internal-expenses-approve', label_ar: 'اعتماد/رفض المصروفات', label_en: 'Approve/Reject Expenses' },
];

const UsersPage = () => {
  const { language } = useLanguage();
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    name: '',
    branch_ids: [],
    is_admin: false,
    permissions: []
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [usersRes, branchesRes] = await Promise.all([
        api.get('/users'),
        api.get('/branches')
      ]);
      setUsers(usersRes.data);
      setBranches(branchesRes.data);
    } catch (error) {
      toast.error(language === 'ar' ? 'خطأ في تحميل البيانات' : 'Error loading data');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!editingUser && (!formData.username || !formData.password || !formData.name)) {
      toast.error(language === 'ar' ? 'يرجى ملء الحقول المطلوبة' : 'Please fill required fields');
      return;
    }
    
    if (editingUser && (!formData.name || !formData.username)) {
      toast.error(language === 'ar' ? 'يرجى ملء الحقول المطلوبة' : 'Please fill required fields');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        const updateData = {
          username: formData.username,
          name: formData.name,
          branch_ids: formData.branch_ids || [],
          is_admin: formData.is_admin,
          permissions: formData.is_admin ? [] : formData.permissions
        };
        if (formData.password) {
          updateData.password = formData.password;
        }
        await api.put(`/users/${editingUser.id}`, updateData);
        toast.success(language === 'ar' ? 'تم تحديث المستخدم بنجاح' : 'User updated successfully');
      } else {
        await api.post('/users/create', {
          username: formData.username,
          password: formData.password,
          name: formData.name,
          branch_ids: formData.branch_ids || [],
          is_admin: formData.is_admin,
          permissions: formData.is_admin ? [] : formData.permissions
        });
        toast.success(language === 'ar' ? 'تم إضافة المستخدم بنجاح' : 'User added successfully');
      }
      loadData();
      handleCloseDialog();
    } catch (error) {
      const errorMsg = error.response?.data?.detail || (language === 'ar' ? 'خطأ في حفظ المستخدم' : 'Error saving user');
      toast.error(errorMsg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (userId) => {
    if (userId === currentUser?.id) {
      toast.error(language === 'ar' ? 'لا يمكنك حذف نفسك' : 'Cannot delete yourself');
      return;
    }
    
    if (!window.confirm(language === 'ar' ? 'هل أنت متأكد من حذف هذا المستخدم؟' : 'Are you sure you want to delete this user?')) {
      return;
    }
    
    try {
      await api.delete(`/users/${userId}`);
      toast.success(language === 'ar' ? 'تم حذف المستخدم' : 'User deleted');
      loadData();
    } catch (error) {
      toast.error(language === 'ar' ? 'خطأ في حذف المستخدم' : 'Error deleting user');
    }
  };

  const handleEdit = (user) => {
    setEditingUser(user);
    setFormData({
      username: user.username,
      password: '',
      name: user.name,
      branch_ids: Array.isArray(user.branch_ids) && user.branch_ids.length
        ? user.branch_ids
        : (user.branch_id ? [user.branch_id] : []),
      is_admin: user.is_admin || false,
      permissions: user.permissions || []
    });
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setEditingUser(null);
    setShowPassword(false);
    setFormData({
      username: '',
      password: '',
      name: '',
      branch_ids: [],
      is_admin: false,
      permissions: []
    });
  };

  const togglePermission = (permKey) => {
    setFormData(prev => {
      const newPermissions = prev.permissions.includes(permKey)
        ? prev.permissions.filter(p => p !== permKey)
        : [...prev.permissions, permKey];
      return { ...prev, permissions: newPermissions };
    });
  };

  const selectAllPermissions = () => {
    setFormData(prev => ({
      ...prev,
      permissions: ALL_PERMISSIONS.map(p => p.key)
    }));
  };

  const clearAllPermissions = () => {
    setFormData(prev => ({
      ...prev,
      permissions: []
    }));
  };

  const isAdmin = currentUser?.is_admin;

  if (!isAdmin) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-64">
          <p className="text-muted-foreground">{language === 'ar' ? 'ليس لديك صلاحية الوصول لهذه الصفحة' : 'You do not have access to this page'}</p>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold">{language === 'ar' ? 'إدارة المستخدمين' : 'Users Management'}</h1>
            <p className="text-muted-foreground">{language === 'ar' ? 'إضافة وتعديل مستخدمي النظام' : 'Add and manage system users'}</p>
          </div>
          <Button onClick={() => setIsDialogOpen(true)} data-testid="add-user-btn">
            <Plus className="w-4 h-4 me-2" />
            {language === 'ar' ? 'إضافة مستخدم' : 'Add User'}
          </Button>
        </div>

        {/* Users Table */}
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : users.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <User className="w-12 h-12 text-muted-foreground mb-4" />
              <p className="text-muted-foreground">{language === 'ar' ? 'لا يوجد مستخدمين' : 'No users'}</p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-start p-4 font-medium">{language === 'ar' ? 'اسم المستخدم' : 'Username'}</th>
                      <th className="text-start p-4 font-medium">{language === 'ar' ? 'الاسم' : 'Name'}</th>
                      <th className="text-start p-4 font-medium">{language === 'ar' ? 'الفرع' : 'Branch'}</th>
                      <th className="text-start p-4 font-medium">{language === 'ar' ? 'الصلاحية' : 'Role'}</th>
                      <th className="text-start p-4 font-medium">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id} className="border-t hover:bg-muted/30" data-testid={`user-row-${user.id}`}>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                              <User className="w-4 h-4 text-primary" />
                            </div>
                            <span className="font-medium">{user.username}</span>
                          </div>
                        </td>
                        <td className="p-4">{user.name}</td>
                        <td className="p-4">
                          {(() => {
                            const names = (user.branch_names && user.branch_names.length)
                              ? user.branch_names
                              : (user.branch_name ? [user.branch_name] : []);
                            if (names.length === 0) {
                              return <span className="text-muted-foreground text-sm">{language === 'ar' ? 'غير محدد' : 'Not assigned'}</span>;
                            }
                            return (
                              <div className="flex flex-wrap items-center gap-1 text-sm">
                                <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                                {names.map((n, i) => (
                                  <Badge key={i} variant="outline" className="text-xs font-normal">{n}</Badge>
                                ))}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="p-4">
                          {user.is_admin ? (
                            <Badge className="bg-primary">
                              <Shield className="w-3 h-3 me-1" />
                              {language === 'ar' ? 'مدير' : 'Admin'}
                            </Badge>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {user.permissions && user.permissions.length > 0 ? (
                                user.permissions.length <= 3 ? (
                                  user.permissions.map(perm => (
                                    <Badge key={perm} variant="outline" className="text-xs">
                                      {ALL_PERMISSIONS.find(p => p.key === perm)?.[language === 'ar' ? 'label_ar' : 'label_en'] || perm}
                                    </Badge>
                                  ))
                                ) : (
                                  <Badge variant="secondary">
                                    {user.permissions.length} {language === 'ar' ? 'صلاحيات' : 'permissions'}
                                  </Badge>
                                )
                              ) : (
                                <Badge variant="outline" className="text-muted-foreground">
                                  {language === 'ar' ? 'بدون صلاحيات' : 'No permissions'}
                                </Badge>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-4">
                          <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => handleEdit(user)} data-testid={`edit-user-${user.id}`}>
                              <Edit className="w-4 h-4" />
                            </Button>
                            {user.id !== currentUser?.id && (
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="text-red-600 hover:text-red-700"
                                onClick={() => handleDelete(user.id)}
                                data-testid={`delete-user-${user.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Add/Edit Dialog */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-4xl max-h-[90vh] flex flex-col gap-3 overflow-hidden p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="text-lg">
                {editingUser 
                  ? (language === 'ar' ? 'تعديل المستخدم' : 'Edit User')
                  : (language === 'ar' ? 'إضافة مستخدم جديد' : 'Add New User')
                }
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="min-h-0 flex-1 flex flex-col gap-3">
              <div className="min-h-0 flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto pe-1">
                <div className="min-w-0 space-y-4">
              <div className="grid grid-cols-1 gap-3">
                <div className="space-y-1">
                  <Label className="text-sm">{language === 'ar' ? 'اسم المستخدم' : 'Username'} *</Label>
                  <Input
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    placeholder={language === 'ar' ? 'اسم المستخدم' : 'Username'}
                    dir="ltr"
                    className="h-9"
                    data-testid="user-username-input"
                  />
                </div>
                
                <div className="space-y-1">
                  <Label className="text-sm">{language === 'ar' ? 'الاسم الكامل' : 'Full Name'} *</Label>
                  <Input
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder={language === 'ar' ? 'الاسم' : 'Name'}
                    className="h-9"
                    data-testid="user-name-input"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-sm">
                    {editingUser 
                      ? (language === 'ar' ? 'كلمة المرور الجديدة' : 'New Password')
                      : (language === 'ar' ? 'كلمة المرور' : 'Password')
                    } {!editingUser && '*'}
                  </Label>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      placeholder="••••••"
                      dir="ltr"
                      className="h-9 ps-20"
                      data-testid="user-password-input"
                    />
                    <button
                      type="button"
                      className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? (language === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password') : (language === 'ar' ? 'إظهار كلمة المرور' : 'Show password')}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      {showPassword ? (language === 'ar' ? 'إخفاء' : 'Hide') : (language === 'ar' ? 'إظهار' : 'Show')}
                    </button>
                  </div>
                  {editingUser && <p className="text-xs text-muted-foreground">{language === 'ar' ? 'كلمة المرور الحالية لا تُعرض. اكتب كلمة جديدة فقط إذا أردت تغييرها.' : 'The current password cannot be shown. Enter a new one only to change it.'}</p>}
                </div>

                <div className="space-y-1">
                  <Label className="text-sm">
                    {language === 'ar' ? 'الفروع (يمكن اختيار أكثر من فرع)' : 'Branches (you can select multiple)'}
                  </Label>
                  <div className="border rounded-md p-2 max-h-32 overflow-y-auto grid grid-cols-1 xl:grid-cols-2 gap-1" data-testid="user-branches-select">
                    {branches.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{language === 'ar' ? 'لا توجد فروع' : 'No branches'}</p>
                    ) : (
                      branches.map((branch) => {
                        const checked = (formData.branch_ids || []).includes(branch.id);
                        return (
                          <label
                            key={branch.id}
                            className="flex items-center gap-2 text-sm cursor-pointer rounded px-1 py-1 hover:bg-muted"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(value) => {
                                setFormData((prev) => {
                                  const current = prev.branch_ids || [];
                                  const next = value
                                    ? [...current, branch.id]
                                    : current.filter((b) => b !== branch.id);
                                  return { ...prev, branch_ids: next };
                                });
                              }}
                              data-testid={`user-branch-checkbox-${branch.id}`}
                            />
                            <span>{branch.name_ar || branch.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {language === 'ar'
                      ? 'عند اختيار أكثر من فرع، يستطيع المستخدم التنقل بينها فرعاً واحداً في كل مرة.'
                      : 'When more than one branch is selected, the user can switch between them one at a time.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between p-2 bg-muted/50 rounded-lg">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary" />
                  <Label className="cursor-pointer text-sm">{language === 'ar' ? 'مدير (كل الصلاحيات)' : 'Admin (all)'}</Label>
                </div>
                <Switch
                  checked={formData.is_admin}
                  onCheckedChange={(checked) => setFormData({ ...formData, is_admin: checked })}
                  data-testid="user-admin-switch"
                />
              </div>
                </div>

              {/* Permissions Section - only show for non-admin users */}
              {!formData.is_admin && (
                <div className="min-w-0 min-h-0 max-h-[60vh] overflow-y-auto space-y-3 p-3 border rounded-lg bg-gray-50">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium">{language === 'ar' ? 'الصلاحيات' : 'Permissions'}</Label>
                    <div className="flex gap-1">
                      <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={selectAllPermissions}>
                        {language === 'ar' ? 'الكل' : 'All'}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={clearAllPermissions}>
                        {language === 'ar' ? 'مسح' : 'Clear'}
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
                    {ALL_PERMISSIONS.map(perm => (
                      <div 
                        key={perm.key}
                        onClick={() => togglePermission(perm.key)}
                        className={`flex items-start gap-2 min-h-10 p-2 rounded border cursor-pointer transition-colors text-sm leading-snug ${
                          formData.permissions.includes(perm.key) 
                            ? 'bg-primary/10 border-primary text-primary' 
                            : 'bg-white hover:bg-gray-100 border-gray-200'
                        }`}
                      >
                        <div className={`w-4 h-4 mt-0.5 rounded-sm border flex items-center justify-center flex-shrink-0 ${
                          formData.permissions.includes(perm.key) 
                            ? 'bg-primary border-primary' 
                            : 'border-gray-300'
                        }`}>
                          {formData.permissions.includes(perm.key) && (
                            <Check className="w-2 h-2 text-white" />
                          )}
                        </div>
                        <span className="whitespace-normal break-words">
                          {language === 'ar' ? perm.label_ar : perm.label_en}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              </div>

              <DialogFooter className="shrink-0 bg-white border-t pt-3">
                <Button type="button" variant="outline" onClick={handleCloseDialog}>
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button type="submit" disabled={saving} data-testid="save-user-btn">
                  {saving && <Loader2 className="w-4 h-4 me-2 animate-spin" />}
                  {editingUser 
                    ? (language === 'ar' ? 'تحديث' : 'Update')
                    : (language === 'ar' ? 'إضافة' : 'Add')
                  }
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
};

export default UsersPage;
