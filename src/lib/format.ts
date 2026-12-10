import type { DonorKind, DonorTier, FinCurrency, Mark, ProgramKind, ProgramStatus, ReportFreq, TrackOpType } from './types';
import { nameOf, symbolOf } from './currency';

export const CURRENCY_LABEL: Record<FinCurrency, string> = new Proxy({} as Record<string, string>, { get: (_, k) => symbolOf(String(k)) });
export const CURRENCY_NAME: Record<FinCurrency, string> = new Proxy({} as Record<string, string>, { get: (_, k) => nameOf(String(k)) });

export const num = (n: number | undefined | null) =>
  (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

export const money = (n: number | undefined | null, c: FinCurrency) => `${num(n)} ${CURRENCY_LABEL[c]}`;

export const today = () => toISO(new Date());

export function toISO(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fromISO(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export const WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function fmtDate(s?: string) {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function fmtDateTime(s?: string) {
  if (!s) return '';
  const d = fmtDate(s);
  const t = s.length >= 16 ? s.slice(11, 16) : '';
  return t ? `${d} ${t}` : d;
}

export const weekdayName = (s: string) => WEEKDAYS[fromISO(s).getDay()];

export function generateDates(start: string, count: number, weekdays: number[]) {
  if (!start || count < 1) return [];
  const days = weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6];
  const out: string[] = [];
  const d = fromISO(start);
  let guard = 0;
  while (out.length < count && guard < 2000) {
    if (days.includes(d.getDay())) out.push(toISO(d));
    d.setDate(d.getDate() + 1);
    guard++;
  }
  return out;
}

export const MARKS: { key: Mark; label: string; short: string }[] = [
  { key: 'P', label: 'حاضر', short: 'ح' },
  { key: 'A', label: 'غائب', short: 'غ' },
  { key: 'L', label: 'متأخر', short: 'م' },
  { key: 'E', label: 'بعذر', short: 'ع' },
];
export const MARK_LABEL: Record<Mark, string> = { P: 'حاضر', A: 'غائب', L: 'متأخر', E: 'عذر' };
export const MARK_SHORT: Record<Mark, string> = { P: 'ح', A: 'غ', L: 'م', E: 'ع' };

export const PROGRAM_STATUS_LABEL: Record<ProgramStatus, string> = {
  planned: 'مخطط',
  running: 'جارٍ التنفيذ',
  done: 'مكتمل',
  paused: 'متوقف مؤقتا',
};

export const PROGRAM_KIND_LABEL: Record<ProgramKind, string> = {
  circle: 'حلقة تعليمية / قرآنية',
  course: 'دورة / برنامج تأهيلي',
  forum: 'ملتقى / جلسة حوارية',
  sports: 'فريق / نشاط رياضي',
  campaign: 'حملة / مبادرة مجتمعية',
  project: 'مشروع خيري / استثماري',
  workshop: 'ورشة عمل',
};

export const TRACK_OP_LABEL: Record<TrackOpType, string> = {
  purchase: 'شراء / توريد لمسار',
  expense_req: 'طلب صرف / مصروف برنامج',
  donation: 'دعم مالي وارد',
  in_kind: 'دعم عيني / توزيع مستلزمات',
};

/* ===================== تصنيف قوة المانحين وجدولة التقارير ===================== */

export const DONOR_TIER_LABEL: Record<DonorTier, string> = {
  strategic: 'شريك استراتيجي (فئة أ)',
  major: 'داعم رئيسي (فئة ب)',
  regular: 'داعم منتظم (فئة ج)',
  seasonal: 'داعم موسمي / واعد (فئة د)',
};

export const DONOR_TIER_TONE: Record<DonorTier, 'green' | 'blue' | 'amber' | 'gray'> = {
  strategic: 'green',
  major: 'blue',
  regular: 'amber',
  seasonal: 'gray',
};

export const DONOR_KIND_LABEL: Record<DonorKind, string> = {
  foundation: 'مؤسسة مانحة',
  organization: 'منظمة / جمعية',
  company: 'شركة / قطاع خاص',
  individual: 'داعم فرد / رجل أعمال',
  government: 'جهة حكومية / رسمية',
  partner: 'شريك تنفيذي',
};

export const REPORT_FREQ_LABEL: Record<ReportFreq, string> = {
  monthly: 'شهري (كل شهر)',
  quarterly: 'ربع سنوي (كل 3 أشهر)',
  semiannual: 'نصف سنوي (كل 6 أشهر)',
  annual: 'سنوي (كل سنة)',
  none: 'بدون تذكير دوري',
};

export const REPORT_FREQ_MONTHS: Record<ReportFreq, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
  none: 0,
};

/** حساب موعد التقرير الدوري القادم بناء على التاريخ المرجعي ودورية الداعم */
export function nextReportDateFrom(baseDate: string, freq: ReportFreq): string {
  if (freq === 'none') return '';
  const months = REPORT_FREQ_MONTHS[freq] || 1;
  const d = fromISO(baseDate || today());
  d.setMonth(d.getMonth() + months);
  return toISO(d);
}

/** عدد الأيام المتبقية لموعد التقرير (سالب = متأخر) */
export function daysUntil(dateStr?: string): number | null {
  if (!dateStr) return null;
  const a = fromISO(today()).getTime();
  const b = fromISO(dateStr).getTime();
  return Math.round((b - a) / 86400000);
}

export const nowISO = () => new Date().toISOString();

export function normalize(s: string) {
  return (s || '')
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ْ]/g, '')
    .trim();
}

export function intlPhone(raw?: string) {
  let p = (raw || '').replace(/[^\d+]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!p) return '';
  if (p.startsWith('+')) return p.slice(1);
  if (p.startsWith('00')) return p.slice(2);
  if (/^7\d{8}$/.test(p)) return '967' + p;
  if (/^05\d{8}$/.test(p)) return '966' + p.slice(1);
  if (/^5\d{8}$/.test(p)) return '966' + p;
  if (/^(967|966)\d+$/.test(p)) return p;
  return p;
}

export const DEFAULT_DONOR_TEMPLATE =
  'السلام عليكم ورحمة الله وبركاته {الاسم}،\nتهديكم مؤسسة حياة للتنمية والتعليم أطيب التحايا، ونرفق لكم التقرير الدوري ({الفترة}) لمساهماتكم وأثر البرامج المنفذة بدعمكم الكريم.\nشاكرين شراكتكم المستدامة في بناء الإنسان والمجتمع.';

export const DEFAULT_REMINDER =
  'السلام عليكم ورحمة الله {الاسم}،\nنود تذكيركم بمبلغ {المبلغ} المستحق لمؤسسة حياة للتنمية والتعليم مقابل {المقابل}.\nولكم خالص التقدير.';

export function donorReportMessage(template: string | undefined, name: string, period: string) {
  return (template || DEFAULT_DONOR_TEMPLATE).replace(/\{الاسم\}/g, name).replace(/\{الفترة\}/g, period);
}

export function reminderMessage(template: string | undefined, name: string, amount: string, reason: string) {
  return (template || DEFAULT_REMINDER).replace(/\{الاسم\}/g, name).replace(/\{المبلغ\}/g, amount).replace(/\{المقابل\}/g, reason);
}

export function waLink(phone: string | undefined, text: string) {
  const p = intlPhone(phone);
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}
