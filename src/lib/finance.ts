import type {
  AccountKind,
  Balances,
  EntryLine,
  EntrySource,
  EntryType,
  FinAccount,
  FinCurrency,
  FinEntry,
  Settings,
  TrackKey,
} from './types';
import { nowISO } from './format';
import { BASE_CURRENCY, activeCurrencies, currencyOf, nameOf, toBase } from './currency';

/* ===================== ثوابت الحسابات المؤسسية (غير الربحية) ===================== */

export const ACC = {
  /** الصندوق الرئيسي الموحد للمؤسسة (تصب فيه جميع المسارات) */
  mainBox: '1211001',
  /** صندوق النثريات النقدي */
  pettyBox: '1211003',
  banksGroup: '1212',
  omqi: '12120001',
  mashqas: '12120002',
  exchange: '12510003',
  suspense: '12510004',
  debtsIn: '12310002',     // عهد وسلف وذمم مدينة لنا
  vendorsGroup: '231',     // الموردون
  debtsOut: '2310000',     // موردون وذمم دائنة علينا
  grantsUnrestricted: '4110001', // منح وتبرعات عامة (غير مقيدة)
  grantsRestricted: '4110002',   // منح وتبرعات مقيدة للمسارات والبرامج
  inKindRevenue: '4110003',      // إيرادات دعم عيني مستلم
  projectsRevenue: '4210008',    // عوائد مشاريع ومساهمات أنشطة
  generalExpense: '311021',      // مصاريف المؤسسة الإدارية والعمومية
  inKindExpense: '3220008',      // مصروفات توزيع الدعم العيني
} as const;

export const finCurrencies = (): FinCurrency[] => activeCurrencies();
export const BASE_KEY = 'BASE';

export const KIND_LABEL: Record<AccountKind, string> = {
  asset: 'أصول',
  liability: 'خصوم والتزامات',
  equity: 'صافي الأصول / حقوق المؤسسة',
  revenue: 'إيرادات ومنح ودعم',
  expense: 'مصروفات وبرامج',
};

export const TYPE_LABEL: Record<EntryType, string> = {
  receipt: 'سند قبض',
  payment: 'سند صرف',
  journal: 'قيد بسيط',
  compound: 'قيد مزدوج',
  transfer: 'تحويل',
  exchange: 'مصارفة',
  opening: 'قيد افتتاحي',
};

export const SOURCE_LABEL: Record<EntrySource, string> = {
  archive: 'الأرشيف السابق',
  manual: 'قيد يدوي',
  track_op: 'عملية مسار',
  donor: 'مساهمة داعم',
  debt: 'مورد / عهدة',
  bank: 'كشف مصرف',
  opening: 'افتتاحي',
};

export function kindOf(num: string): AccountKind {
  if (num.startsWith('1')) return 'asset';
  if (num.startsWith('21') || num.startsWith('25')) return 'equity';
  if (num.startsWith('2')) return 'liability';
  if (num.startsWith('3')) return 'expense';
  return 'revenue';
}

