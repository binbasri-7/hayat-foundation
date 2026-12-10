/* ===================== الأدوار والصلاحيات ===================== */

export type Role =
  | 'president'          // رئيس المؤسسة
  | 'executive_director' // المدير التنفيذي (نفس صلاحيات الرئيس)
  | 'consultant'         // مستشار / عضو مجلس أمناء (رقابة وقراءة فقط بدون أي تعديل)
  | 'financial_manager'  // المسؤول المالي / المحاسب
  | 'secretary'          // السكرتير
  | 'track_lead'         // مسؤول مسار (مسار واحد مخصص له)
  | 'ai_agent'           // مساعد ذكي (مسودات فقط)
  | 'custom';            // صلاحيات مخصصة مباشرة

/** الصلاحيات الفردية القابلة للتخصيص المباشر لأي مستخدم */
export type Perm =
  | 'view_tracks'      // الاطلاع على المسارات والبرامج والمستفيدين
  | 'edit_tracks'      // إضافة وتعديل البرامج والأنشطة والمستفيدين والحضور
  | 'request_ops'      // تسجيل طلبات شراء/صرف أو دعم أو دعم عيني في المسار
  | 'view_donors'      // الاطلاع على المانحين وجدولة التقارير الدورية
  | 'edit_donors'      // إضافة وتعديل المانحين وتوثيق إرسال التقارير
  | 'view_finance'     // الاطلاع على قسم المالية والصندوق والتقارير
  | 'post_finance'     // إنشاء وتعديل واعتماد السندات والقيود وتثبيت المعلق
  | 'lock_months'      // إقفال الأشهر المالية
  | 'unlock_months'    // فتح الأشهر المقفلة
  | 'manage_debts'     // إدارة الموردين والديون والعهد وطلبات الصرف
  | 'manage_tasks'     // إنشاء المهام ومراجعتها
  | 'view_audit'       // الاطلاع على سجل التدقيق والرقابة (الدخول والخروج والعمليات)
  | 'backup'           // تنزيل النسخة الاحتياطية الكاملة
  | 'manage_settings'  // تعديل إعدادات المؤسسة والمسارات
  | 'manage_users'     // إدارة المستخدمين والصلاحيات
  | 'delete_records'   // حذف السجلات
  | 'migrate_archive'; // ترحيل أرشيف النظام السابق

export type FinCurrency = string;

export type NotifyTopic = 'operations' | 'finance' | 'donors' | 'debts' | 'tasks';

export interface UserProfile {
  id: string;
  name: string;
  username: string;
  role: Role;
  /** عنوان وظيفي اختياري للعرض (مثل: مسؤول معهد الكتاب المبين، عضو مجلس الأمناء) */
  title?: string;
  active: boolean;
  phone?: string;
  /** تفعيل التخصيص المباشر للصلاحيات بدلا من الاكتفاء بالدور الافتراضي */
  customMode?: boolean;
  /** قائمة الصلاحيات الممنوحة مباشرة */
  permissions?: Perm[];
  /** المسارات المسموح له بالوصول إليها: ['*'] لكل المسارات، أو معرفات مسارات محددة */
  allowedTracks?: string[];
  mute?: NotifyTopic[];
  createdAt?: string;
  updatedAt?: string;
}

/* ===================== المسارات السبعة للمؤسسة ===================== */

export type TrackKey =
  | 'khuwaisa'       // ملتقى الخويصة النسوي
  | 'fityah_forum'   // منتدى الفتية الشبابي الثقافي
  | 'fityah_academy' // أكاديمية الفتية (مستقل)
  | 'kitab'          // معهد الكتاب المبين
  | 'rahma'          // مركز الرحمة للتعليم المجتمعي
  | 'schools'        // مدارس حياة الأهلية
  | 'initiatives'    // المبادرات والمشاريع العامة
  | string;

export interface TrackDef {
  id: TrackKey;
  name: string;
  nameEn?: string;
  category: string;
  description: string;
  /** رقم حساب المسار في دليل الحسابات (مثل 1260001) */
  accountNumber: string;
  /** حساب إيراد/دعم افتراضي للمسار */
  revenueAccount?: string;
  /** حساب مصروف افتراضي للمسار */
  expenseAccount?: string;
  /** تسميات مرنة تناسب طبيعة عمل المسار */
  programLabel: string;      // مثال: حلقة / برنامج، ملتقى / مشروع، فريق / نشاط رياضي، مبادرة / حملة
  beneficiaryLabel: string;  // مثال: طالب / دارس، مشاركة / مستفيدة، لاعب / منتسب، مستفيد
  hasAttendance: boolean;    // هل يستخدم التحضير اليومي (الحلقات والدورات والفرق)؟
  status: 'active' | 'study' | 'paused';
  leadUserId?: string;
  leadName?: string;
  order: number;
}

