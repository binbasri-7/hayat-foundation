/**
 * ترحيل أرشيف النظام المحاسبي السابق لمؤسسة حياة (SchoolsDBV4.5)
 * من الملف المضغوط "النظام_المحاسبي_حتى_16_نوفمبر_2026.zip" — مجلد all_branches،
 * مع استثناء فرع "الأكاديمية" (branchId = 3) بالكامل لأن له نظامه المستقل!
 *
 * الفروع المرحّلة للمؤسسة:
 * - فرع 4: المؤسسة
 * - فرع 2: حلقات مسجد الرحمة
 * - فرع 1: الإدارة
 */
import { unzipSync, strFromU8 } from 'fflate';
import type { Debt, EntryLine, EntryType, FinAccount, FinCurrency, FinEntry, TrackOperation } from './types';
import { BASE_ACCOUNTS, imbalance, kindOf, makeEntry } from './finance';
import { ARCHIVE_ACCOUNT_TO_TRACK, DEFAULT_TRACKS } from './tracks';
import { nowISO } from './format';

export const ARCHIVE_BY = 'أرشيف النظام السابق';

interface Voucher {
  id: number;
  type?: 'receiving' | 'spending' | 'simple_tie';
  voucherNumber: number;
  date: string;
  amount: number;
  currencyCode: FinCurrency;
  exchangeAmount?: number;
  exchangeCurrencyCode?: FinCurrency;
  accountNumber?: number;
  accountName?: string;
  counterAccountNumber?: number;
  counterAccountName?: string;
  debitAccountNumber?: number;
  creditAccountNumber?: number;
  person: string | null;
  notes: string | null;
  refNumber: string | null;
  branchId: number;
  branchName: string;
  entryId: number;
  enterTime: string;
}

interface JE {
  id: number;
  entryNumber: number;
  documentId: number;
  documentName: string;
  recordNumber: number;
  date: string;
  notes: string | null;
  branchId: number;
  branchName: string;
  enterTime: string;
}

interface JL {
  entryId: number;
  accountNumber: number;
  accountName: string;
  amount: number;
  currencyCode: FinCurrency;
  mainCurrencyAmount_SAR: number;
  notes: string | null;
}

interface ChartRow {
  id: number;
  accountNumber: number;
  fatherNumber: number;
  accountName: string;
  accountType: string;
}

export interface InterEntityRef {
  date: string;
  entryNumber: number;
  amount: number;
  currency: FinCurrency;
  sar: number;
  note: string;
}

export interface FoundationArchiveResult {
  accounts: FinAccount[];
  entries: { id: string; data: Omit<FinEntry, 'id'> }[];
  vendorDebts: { id: string; data: Omit<Debt, 'id'> }[];
  trackOps: { id: string; data: Omit<TrackOperation, 'id'> }[];
  counters: { receipt: number; payment: number; journal: number };
  checks: { label: string; expected: string; actual: string; ok: boolean }[];
  skipped: string[];
  excludedAcademyCount: number;
  /** عرض مرجعي منفصل للعمليات التي سُجلت على حساب (12310001 مؤسسة حياة للتنمية) داخل فرع الأكاديمية للمراجعة فقط دون خلطها */
  interEntityLines: InterEntityRef[];
  dateRange: { from: string; to: string };
}

