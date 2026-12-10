import type { Perm, Role, TrackKey, UserProfile } from './types';

export const ROLE_LABELS: Record<Role, string> = {
  president: 'رئيس المؤسسة',
  executive_director: 'المدير التنفيذي',
  consultant: 'مستشار / رقابة',
  financial_manager: 'المسؤول المالي',
  secretary: 'السكرتير',
  track_lead: 'مسؤول مسار',
  ai_agent: 'مساعد ذكي (وكيل)',
  custom: 'صلاحيات مخصصة',
};

export const ROLES: Role[] = [
  'president',
  'executive_director',
  'consultant',
  'financial_manager',
  'secretary',
  'track_lead',
  'custom',
  'ai_agent',
];

export const AI_BY = 'ذكاء اصطناعي';

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  president: 'كامل الصلاحيات الإدارية والمالية والحوكمة وإدارة المستخدمين والإعدادات وترحيل الأرشيف.',
  executive_director: 'كامل الصلاحيات الإدارية والمالية والحوكمة وإدارة المستخدمين والإعدادات (مطابق لصلاحيات رئيس المؤسسة).',
  consultant: 'رقابة وحوكمة فقط: اطلاع كامل على لوحة الأثر والمسارات والمانحين والتقارير والمالية وسجل التدقيق، بدون أي صلاحية تعديل أو إضافة أو حذف.',
  financial_manager: 'إدارة المالية والصندوق الرئيسي والسندات وتثبيت المبالغ والموردين والديون ودليل العملات وإقفال الأشهر والنسخ الاحتياطي، مع قراءة المسارات والمانحين للمطابقة.',
  secretary: 'متابعة المسارات والبرامج والمستفيدين، وإدارة المانحين وجدولة تقاريرهم الدورية، وتسجيل طلبات الشراء والدعم (بانتظار تثبيت المالية).',
  track_lead: 'مسؤول مسار محدد: يدير برامج وأنشطة ومستفيدي وحضور مساره فقط، ويرفع طلبات الشراء والصرف والدعم الخاصة بمساره.',
  custom: 'مستخدم بصلاحيات ومسارات مختارة يدويا بشكل مباشر من قائمة الصلاحيات.',
  ai_agent: 'حساب وكيل ذكي يعمل من حاسوب الإدارة أو المحاسب: يقرأ للمطابقة وينشئ مسودات قيود وكشوف مصرف فقط باسم "ذكاء اصطناعي" بانتظار الاعتماد.',
};

export const PERM_LABELS: { key: Perm; label: string; group: string }[] = [
  { key: 'view_tracks', label: 'عرض المسارات والبرامج والمستفيدين', group: 'المسارات والبرامج' },
  { key: 'edit_tracks', label: 'إضافة وتعديل البرامج والمستفيدين والحضور', group: 'المسارات والبرامج' },
  { key: 'request_ops', label: 'تسجيل مشتريات وطلبات صرف ودعم للمسارات', group: 'المسارات والبرامج' },
  { key: 'view_donors', label: 'عرض المانحين وتصنيفهم وجدول التقارير', group: 'المانحون والشراكات' },
  { key: 'edit_donors', label: 'إضافة وتعديل المانحين وتوثيق إرسال التقارير', group: 'المانحون والشراكات' },
  { key: 'view_finance', label: 'الاطلاع على المالية والصندوق الرئيسي والقوائم', group: 'المالية والمحاسبة' },
  { key: 'post_finance', label: 'إنشاء وتعديل واعتماد السندات وتثبيت المعلق', group: 'المالية والمحاسبة' },
  { key: 'manage_debts', label: 'إدارة الموردين والديون والعهد وطلبات الصرف', group: 'المالية والمحاسبة' },
  { key: 'lock_months', label: 'إقفال الأشهر المالية', group: 'المالية والمحاسبة' },
  { key: 'unlock_months', label: 'فتح الأشهر المالية المقفلة', group: 'المالية والمحاسبة' },
  { key: 'manage_tasks', label: 'إنشاء المهام وإسنادها ومراجعتها', group: 'الحوكمة والإدارة' },
  { key: 'view_audit', label: 'الاطلاع على سجل التدقيق والدخول والخروج', group: 'الحوكمة والإدارة' },
  { key: 'backup', label: 'تنزيل النسخة الاحتياطية الكاملة', group: 'الحوكمة والإدارة' },
  { key: 'manage_settings', label: 'تعديل إعدادات المؤسسة والمسارات', group: 'الحوكمة والإدارة' },
  { key: 'manage_users', label: 'إدارة المستخدمين والصلاحيات', group: 'الحوكمة والإدارة' },
  { key: 'delete_records', label: 'حذف السجلات والقيود غير المقفلة', group: 'الحوكمة والإدارة' },
  { key: 'migrate_archive', label: 'ترحيل أرشيف النظام السابق', group: 'الحوكمة والإدارة' },
];