/* ===================== البرامج والأنشطة والحلقات ===================== */

export type ProgramKind = 'circle' | 'course' | 'forum' | 'sports' | 'campaign' | 'project' | 'workshop';
export type ProgramStatus = 'planned' | 'running' | 'done' | 'paused';

export interface Program {
  id: string;
  trackId: TrackKey;
  trackName: string;
  name: string;
  kind: ProgramKind;
  supervisorName?: string;
  location?: string;
  scheduleText?: string;
  startDate: string;
  endDate?: string;
  weekdays?: number[];
  sessionDates?: string[];
  targetBeneficiaries: number;
  actualBeneficiaries?: number;
  budgetSAR?: number;
  donorId?: string;
  donorName?: string;
  status: ProgramStatus;
  outcomes?: string;
  notes?: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

/* ===================== المستفيدون والطلاب والمتطوعون ===================== */

export type BeneficiaryRole = 'beneficiary' | 'student' | 'player' | 'volunteer' | 'teacher';

export interface Beneficiary {
  id: string;
  trackId: TrackKey;
  trackName: string;
  programId?: string;
  programName?: string;
  name: string;
  kind: BeneficiaryRole;
  gender?: 'ذكر' | 'أنثى';
  phone?: string;
  guardianPhone?: string;
  ageGroup?: string;
  city?: string;
  idNumber?: string;
  levelOrProgress?: string; // مثلا: الجزء المحفوظ / المستوى / المركز الرياضي
  active: boolean;
  notes?: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

export type Mark = 'P' | 'A' | 'L' | 'E';

export interface AttendanceDay {
  id: string; // {programId}_{date}
  trackId: TrackKey;
  programId: string;
  date: string;
  marks: Record<string, Mark>;
  note?: string;
  updatedAt: string;
  updatedBy: string;
}

/* ===================== عمليات المسار (شراء / صرف / دعم / عيني) ===================== */

export type TrackOpType = 'purchase' | 'expense_req' | 'donation' | 'in_kind';

export interface TrackOperation {
  id: string;
  trackId: TrackKey;
  trackName: string;
  programId?: string;
  programName?: string;
  type: TrackOpType;
  date: string;
  title: string;
  /** المورد أو المستفيد في الشراء/الصرف، أو اسم الداعم في التبرع */
  party: string;
  donorId?: string;
  amount: number;
  currency: FinCurrency;
  paymentMode?: 'cash' | 'bank' | 'credit' | 'request' | 'in_kind';
  method?: string;
  invoiceRef?: string;
  /** للدعم العيني والتوزيع (مثل 500 حقيبة مدرسية) */
  itemName?: string;
  quantity?: number;
  unit?: string;
  distributedQty?: number;
  /** الربط التلقائي بالمالية أو الديون */
  entryId?: string;
  debtId?: string;
  status: 'pending' | 'approved' | 'completed';
  notes?: string;
  createdBy: string;
  createdById: string;
  createdAt: string;
  updatedAt?: string;
}

/* ===================== المانحون والداعمون والتقارير الدورية ===================== */

export type DonorTier = 'strategic' | 'major' | 'regular' | 'seasonal';
export type DonorKind = 'foundation' | 'company' | 'individual' | 'organization' | 'government' | 'partner';
export type ReportFreq = 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'none';

export interface DonorReportLog {
  id: string;
  date: string;
  periodLabel: string;
  channel: string; // واتساب / بريد رسمي / لقاء مباشر / PDF
  by: string;
  notes?: string;
}

export interface Donor {
  id: string;
  name: string;
  kind: DonorKind;
  /** تصنيف قوة الداعم */
  tier: DonorTier;
  contactPerson?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  city?: string;
  /** المسارات التي يهتم بدعمها */
  preferredTracks?: TrackKey[];
  /** دورية إرسال التقارير: افتراضيا شهري، ويمكن تغييره لـ 3 أو 6 أشهر أو سنوي */
  reportFrequency: ReportFreq;
  lastReportDate?: string;
  nextReportDate?: string;
  reportLogs?: DonorReportLog[];
  /** هل دعمه مقيد لمسار/مشروع محدد أم غير مقيد؟ */
  restriction?: 'unrestricted' | 'restricted' | 'both';
  active: boolean;
  notes?: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

/* ===================== المالية والمحاسبة ===================== */

export type AccountKind = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export interface FinAccount {
  id: string;
  number: string;
  name: string;
  parent: string | null;
  kind: AccountKind;
  group: boolean;
  cash?: 'box' | 'bank';
  trackId?: TrackKey;
  active: boolean;
  archiveId?: number;
  note?: string;
}

export type EntryType = 'receipt' | 'payment' | 'journal' | 'compound' | 'transfer' | 'exchange' | 'opening';
export type EntrySource = 'archive' | 'manual' | 'track_op' | 'donor' | 'debt' | 'bank' | 'opening';

export interface EntryLine {
  account: string;
  accountName?: string;
  currency: FinCurrency;
  debit: number;
  credit: number;
  base?: number;
  trackId?: TrackKey;
  note?: string;
}

export interface FinEntry {
  id: string;
  type: EntryType;
  number?: number;
  date: string;
  month: string;
  lines: EntryLine[];
  accounts: string[];
  currencies: FinCurrency[];
  amount: number;
  currency: FinCurrency;
  baseAmount?: number;
  cashAccount?: string;
  trackId?: TrackKey;
  donorId?: string;
  restricted?: boolean;
  person?: string;
  notes?: string;
  ref?: string;
  source: EntrySource;
  status: 'posted' | 'draft';
  by: string;
  approvedBy?: string;
  editedBy?: string;
  archiveSAR?: number;
  archiveBranch?: string;
  links?: {
    trackOpId?: string;
    donorId?: string;
    debtId?: string;
    programId?: string;
  };
  createdAt: string;
  updatedAt?: string;
}

export type Balances = Record<string, Record<string, number>>;

export interface FinMonth {
  id: string;
  locked: boolean;
  lockedAt?: string;
  lockedBy?: string;
  closing: Balances;
}

/* ===================== الديون والموردون والعُهد ===================== */

export interface DebtPayment {
  amount: number;
  date: string;
  cashAccount: string;
  by: string;
  entryId: string;
  note?: string;
}

export interface Debt {
  id: string;
  direction: 'in' | 'out'; // in = عهدة/سلفة/دين لنا، out = مورد/مستحق علينا
  party: string;
  phone?: string;
  trackId?: TrackKey;
  amount: number;
  currency: FinCurrency;
  reason: string;
  account: string;
  date: string;
  dueDate?: string;
  status: 'requested' | 'open' | 'closed';
  payments: DebtPayment[];
  disbursedEntryId?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

/* ===================== المهام والإشعارات وسجل التدقيق ===================== */

export interface TaskStep {
  at: string;
  by: string;
  action: string;
  note?: string;
}

export interface Task {
  id: string;
  title: string;
  details?: string;
  trackId?: TrackKey;
  assignee: string;
  assigneeName: string;
  createdBy: string;
  createdByName: string;
  dueDate?: string;
  status: 'open' | 'submitted' | 'returned' | 'done';
  doneNote?: string;
  reviewNote?: string;
  history: TaskStep[];
  createdAt: string;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  to: string;
  from: string;
  fromName: string;
  topic: NotifyTopic;
  title: string;
  body: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export type AuditAction =
  | 'login'
  | 'logout'
  | 'idle_logout'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'report_sent'
  | 'lock_month'
  | 'unlock_month'
  | 'backup'
  | 'migrate';

export interface AuditLog {
  id: string;
  action: AuditAction;
  section: string;
  targetId?: string;
  summary: string;
  trackId?: string;
  userId: string;
  userName: string;
  userRole: Role;
  createdAt: string;
}

/* ===================== الإعدادات ===================== */

export interface Settings {
  orgName: string;
  orgNameEn: string;
  licenseNo: string;
  tagline: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  paymentMethods: string[];
  defaultCurrency: FinCurrency;
  methodAccounts?: Record<string, string>;
  cutoffDate?: string;
  financeEnabled?: boolean;
  /** دقائق الخمول قبل تسجيل الخروج التلقائي (افتراضيا 5 دقائق) */
  idleMinutes?: number;
  /** قالب رسالة إرسال التقرير الدوري للداعم عبر واتساب */
  donorReportTemplate?: string;
  /** قالب تذكير السداد أو العهد */
  reminderText?: string;
}