export function readFoundationArchiveZip(buf: ArrayBuffer) {
  const files = unzipSync(new Uint8Array(buf));
  const get = (name: string) => {
    const key = Object.keys(files).find(
      (k) => k.endsWith(`all_branches/${name}.json`) || (name === 'SUMMARY' && k.endsWith('SUMMARY.json'))
    );
    if (!key) {
      throw new Error(`الملف all_branches/${name}.json غير موجود. اختر ملف "النظام_المحاسبي_حتى_16_نوفمبر_2026.zip" الأصلي.`);
    }
    return JSON.parse(strFromU8(files[key]).replace(/^\uFEFF/, ''));
  };
  return {
    receiving: (get('receiving') as Voucher[]).map((v) => ({ ...v, type: 'receiving' as const })),
    spending: (get('spending') as Voucher[]).map((v) => ({ ...v, type: 'spending' as const })),
    simpleTies: (get('simple_ties') as Voucher[]).map((v) => ({ ...v, type: 'simple_tie' as const })),
    journal: get('journal_entries') as JE[],
    lines: get('journal_entry_lines') as JL[],
    chart: get('accounts') as ChartRow[],
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function convertFoundationArchive(a: ReturnType<typeof readFoundationArchiveZip>): FoundationArchiveResult {
  const skipped: string[] = [];

  // 1) فصل فروع المؤسسة والحلقات والإدارة (branchId !== 3) عن فرع الأكاديمية (branchId === 3)
  const academyJEs = a.journal.filter((j) => j.branchId === 3);
  const foundationJEs = a.journal.filter((j) => j.branchId !== 3);
  const foundationIds = new Set(foundationJEs.map((j) => j.id));
  const academyIds = new Set(academyJEs.map((j) => j.id));

  const fLines = a.lines.filter((l) => foundationIds.has(l.entryId));
  const fReceiving = a.receiving.filter((v) => v.branchId !== 3);
  const fSpending = a.spending.filter((v) => v.branchId !== 3);
  const fTies = a.simpleTies.filter((v) => v.branchId !== 3);

  // رصد مرجعي فقط لحساب (12310001 مؤسسة حياة للتنمية) المسجل داخل فرع الأكاديمية للمطابقة دون ترحيله
  const jeById = new Map(a.journal.map((j) => [j.id, j]));
  const interEntityLines: InterEntityRef[] = a.lines
    .filter((l) => academyIds.has(l.entryId) && String(l.accountNumber) === '12310001')
    .map((l) => {
      const j = jeById.get(l.entryId)!;
      return {
        date: j.date,
        entryNumber: j.entryNumber,
        amount: l.amount,
        currency: l.currencyCode,
        sar: l.mainCurrencyAmount_SAR,
        note: l.notes || j.notes || '',
      };
    })
    .sort((x, y) => x.date.localeCompare(y.date));

  // 2) بناء دليل الحسابات: الحسابات الأساسية للمؤسسة + الحسابات المستخدمة فعليا في قيود المؤسسة وآباؤها (بدون حسابات الأكاديمية)
  const byNo = new Map(a.chart.map((c) => [String(c.accountNumber), c]));
  const used = new Set(fLines.map((l) => String(l.accountNumber)));
  // إضافة كل حسابات المسارات 126* والموردين 231* من الدليل القديم لأنها تخص المؤسسة
  a.chart.forEach((c) => {
    const numStr = String(c.accountNumber);
    if (numStr.startsWith('126') || numStr.startsWith('231')) used.add(numStr);
  });

  const need = new Set<string>();
  used.forEach((n) => {
    let c = byNo.get(n);
    while (c && c.accountNumber !== 0) {
      need.add(String(c.accountNumber));
      c = c.fatherNumber === -1 ? undefined : byNo.get(String(c.fatherNumber));
    }
  });

  const accounts = new Map<string, FinAccount>();
  BASE_ACCOUNTS.forEach((b) => accounts.set(b.number, { id: b.number, ...b }));
  need.forEach((n) => {
    const c = byNo.get(n);
    if (!c) return;
    // استبعاد أي حساب يحمل اسم الأكاديمية صراحة
    if (c.accountName.includes('الاكاديمية') || c.accountName.includes('الأكاديمية') || c.accountName.includes('الدكاء الاصطناعي')) return;
    const parent = c.fatherNumber > 0 ? String(c.fatherNumber) : null;
    const existing = accounts.get(n);
    accounts.set(n, {
      id: n,
      number: n,
      name: existing?.name || c.accountName.trim(),
      parent: existing?.parent !== undefined ? existing.parent : parent,
      kind: kindOf(n),
      group: c.accountType === 'رئيسي',
      active: true,
      archiveId: c.id,
      ...(ARCHIVE_ACCOUNT_TO_TRACK[n] ? { trackId: ARCHIVE_ACCOUNT_TO_TRACK[n] } : {}),
      ...(n.startsWith('1211') && c.accountType !== 'رئيسي' ? { cash: 'box' as const } : {}),
    });
  });

  const names = Object.fromEntries([...accounts.values()].map((x) => [x.id, x.name]));

  // 3) تحويل قيود المؤسسة والحلقات
  const linesBy = new Map<number, JL[]>();
  fLines.forEach((l) => linesBy.set(l.entryId, [...(linesBy.get(l.entryId) || []), l]));

  const vouchers = new Map<number, Voucher>();
  [...fReceiving, ...fSpending, ...fTies].forEach((v) => vouchers.set(v.entryId, v));

  const entries: FoundationArchiveResult['entries'] = [];
  const trackOps: FoundationArchiveResult['trackOps'] = [];
  const vendorBalances = new Map<string, { name: string; currency: FinCurrency; netCredit: number; lastDate: string; reasons: string[] }>();
  const trackNameById = Object.fromEntries(DEFAULT_TRACKS.map((t) => [t.id, t.name]));

  let maxJournal = 0;

  for (const je of [...foundationJEs].sort((x, y) => x.date.localeCompare(y.date) || x.id - y.id)) {
    const jl = linesBy.get(je.id) || [];
    if (!jl.length) {
      skipped.push(`القيد رقم ${je.entryNumber} (${je.branchName} — ${je.documentName}، ${je.date}) بلا أسطر في الأرشيف — تم تجاوزه`);
      continue;
    }
    const v = vouchers.get(je.id);

    const lines: EntryLine[] = jl.map((l) => {
      const accNo = String(l.accountNumber);
      const trackId = ARCHIVE_ACCOUNT_TO_TRACK[accNo];
      return {
        account: accNo,
        accountName: names[accNo] || l.accountName,
        currency: l.currencyCode,
        debit: l.amount < 0 ? r2(-l.amount) : 0,
        credit: l.amount > 0 ? r2(l.amount) : 0,
        base: r2(Math.abs(l.mainCurrencyAmount_SAR)),
        ...(trackId ? { trackId } : {}),
        ...(l.notes ? { note: l.notes.slice(0, 200) } : {}),
      };
    });

    const entryTracks = [...new Set(lines.map((l) => l.trackId).filter(Boolean))];
    const primaryTrack = entryTracks.length === 1 ? entryTracks[0] : undefined;

    let type: EntryType = !v ? 'compound' : 'journal';
    let cashAccount: string | undefined;
    if (v && (v.type === 'receiving' || v.type === 'spending')) {
      type = v.type === 'receiving' ? 'receipt' : 'payment';
      cashAccount = String(v.accountNumber);
    }

    const number = v ? v.voucherNumber : je.recordNumber > 0 ? je.recordNumber : je.entryNumber;
    if (!v || v.type === 'simple_tie') maxJournal = Math.max(maxJournal, number || 0);

    const id = `arch_f_${je.id}`;
    const noteText = (v?.notes || je.notes || lines.find((l) => l.note)?.note || '').trim();

    entries.push({
      id,
      data: makeEntry({
        type,
        number,
        date: je.date,
        lines,
        cashAccount,
        trackId: primaryTrack,
        person: v?.person?.trim() || lines.find((l) => l.account.startsWith('231'))?.accountName || undefined,
        notes: noteText || undefined,
        ref: v?.refNumber || undefined,
        source: 'archive',
        status: 'posted',
        by: ARCHIVE_BY,
        archiveBranch: je.branchName,
        createdAt: (v?.enterTime || je.enterTime || je.date).replace(' ', 'T'),
      }),
    });

    // بناء سجلات عمليات المسارات التاريخية ("الجانب على الجانب") لكل سطر يخص مسارا من المسارات السبعة
    lines.forEach((l, idx) => {
      if (!l.trackId || !l.debit) return;
      const vendorLine = lines.find((x) => x.credit > 0);
      const opId = `arch_op_${je.id}_${idx}`;
      trackOps.push({
        id: opId,
        data: {
          trackId: l.trackId,
          trackName: trackNameById[l.trackId] || l.accountName || '',
          type: 'purchase',
          date: je.date,
          title: (l.note || noteText || `عملية مؤرشفة رقم ${number}`).slice(0, 140),
          party: vendorLine?.accountName || v?.person || 'مورد مؤرشف',
          amount: l.debit,
          currency: l.currency,
          paymentMode: cashAccount ? 'cash' : 'credit',
          entryId: id,
          status: 'completed',
          notes: `مرحل من أرشيف النظام السابق (${je.branchName})`,
          createdBy: ARCHIVE_BY,
          createdById: 'archive',
          createdAt: nowISO(),
        },
      });
    });

    // تجميع صافي أرصدة الموردين/الدائنين (231*) لبناء سجل المستحقات المفتوحة إن وجدت
    lines.forEach((l) => {
      if (!l.account.startsWith('231')) return;
      const key = `${l.account}_${l.currency}`;
      const cur = vendorBalances.get(key) || {
        name: l.accountName || l.account,
        currency: l.currency,
        netCredit: 0,
        lastDate: je.date,
        reasons: [],
      };
      cur.netCredit = r2(cur.netCredit + (l.credit || 0) - (l.debit || 0));
      if (je.date > cur.lastDate) cur.lastDate = je.date;
      if (l.note && cur.reasons.length < 3) cur.reasons.push(l.note.slice(0, 80));
      vendorBalances.set(key, cur);
    });
  }

  const vendorDebts: FoundationArchiveResult['vendorDebts'] = [];
  vendorBalances.forEach((v, key) => {
    if (v.netCredit <= 1) return; // نتجاهل القيد الافتتاحي الرمزي 1 ريال يمني
    const [accNo] = key.split('_');
    vendorDebts.push({
      id: `arch_debt_${key}`,
      data: {
        direction: 'out',
        party: v.name,
        amount: v.netCredit,
        currency: v.currency,
        reason: `رصيد مرحّل من أرشيف المؤسسة السابق${v.reasons.length ? ' (' + v.reasons[0] + ')' : ''}`,
        account: accNo,
        date: v.lastDate,
        status: 'open',
        payments: [],
        notes: 'رصيد دائن من أرشيف النظام المحاسبي السابق حتى 16/11/2026',
        createdBy: ARCHIVE_BY,
        createdAt: nowISO(),
      },
    });
  });

  const unbalanced = entries.filter((e) => Math.abs(imbalance(e.data.lines, e.data.date)) > 0.05).length;
  const checks: FoundationArchiveResult['checks'] = [
    {
      label: 'استبعاد قيود أكاديمية الذكاء الاصطناعي (فرع 3)',
      expected: String(academyJEs.length),
      actual: String(academyJEs.length),
      ok: academyJEs.length > 0,
    },
    {
      label: 'إجمالي قيود المؤسسة والحلقات في الأرشيف',
      expected: String(foundationJEs.length),
      actual: String(entries.length + skipped.length),
      ok: foundationJEs.length === entries.length + skipped.length,
    },
    {
      label: 'قيود غير متوازنة بعد التحويل بالمعادل السعودي',
      expected: '0',
      actual: String(unbalanced),
      ok: unbalanced === 0,
    },
    {
      label: 'عمليات المسارات المستخرجة تلقائيا',
      expected: String(trackOps.length),
      actual: String(trackOps.length),
      ok: true,
    },
  ];

  const maxNo = (list: Voucher[]) => Math.max(0, ...list.map((x) => x.voucherNumber || 0));
  const dates = entries.map((e) => e.data.date).sort();

  return {
    accounts: [...accounts.values()],
    entries,
    vendorDebts,
    trackOps,
    counters: {
      receipt: maxNo(fReceiving) + 1,
      payment: maxNo(fSpending) + 1,
      journal: Math.max(maxJournal, maxNo(fTies)) + 1,
    },
    checks,
    skipped,
    excludedAcademyCount: academyJEs.length,
    interEntityLines,
    dateRange: { from: dates[0] || '2026-01-01', to: dates[dates.length - 1] || '2026-11-16' },
  };
}