/** دليل الحسابات الأساسي لمؤسسة حياة للتنمية والتعليم (مؤسسة غير ربحية) */
export const BASE_ACCOUNTS: Omit<FinAccount, 'id'>[] = [
  // 1 الأصول
  { number: '1', name: 'الأصول', parent: null, kind: 'asset', group: true, active: true },
  { number: '11', name: 'الأصول الثابتة ونفقات التأسيس', parent: '1', kind: 'asset', group: true, active: true },
  { number: '114', name: 'الأثاث والتجهيزات', parent: '11', kind: 'asset', group: true, active: true },
  { number: '115', name: 'نفقات التأسيس', parent: '11', kind: 'asset', group: true, active: true },
  { number: '1151', name: 'مصاريف التأسيس', parent: '115', kind: 'asset', group: true, active: true },
  { number: '11510001', name: 'مصاريف تأسيس إنشائية', parent: '1151', kind: 'asset', group: false, active: true },
  { number: '12', name: 'الأصول المتداولة', parent: '1', kind: 'asset', group: true, active: true },
  { number: '121', name: 'الأموال الجاهزة', parent: '12', kind: 'asset', group: true, active: true },
  { number: '1211', name: 'صناديق المؤسسة', parent: '121', kind: 'asset', group: true, active: true },
  {
    number: ACC.mainBox,
    name: 'الصندوق الرئيسي للمؤسسة',
    parent: '1211',
    kind: 'asset',
    group: false,
    cash: 'box',
    active: true,
    note: 'الصندوق الرئيسي الموحد لمؤسسة حياة (تصب فيه موارد ومصروفات جميع المسارات)',
  },
  {
    number: ACC.pettyBox,
    name: 'صندوق النثريات (النقد)',
    parent: '1211',
    kind: 'asset',
    group: false,
    cash: 'box',
    active: true,
    note: 'النقد المتاح للمصروفات النثرية العاجلة',
  },
  { number: '123', name: 'المدينون والعهد', parent: '12', kind: 'asset', group: true, active: true },
  { number: '1231', name: 'عهد وسلف وذمم مدينة', parent: '123', kind: 'asset', group: true, active: true },
  { number: ACC.debtsIn, name: 'عهد وسلف وديون لنا', parent: '1231', kind: 'asset', group: false, active: true },
  { number: '125', name: 'حسابات مدينة أخرى', parent: '12', kind: 'asset', group: true, active: true },
  { number: '1251', name: 'حسابات وسيطة ومعلقة', parent: '125', kind: 'asset', group: true, active: true },
  { number: ACC.exchange, name: 'وسيط الصرافة (مركز العملات)', parent: '1251', kind: 'asset', group: false, active: true },
  { number: ACC.suspense, name: 'مبالغ معلقة قيد التثبيت', parent: '1251', kind: 'asset', group: false, active: true },
  // 126 حسابات المسارات (مراكز متابعة المسارات كما في الأرشيف + المسارات المستقلة)
  { number: '126', name: 'حسابات المسارات والبرامج', parent: '12', kind: 'asset', group: true, active: true },
  { number: '1260001', name: 'مركز الرحمة للتعليم المجتمعي (مسار الحلقات)', parent: '126', kind: 'asset', group: false, trackId: 'rahma', active: true },
  { number: '1260002', name: 'منتدى الفتية الشبابي الثقافي', parent: '126', kind: 'asset', group: false, trackId: 'fityah_forum', active: true },
  { number: '1260003', name: 'ملتقى الخويصة النسوي', parent: '126', kind: 'asset', group: false, trackId: 'khuwaisa', active: true },
  { number: '1260004', name: 'برنامج ليتفقهوا (معهد الكتاب المبين)', parent: '126', kind: 'asset', group: false, trackId: 'kitab', active: true },
  { number: '1260005', name: 'مسار الإدارة العامة لمؤسسة حياة', parent: '126', kind: 'asset', group: false, active: true },
  { number: '1260006', name: 'معهد الكتاب المبين', parent: '126', kind: 'asset', group: false, trackId: 'kitab', active: true },
  { number: '1260007', name: 'ملتقى الخويصة الرابع', parent: '126', kind: 'asset', group: false, trackId: 'khuwaisa', active: true },
  { number: '1260008', name: 'المبادرات العامة (حملة ربيع المحبين وغيرها)', parent: '126', kind: 'asset', group: false, trackId: 'initiatives', active: true },
  { number: '1260009', name: 'أكاديمية الفتية', parent: '126', kind: 'asset', group: false, trackId: 'fityah_academy', active: true },
  { number: '1260010', name: 'مدارس حياة الأهلية (قيد الدراسة)', parent: '126', kind: 'asset', group: false, trackId: 'schools', active: true },

  // 2 الخصوم وصافي الأصول
  { number: '2', name: 'الخصوم وصافي الأصول', parent: null, kind: 'liability', group: true, active: true },
  { number: '21', name: 'صافي الأصول والمال الوقفي/التأسيسي', parent: '2', kind: 'equity', group: true, active: true },
  { number: '211', name: 'رأس المال التأسيسي والفائض المرحل', parent: '21', kind: 'equity', group: true, active: true },
  { number: '2110001', name: 'مال التأسيس والفائض المتراكم', parent: '211', kind: 'equity', group: false, active: true },
  { number: '23', name: 'الدائنون والموردون', parent: '2', kind: 'liability', group: true, active: true },
  { number: '231', name: 'الموردون ومستحقات الغير', parent: '23', kind: 'liability', group: true, active: true },
  { number: ACC.debtsOut, name: 'موردون وذمم دائنة عامة', parent: '231', kind: 'liability', group: false, active: true },
  { number: '25', name: 'الحسابات الجارية للمؤسسين', parent: '2', kind: 'equity', group: true, active: true },
  { number: '252', name: 'جاري المؤسسين والإدارة', parent: '25', kind: 'equity', group: true, active: true },

  // 3 المصروفات وتكاليف البرامج
  { number: '3', name: 'المصروفات وتكاليف البرامج', parent: null, kind: 'expense', group: true, active: true },
  { number: '31', name: 'مصروفات إدارية وعمومية', parent: '3', kind: 'expense', group: true, active: true },
  { number: '311', name: 'مصروفات إدارية وتشغيلية', parent: '31', kind: 'expense', group: true, active: true },
  { number: '311001', name: 'مرتبات وأجور ومكافآت', parent: '311', kind: 'expense', group: false, active: true },
  { number: '311006', name: 'نقل وانتقالات', parent: '311', kind: 'expense', group: false, active: true },
  { number: '311008', name: 'ضيافات واستقبالات', parent: '311', kind: 'expense', group: false, active: true },
  { number: '311009', name: 'إعانات ومساعدات مجتمعية', parent: '311', kind: 'expense', group: false, active: true },
  { number: '311015', name: 'إعلام وتوثيق ومطبوعات', parent: '311', kind: 'expense', group: false, active: true },
  { number: ACC.generalExpense, name: 'مصاريف المؤسسة العامة', parent: '311', kind: 'expense', group: false, active: true },
  { number: '312', name: 'مصروفات عمومية ومرافق', parent: '31', kind: 'expense', group: true, active: true },
  { number: '312002', name: 'كهرباء ومياه', parent: '312', kind: 'expense', group: false, active: true },
  { number: '312003', name: 'قرطاسية ومطبوعات وأحبار', parent: '312', kind: 'expense', group: false, active: true },
  { number: '312004', name: 'اتصالات وإنترنت وموقع إلكتروني', parent: '312', kind: 'expense', group: false, active: true },
  { number: '312005', name: 'إيجارات مقرات وقاعات', parent: '312', kind: 'expense', group: false, active: true },
  { number: '312006', name: 'رسوم تراخيص واشتراكات رسمية', parent: '312', kind: 'expense', group: false, active: true },
  { number: '32', name: 'مصروفات البرامج والمسارات المعتمدة', parent: '3', kind: 'expense', group: true, active: true },
  { number: '322', name: 'مصروفات تشغيل المسارات', parent: '32', kind: 'expense', group: true, active: true },
  { number: '3220001', name: 'مصروفات برامج ملتقى الخويصة النسوي', parent: '322', kind: 'expense', group: false, trackId: 'khuwaisa', active: true },
  { number: '3220002', name: 'مصروفات برامج منتدى الفتية الشبابي', parent: '322', kind: 'expense', group: false, trackId: 'fityah_forum', active: true },
  { number: '3220003', name: 'مصروفات برامج أكاديمية الفتية', parent: '322', kind: 'expense', group: false, trackId: 'fityah_academy', active: true },
  { number: '3220004', name: 'مصروفات برامج معهد الكتاب المبين', parent: '322', kind: 'expense', group: false, trackId: 'kitab', active: true },
  { number: '3220005', name: 'مصروفات حلقات مركز الرحمة للتعليم المجتمعي', parent: '322', kind: 'expense', group: false, trackId: 'rahma', active: true },
  { number: '3220006', name: 'مصروفات تأسيس مدارس حياة الأهلية', parent: '322', kind: 'expense', group: false, trackId: 'schools', active: true },
  { number: '3220007', name: 'مصروفات المبادرات والحملات المجتمعية', parent: '322', kind: 'expense', group: false, trackId: 'initiatives', active: true },
  { number: ACC.inKindExpense, name: 'توزيعات الدعم العيني والحقائب والمستلزمات', parent: '322', kind: 'expense', group: false, active: true },

  // 4 الإيرادات والمنح والتبرعات
  { number: '4', name: 'الإيرادات والمنح والتبرعات', parent: null, kind: 'revenue', group: true, active: true },
  { number: '41', name: 'منح وتبرعات المانحين والشركاء', parent: '4', kind: 'revenue', group: true, active: true },
  { number: '411', name: 'إيرادات المنح والدعم', parent: '41', kind: 'revenue', group: true, active: true },
  { number: ACC.grantsUnrestricted, name: 'منح وتبرعات عامة (غير مقيدة)', parent: '411', kind: 'revenue', group: false, active: true },
  { number: ACC.grantsRestricted, name: 'منح وتبرعات مقيدة للمسارات والبرامج', parent: '411', kind: 'revenue', group: false, active: true },
  { number: ACC.inKindRevenue, name: 'دعم عيني مستلم (مقوّم)', parent: '411', kind: 'revenue', group: false, active: true },
  { number: '42', name: 'عوائد المشاريع والمساهمات الأخرى', parent: '4', kind: 'revenue', group: true, active: true },
  { number: '421', name: 'عوائد أنشطة ومشاريع الاستدامة', parent: '42', kind: 'revenue', group: true, active: true },
  { number: ACC.projectsRevenue, name: 'عوائد مشاريع ومساهمات البرامج', parent: '421', kind: 'revenue', group: false, active: true },
];

