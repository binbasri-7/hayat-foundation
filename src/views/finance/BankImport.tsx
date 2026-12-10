import { useMemo, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../lib/auth';
import { can } from '../../lib/roles';
import { useSettings } from '../../lib/hooks';
import { ACC, cutoffOf, hashKey, makeEntry, simpleLines } from '../../lib/finance';
import { actor, reserveNumbers, writeEntries } from '../../lib/finApi';
import { notify } from '../../lib/api';
import { CURRENCY_LABEL, fmtDate, normalize, num, toISO } from '../../lib/format';
import type { FinCurrency, FinEntry } from '../../lib/types';
import { Badge, Button, Card, Empty, Field, Select, Table, Td, errorText, toast } from '../../ui';
import { AccountPicker, CurrencySelect } from './common';
import type { useFinAccounts } from '../../lib/finHooks';

type Accs = ReturnType<typeof useFinAccounts>;

export const TEMPLATE_HEADERS = [
  'التاريخ',
  'المرجع',
  'البيان',
  'سحب (مدين)',
  'إيداع (دائن)',
  'الرصيد',
  'العملة',
  'المصرف',
  'الحساب المقابل',
  'الشخص',
  'ملاحظات',
];

export function buildAIPrompt(accounts: { number: string; name: string }[]) {
  const list = accounts.map((a) => `${a.number} = ${a.name}`).join('\n');
  return `أنت محاسب مساعد لمؤسسة حياة للتنمية والتعليم (مؤسسة غير ربحية). مرفق لك:
1) ملف Excel "قالب استيراد كشف الحساب".
2) كشف حساب مصرفي (PDF أو صورة) الخاص بالصندوق الرئيسي للمؤسسة.

المطلوب: عبئ ورقة "الكشف" في القالب بكل عمليات كشف الحساب بنفس الترتيب دون حذف أو دمج أي عملية:
- التاريخ: بصيغة YYYY-MM-DD.
- المرجع: رقم العملية المرجعي في الكشف لمنع التكرار.
- البيان: وصف العملية باختصار واضح.
- سحب (مدين): المبلغ الصادر من الحساب. إيداع (دائن): المبلغ الوارد للمؤسسة.
- الرصيد: الرصيد بعد العملية للتحقق من التسلسل.
- العملة: YER أو SAR أو USD.
- المصرف: الصندوق الرئيسي.
- الحساب المقابل: رقم حساب واحد من القائمة أدناه (منح غير مقيدة 4110001، منح مقيدة للمسارات 4110002، مصروفات المسارات 3220001..3220007، مرتبات 311001، إيجارات 312005، مصاريف المؤسسة 311021، مصارفة عملة 12510003). إن لم تتأكد اتركه فارغا.
- الشخص: اسم الداعم في الإيداع أو المستفيد/المورد في السحب.

قائمة الحسابات المتاحة:
${list}`;
}

type Status = 'new' | 'exists' | 'match' | 'archive' | 'invalid' | 'check';
const STATUS_LABEL: Record<Status, string> = {
  new: 'جديد',
  exists: 'مستورد سابقا',
  match: 'مسجل مسبقا',
  archive: 'ضمن فترة الأرشيف',
  invalid: 'غير صالح',
  check: 'يحتاج مراجعة',
};

interface Row {
  i: number;
  id: string;
  date: string;
  ref: string;
  desc: string;
  person: string;
  notes: string;
  amount: number;
  dir: 'in' | 'out';
  currency: FinCurrency;
  bank: string;
  counter: string;
  status: Status;
  reason?: string;
  include: boolean;
}

function parseCurrency(v: unknown): FinCurrency | null {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return null;
  if (s.includes('SAR') || s.includes('ر.س') || s.includes('سعود')) return 'SAR';
  if (s.includes('YER') || s.includes('ر.ي') || s.includes('يمن')) return 'YER';
  if (s.includes('USD') || s.includes('$') || s.includes('دولار')) return 'USD';
  return null;
}

function parseDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(+v)) return toISO(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return toISO(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

const toNum = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[,\s٬]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
  return isFinite(n) ? Math.abs(n) : 0;
};

export async function downloadTemplate(accounts: Accs) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] } as any;
  const ws = XLSX.utils.aoa_to_sheet([
    TEMPLATE_HEADERS,
    ['2026-11-20', 'REF-EXAMPLE-1', 'مثال: منحة دعم لحلقات مركز الرحمة', '', 5000, 5000, 'SAR', 'الصندوق الرئيسي', ACC.grantsRestricted, 'مؤسسة داعمة', 'احذف سطر المثال'],
  ]);
  ws['!cols'] = [12, 22, 44, 12, 12, 12, 8, 14, 14, 22, 20].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws, 'الكشف');
  const accs = XLSX.utils.aoa_to_sheet([
    ['رقم الحساب', 'اسم الحساب'],
    ...accounts.leaves.filter((a) => a.active).map((a) => [a.number, a.name]),
  ]);
  accs['!cols'] = [{ wch: 14 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, accs, 'الحسابات');
  XLSX.writeFile(wb, 'قالب_استيراد_كشف_حساب_مؤسسة_حياة.xlsx');
}