const ALL_PERMS: Perm[] = PERM_LABELS.map((p) => p.key);

/** الصلاحيات الافتراضية لكل دور قياسي */
export const ROLE_DEFAULT_PERMS: Record<Role, Perm[]> = {
  president: ALL_PERMS,
  executive_director: ALL_PERMS,
  consultant: ['view_tracks', 'view_donors', 'view_finance', 'view_audit'],
  financial_manager: [
    'view_tracks',
    'request_ops',
    'view_donors',
    'view_finance',
    'post_finance',
    'manage_debts',
    'lock_months',
    'backup',
  ],
  secretary: ['view_tracks', 'edit_tracks', 'request_ops', 'view_donors', 'edit_donors'],
  track_lead: ['view_tracks', 'edit_tracks', 'request_ops'],
  ai_agent: ['view_tracks', 'view_donors', 'view_finance'],
  custom: ['view_tracks'],
};

/** إرجاع قائمة الصلاحيات الفعلية للمستخدم */
export function effectivePerms(u?: UserProfile | null): Set<Perm> {
  if (!u || !u.active) return new Set();
  // المستشار رقابة فقط دائما حتى لو فُعّل وضع مخصص بالخطأ
  if (u.role === 'consultant') return new Set(ROLE_DEFAULT_PERMS.consultant);
  if (u.role === 'president' || u.role === 'executive_director') return new Set(ALL_PERMS);
  if (u.customMode || u.role === 'custom') return new Set(u.permissions || []);
  return new Set(ROLE_DEFAULT_PERMS[u.role] || []);
}

export function hasPerm(u: UserProfile | null | undefined, p: Perm): boolean {
  return effectivePerms(u).has(p);
}

export function isLeadership(u?: UserProfile | null): boolean {
  return !!u && u.active && (u.role === 'president' || u.role === 'executive_director');
}

export function isReadOnlyRole(u?: UserProfile | null): boolean {
  return !!u && u.role === 'consultant';
}

/** هل يملك المستخدم الوصول لمسار معين؟ */
export function canAccessTrack(u: UserProfile | null | undefined, trackId?: TrackKey): boolean {
  if (!u || !u.active) return false;
  if (!trackId) return true;
  if (
    u.role === 'president' ||
    u.role === 'executive_director' ||
    u.role === 'consultant' ||
    u.role === 'financial_manager' ||
    u.role === 'secretary' ||
    u.role === 'ai_agent'
  ) {
    if (!u.customMode || !u.allowedTracks?.length || u.allowedTracks.includes('*')) return true;
    return u.allowedTracks.includes(trackId);
  }
  const allowed = u.allowedTracks || [];
  return allowed.includes('*') || allowed.includes(trackId);
}

/** واجهة موحدة لفحص الصلاحيات في كل شاشات النظام (متطابقة مع firestore.rules) */
export const can = {
  viewTracks: (u?: UserProfile | null) => hasPerm(u, 'view_tracks'),
  editTracks: (u?: UserProfile | null, trackId?: TrackKey) => hasPerm(u, 'edit_tracks') && canAccessTrack(u, trackId),
  requestOps: (u?: UserProfile | null, trackId?: TrackKey) => hasPerm(u, 'request_ops') && canAccessTrack(u, trackId),
  viewDonors: (u?: UserProfile | null) => hasPerm(u, 'view_donors'),
  editDonors: (u?: UserProfile | null) => hasPerm(u, 'edit_donors'),
  accounting: (u?: UserProfile | null) => hasPerm(u, 'view_finance'),
  postEntries: (u?: UserProfile | null) => hasPerm(u, 'post_finance'),
  manageDebts: (u?: UserProfile | null) => hasPerm(u, 'manage_debts'),
  lockMonths: (u?: UserProfile | null) => hasPerm(u, 'lock_months'),
  unlockMonths: (u?: UserProfile | null) => hasPerm(u, 'unlock_months'),
  manageTasks: (u?: UserProfile | null) => hasPerm(u, 'manage_tasks'),
  viewAudit: (u?: UserProfile | null) => hasPerm(u, 'view_audit'),
  backup: (u?: UserProfile | null) => hasPerm(u, 'backup'),
  settings: (u?: UserProfile | null) => hasPerm(u, 'manage_settings'),
  manageUsers: (u?: UserProfile | null) => hasPerm(u, 'manage_users'),
  deleteRecords: (u?: UserProfile | null) => hasPerm(u, 'delete_records'),
  migrate: (u?: UserProfile | null) => hasPerm(u, 'migrate_archive'),
};