export const DEFAULT_METHOD_ACCOUNTS: Record<string, string> = {
  'نقدا': ACC.pettyBox,
  'نقد': ACC.pettyBox,
  'المشقاص': ACC.mainBox,
  'مصرف المشقاص': ACC.mainBox,
  'تحويل بنكي': ACC.mainBox,
  'الصندوق الرئيسي': ACC.mainBox,
};

export const DEFAULT_CUTOFF = '2026-11-16';
export const cutoffOf = (s: Settings) => s.cutoffDate || DEFAULT_CUTOFF;

export function cashAccountFor(method: string, s: Settings): string {
  const m = s.methodAccounts?.[method] || DEFAULT_METHOD_ACCOUNTS[method] || ACC.suspense;
  return m === ACC.mashqas || m === ACC.omqi ? ACC.mainBox : m;
}

export const isPendingCash = (account?: string) => !account || account === ACC.suspense;

/* ===================== بناء القيود ===================== */

const round = (n: number) => Math.round(n * 100) / 100;

export interface EntryDraft {
  id?: string;
  type: EntryType;
  number?: number;
  date: string;
  lines: EntryLine[];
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
  archiveSAR?: number;
  archiveBranch?: string;
  links?: FinEntry['links'];
  createdAt?: string;
}

export function makeEntry(d: EntryDraft): Omit<FinEntry, 'id'> {
  const lines = d.lines
    .filter((l) => round(l.debit) !== 0 || round(l.credit) !== 0)
    .map((l) => {
      const debit = round(l.debit || 0);
      const credit = round(l.credit || 0);
      const base = l.base !== undefined && l.base !== null ? round(Math.abs(l.base)) : toBase(debit || credit, l.currency, d.date);
      const out: EntryLine = { ...l, debit, credit, base, accountName: l.accountName || '' };
      if (out.note === undefined) delete out.note;
      if (out.trackId === undefined) delete out.trackId;
      return out;
    });
  const currencies = [...new Set(lines.map((l) => l.currency))];
  const cashLine = d.cashAccount ? lines.find((l) => l.account === d.cashAccount) : undefined;
  const main = cashLine || lines[0];
  const amount = cashLine
    ? cashLine.debit || cashLine.credit
    : lines.filter((l) => l.currency === main?.currency).reduce((s, l) => s + l.debit, 0);
  const out: Omit<FinEntry, 'id'> = {
    type: d.type,
    date: d.date,
    month: d.date.slice(0, 7),
    lines,
    accounts: [...new Set(lines.map((l) => l.account))],
    currencies,
    amount: round(amount),
    currency: (main?.currency || 'SAR') as FinCurrency,
    baseAmount: round(lines.filter((l) => l.debit).reduce((t, l) => t + (l.base || 0), 0)),
    source: d.source,
    status: d.status,
    by: d.by,
    createdAt: d.createdAt || nowISO(),
  };
  if (d.number !== undefined) out.number = d.number;
  if (d.cashAccount) out.cashAccount = d.cashAccount;
  if (d.trackId) out.trackId = d.trackId;
  if (d.donorId) out.donorId = d.donorId;
  if (d.restricted !== undefined) out.restricted = d.restricted;
  if (d.person) out.person = d.person;
  if (d.notes) out.notes = d.notes;
  if (d.ref) out.ref = d.ref;
  if (d.archiveSAR !== undefined) out.archiveSAR = d.archiveSAR;
  if (d.archiveBranch) out.archiveBranch = d.archiveBranch;
  if (d.links) out.links = d.links;
  return out;
}