export default function BankImport({ accounts }: { accounts: Accs }) {
  const { profile } = useAuth();
  const settings = useSettings();
  const cutoff = cutoffOf(settings);
  const canImport = can.postEntries(profile) || profile?.role === 'ai_agent';

  const [bank, setBank] = useState<string>(ACC.mainBox);
  const [stmtCur, setStmtCur] = useState<FinCurrency>('SAR');
  const [showPrompt, setShowPrompt] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);

  const prompt = useMemo(() => buildAIPrompt(accounts.leaves.filter((a) => a.active)), [accounts.leaves]);

  const onFile = async (file: File) => {
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      const hIdx = aoa.findIndex((r) => r.some((c) => String(c).includes('التاريخ')));
      if (hIdx < 0) throw new Error('لم يُعثر على صف العناوين في الملف.');
      const headers = aoa[hIdx].map((c) => String(c).trim());
      const col = (sub: string) => headers.findIndex((h) => h.includes(sub));
      const cDate = col('التاريخ');
      const cRef = col('المرجع');
      const cDesc = col('البيان');
      const cOut = col('سحب');
      const cIn = col('إيداع');
      const cCur = col('العملة');
      const cCounter = col('المقابل');
      const cPerson = col('الشخص');
      const cNotes = col('ملاحظات');

      const dataRows = aoa.slice(hIdx + 1).filter((r) => r.some((x) => String(x).trim() !== ''));
      const minDate = dataRows.map((r) => parseDate(r[cDate])).filter(Boolean).sort()[0] || '9999-01-01';
      const existingSnap = await getDocs(query(collection(db, 'fin_entries'), where('date', '>=', minDate)));
      const existingIds = new Set(existingSnap.docs.map((d) => d.id));
      const existingList = existingSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FinEntry, 'id'>) }));

      const parsed: Row[] = dataRows
        .filter((r) => !String(r[cRef] || '').includes('REF-EXAMPLE'))
        .map((r, idx) => {
          const date = parseDate(r[cDate]) || '';
          const ref = String(r[cRef] ?? '').trim();
          const desc = String(r[cDesc] ?? '').trim();
          const outAmt = cOut >= 0 ? toNum(r[cOut]) : 0;
          const inAmt = cIn >= 0 ? toNum(r[cIn]) : 0;
          const amount = inAmt || outAmt;
          const dir: 'in' | 'out' = inAmt > 0 ? 'in' : 'out';
          const currency = parseCurrency(cCur >= 0 ? r[cCur] : '') || stmtCur;
          const rawCounter = cCounter >= 0 ? String(r[cCounter] ?? '').trim().split(/\s+/)[0] : '';
          const counter = accounts.map.has(rawCounter) ? rawCounter : '';
          const person = cPerson >= 0 ? String(r[cPerson] ?? '').trim() : '';
          const notes = cNotes >= 0 ? String(r[cNotes] ?? '').trim() : '';
          const id = `bank_${bank}_${currency}_${dir}_${ref ? hashKey(ref) : hashKey(date + amount + desc + idx)}`;

          let status: Status = 'new';
          if (!date || !(amount > 0) || (inAmt > 0 && outAmt > 0)) status = 'invalid';
          else if (existingIds.has(id)) status = 'exists';
          else if (date <= cutoff) status = 'archive';
          else {
            const dup = existingList.find(
              (e) =>
                e.cashAccount === bank &&
                e.currency === currency &&
                Math.abs(e.amount - amount) < 0.01 &&
                e.type === (dir === 'in' ? 'receipt' : 'payment') &&
                Math.abs(new Date(e.date).getTime() - new Date(date).getTime()) <= 3 * 86400000
            );
            if (dup) status = 'match';
          }

          return {
            i: idx + 1,
            id,
            date,
            ref,
            desc,
            person,
            notes,
            amount,
            dir,
            currency,
            bank,
            counter,
            status,
            include: status === 'new',
          };
        });

      setFileName(file.name);
      setRows(parsed);
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (!rows || !profile) return;
    const selected = rows.filter((r) => r.include && r.date && r.amount > 0);
    if (!selected.length) return toast('لا توجد أسطر محددة للاستيراد', true);
    setBusy(true);
    try {
      const { by, agent } = actor(profile);
      const postedReceipts = selected.filter((r) => !agent && r.counter && r.counter !== ACC.exchange && r.dir === 'in').length;
      const postedPayments = selected.filter((r) => !agent && r.counter && r.counter !== ACC.exchange && r.dir === 'out').length;
      const nums = !agent ? await reserveNumbers({ receipt: postedReceipts, payment: postedPayments, journal: 0 }) : null;
      let rNo = nums?.receipt || 1;
      let pNo = nums?.payment || 1;

      const items = selected.map((r) => {
        const counter = r.counter || ACC.suspense;
        const isDraft = agent || !r.counter || counter === ACC.suspense || counter === ACC.exchange;
        const type = r.dir === 'in' ? ('receipt' as const) : ('payment' as const);
        const number = !isDraft ? (r.dir === 'in' ? rNo++ : pNo++) : undefined;
        return {
          id: r.id,
          data: makeEntry({
            type,
            number,
            date: r.date,
            lines: simpleLines(r.dir, r.bank, counter, r.amount, r.currency, accounts.names, r.date, accounts.trackMap[counter]),
            cashAccount: r.bank,
            trackId: accounts.trackMap[counter],
            person: r.person || undefined,
            notes: [r.desc, r.notes].filter(Boolean).join(' — ') || undefined,
            ref: r.ref || undefined,
            source: 'bank',
            status: isDraft ? 'draft' : 'posted',
            by,
          }),
        };
      });

      const res = await writeEntries(items, new Set());
      await notify(
        { id: profile.id, name: profile.name },
        'finance',
        `استيراد كشف مصرف (${res.written} عملية)`,
        `الملف: ${fileName}`,
        { link: 'finance' }
      );
      toast(`تم استيراد ${res.written} عملية بنجاح`);
      setRows(null);
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="font-extrabold">استيراد كشوف الصندوق الرئيسي / المصرف من Excel</div>
        <p className="mt-1 text-sm text-muted">
          نزّل القالب الموحد، أو انسخ البرومت الجاهز لأي مساعد ذكاء اصطناعي ليحول كشف المصرف إلى القالب مع التصنيف التلقائي لحسابات المؤسسة والمسارات.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => downloadTemplate(accounts)}>1. تنزيل قالب Excel</Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              navigator.clipboard
                .writeText(prompt)
                .then(() => toast('تم نسخ البرومت'))
                .catch(() => setShowPrompt(true))
            }
          >
            2. نسخ برومت الذكاء الاصطناعي
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setShowPrompt((v) => !v)}>
            {showPrompt ? 'إخفاء البرومت' : 'عرض البرومت'}
          </Button>
        </div>
        {showPrompt && (
          <pre className="mt-3 max-h-56 overflow-auto rounded-lg bg-paper p-3 text-xs whitespace-pre-wrap">{prompt}</pre>
        )}

        {canImport && (
          <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-3">
            <Field label="الصندوق المستورد إليه">
              <Select value={bank} onChange={(e) => setBank(e.target.value)}>
                {accounts.cash.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="عملة الكشف الافتراضية">
              <CurrencySelect value={stmtCur} onChange={setStmtCur} />
            </Field>
            <Field label="3. اختر ملف Excel المعبأ">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
                className="block w-full text-sm"
              />
            </Field>
          </div>
        )}
      </Card>

      {rows && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
            <div className="font-extrabold">
              معاينة الملف: {fileName} ({rows.filter((r) => r.include).length} محدد للاستيراد من {rows.length})
            </div>
            {canImport && (
              <Button onClick={runImport} busy={busy}>استيراد المحدد الآن</Button>
            )}
          </div>
          {rows.length === 0 ? (
            <Empty>الملف فارغ.</Empty>
          ) : (
            <Table head={['', 'التاريخ', 'الاتجاه', 'المبلغ', 'البيان / الشخص', 'الحساب المقابل', 'الحالة']}>
              {rows.map((r, idx) => (
                <tr key={r.id}>
                  <Td>
                    <input
                      type="checkbox"
                      checked={r.include}
                      disabled={r.status === 'invalid' || r.status === 'exists'}
                      onChange={(e) => setRows(rows.map((x, j) => (j === idx ? { ...x, include: e.target.checked } : x)))}
                    />
                  </Td>
                  <Td className="whitespace-nowrap text-sm">{fmtDate(r.date)}</Td>
                  <Td>
                    <Badge tone={r.dir === 'in' ? 'green' : 'amber'}>{r.dir === 'in' ? 'إيداع وارد' : 'سحب صادر'}</Badge>
                  </Td>
                  <Td className="whitespace-nowrap font-bold">{num(r.amount)} {CURRENCY_LABEL[r.currency]}</Td>
                  <Td className="max-w-xs text-sm">
                    <div className="font-bold">{r.person || '—'}</div>
                    <div className="truncate text-xs text-muted">{normalize(r.desc) ? r.desc : ''}</div>
                  </Td>
                  <Td className="min-w-[13rem]">
                    <AccountPicker
                      value={r.counter}
                      onChange={(v) => setRows(rows.map((x, j) => (j === idx ? { ...x, counter: v } : x)))}
                      accounts={accounts.leaves}
                      placeholder="فارغ = مسودة قيد المراجعة"
                    />
                  </Td>
                  <Td>
                    <Badge tone={r.status === 'new' ? 'green' : r.status === 'invalid' ? 'red' : 'gray'}>
                      {STATUS_LABEL[r.status]}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