export const lineBase = (l: EntryLine, date?: string) =>
  l.base !== undefined && l.base !== null ? Math.abs(l.base) : toBase(l.debit || l.credit, l.currency, date);

export function imbalance(lines: EntryLine[], date?: string): number {
  return round(lines.reduce((t, l) => t + (l.debit ? lineBase(l, date) : 0) - (l.credit ? lineBase(l, date) : 0), 0));
}

export const isBalanced = (lines: EntryLine[], date?: string) => Math.abs(imbalance(lines, date)) < 0.01;

export function isExchange(lines: EntryLine[], cashIds: Set<string>) {
  const cur = new Set(lines.filter((l) => cashIds.has(l.account)).map((l) => l.currency));
  return cur.size > 1;
}

export function simpleLines(
  kind: 'in' | 'out',
  cash: string,
  counter: string,
  amount: number,
  currency: FinCurrency,
  names: Record<string, string> = {},
  date?: string,
  trackId?: TrackKey
): EntryLine[] {
  const base = toBase(amount, currency, date);
  const a: EntryLine = { account: cash, accountName: names[cash] || '', currency, debit: 0, credit: 0, base };
  const b: EntryLine = {
    account: counter,
    accountName: names[counter] || '',
    currency: BASE_CURRENCY,
    debit: 0,
    credit: 0,
    base,
    ...(trackId ? { trackId } : {}),
  };
  if (kind === 'in') {
    a.debit = amount;
    b.credit = base;
  } else {
    b.debit = base;
    a.credit = amount;
  }
  return [a, b];
}

/* ===================== الأرصدة وتجميع المسارات ===================== */

export function applyEntries(base: Balances, entries: Pick<FinEntry, 'lines' | 'status' | 'date'>[]): Balances {
  const b: Balances = JSON.parse(JSON.stringify(base || {}));
  for (const e of entries) {
    if (e.status !== 'posted') continue;
    for (const l of e.lines) {
      const acc = (b[l.account] ||= {});
      acc[l.currency] = round((acc[l.currency] || 0) + (l.debit || 0) - (l.credit || 0));
      const lb = lineBase(l, e.date);
      acc[BASE_KEY] = round((acc[BASE_KEY] || 0) + (l.debit ? lb : -lb));
    }
  }
  return b;
}

export function baseOf(v: Record<string, number> | undefined, date?: string) {
  if (!v) return 0;
  if (v[BASE_KEY] !== undefined) return v[BASE_KEY];
  return round(Object.entries(v).reduce((t, [c, x]) => t + toBase(x, c, date), 0));
}

export function rollUp(bal: Balances, accounts: FinAccount[]): Balances {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out: Balances = {};
  Object.entries(bal).forEach(([id, cur]) => {
    let a: FinAccount | undefined = byId.get(id);
    let key: string | null = id;
    while (key) {
      const t = (out[key] ||= {});
      Object.entries(cur).forEach(([c, v]) => (t[c as FinCurrency] = round((t[c as FinCurrency] || 0) + (v || 0))));
      key = a?.parent || null;
      a = key ? byId.get(key) : undefined;
    }
  });
  return out;
}

export function natural(kind: AccountKind, v: number) {
  return kind === 'asset' || kind === 'expense' ? v : -v;
}

/** ملخص الحركة المالية لكل مسار (الدعم الوارد والمصروفات المنفذة بالمعادل السعودي) */
export function summarizeByTrack(entries: FinEntry[], accountTrackMap: Record<string, TrackKey>) {
  const out: Record<string, { supportSAR: number; spentSAR: number; netSAR: number; count: number }> = {};
  const ensure = (t: string) => (out[t] ||= { supportSAR: 0, spentSAR: 0, netSAR: 0, count: 0 });
  for (const e of entries) {
    if (e.status !== 'posted') continue;
    let touched = new Set<string>();
    for (const l of e.lines) {
      const tr = l.trackId || accountTrackMap[l.account] || e.trackId;
      if (!tr) continue;
      const k = kindOf(l.account);
      const b = lineBase(l, e.date);
      // دعم وارد للمسار (حساب إيراد دائن)
      if (k === 'revenue' && l.credit > 0) {
        ensure(tr).supportSAR = round(ensure(tr).supportSAR + b);
        touched.add(tr);
      }
      // مصروف على المسار (حساب مصروف مدين أو حساب المسار 126* مدين كما في الأرشيف)
      if ((k === 'expense' || l.account.startsWith('126')) && l.debit > 0) {
        ensure(tr).spentSAR = round(ensure(tr).spentSAR + b);
        touched.add(tr);
      }
    }
    touched.forEach((tr) => {
      ensure(tr).count++;
      ensure(tr).netSAR = round(ensure(tr).supportSAR - ensure(tr).spentSAR);
    });
  }
  return out;
}

export function prevMonth(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

export function monthName(m: string) {
  const names = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const [y, mo] = m.split('-').map(Number);
  return `${names[mo - 1]} ${y}`;
}

/* ===================== المبلغ كتابة ===================== */

const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]);
  if (r) {
    if (r < 20) parts.push(ONES[r]);
    else {
      const o = r % 10;
      const t = Math.floor(r / 10);
      parts.push(o ? `${ONES[o]} و${TENS[t]}` : TENS[t]);
    }
  }
  return parts.join(' و');
}

function scale(n: number, one: string, two: string, few: string, many: string) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${below1000(n)} ${few}`;
  return `${below1000(n)} ${many}`;
}

export function numberToWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'صفر';
  const parts: string[] = [];
  const billions = Math.floor(n / 1e9);
  const millions = Math.floor((n % 1e9) / 1e6);
  const thousands = Math.floor((n % 1e6) / 1e3);
  const rest = n % 1000;
  if (billions) parts.push(scale(billions, 'مليار', 'ملياران', 'مليارات', 'مليار'));
  if (millions) parts.push(scale(millions, 'مليون', 'مليونان', 'ملايين', 'مليون'));
  if (thousands) parts.push(scale(thousands, 'ألف', 'ألفان', 'آلاف', 'ألف'));
  if (rest) parts.push(below1000(rest));
  return parts.join(' و');
}

export function amountInWords(amount: number, currency: FinCurrency): string {
  const whole = Math.floor(Math.abs(amount));
  const frac = Math.round((Math.abs(amount) - whole) * 100);
  let s = `${numberToWords(whole)} ${nameOf(currency)}`;
  if (frac) s += ` و${numberToWords(frac)} ${currencyOf(currency)?.sub || 'جزء'}`;
  return `فقط ${s} لا غير`;
}

export function hashKey(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2654435761);
  }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 14);
}

export const accountLabel = (a?: Pick<FinAccount, 'number' | 'name'>) => (a ? `${a.number} - ${a.name}` : '');
