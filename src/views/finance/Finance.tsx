import { useMemo, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useTracks } from '../../lib/tracks';
import { can } from '../../lib/roles';
import { useSettings } from '../../lib/hooks';
import {
  useAccountEntries,
  useBalances,
  useDrafts,
  useFinAccounts,
  useFinMonths,
  useMonthEntries,
  useYearEntries,
} from '../../lib/finHooks';
import {
  BASE_KEY,
  KIND_LABEL,
  SOURCE_LABEL,
  TYPE_LABEL,
  baseOf,
  finCurrencies,
  kindOf,
  lineBase,
  monthName,
  natural,
  rollUp,
  summarizeByTrack,
} from '../../lib/finance';
import { ensureBaseAccounts, lockMonth, saveFinAccount, unlockMonth } from '../../lib/finApi';
import { CURRENCY_LABEL, fmtDate, normalize, num, today } from '../../lib/format';
import { exportExcel, exportPdf, type Report } from '../../lib/exporter';
import type { FinAccount, FinEntry } from '../../lib/types';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Table, Tabs, Td, cx, errorText, toast } from '../../ui';
import { AccountPicker, Amounts, FIRST_MONTH, MonthSelect, monthsBetween, thisMonth } from './common';
import EntryForm from './EntryForm';
import BankImport from './BankImport';
import Migration from './Migration';
import Debts from './Debts';
import Confirm from './Confirm';
import Statements from './Statements';
import BackupPanel from '../BackupPanel';

type Tab = 'summary' | 'confirm' | 'entries' | 'debts' | 'statement' | 'reports' | 'chart' | 'import' | 'months' | 'migration';

export default function Finance() {
  const { profile } = useAuth();
  const accounts = useFinAccounts();
  const drafts = useDrafts(!!profile);
  const [tab, setTab] = useState<Tab>('summary');

  const tabs: { key: Tab; label: string }[] = [
    { key: 'summary', label: 'الملخص والصندوق الرئيسي' },
    { key: 'confirm', label: `بانتظار التثبيت${drafts.data.length ? ` (${drafts.data.length})` : ''}` },
    { key: 'entries', label: 'السندات والقيود' },
    { key: 'debts', label: 'الموردون والعهد' },
    { key: 'statement', label: 'كشف حساب' },
    { key: 'reports', label: 'القوائم المالية' },
    { key: 'chart', label: 'دليل الحسابات' },
    { key: 'import', label: 'استيراد كشف مصرف' },
    { key: 'months', label: 'إقفال الأشهر' },
    ...(can.migrate(profile) ? [{ key: 'migration' as Tab, label: 'ترحيل الأرشيف' }] : []),
  ];

  const empty = !accounts.loading && accounts.list.length === 0;

  return (
    <>
      <PageHeader
        title="المالية والمحاسبة والحوكمة المالية"
        subtitle="الصندوق الرئيسي الموحد للمؤسسة، تفصيل المسارات السبعة، السندات، والقوائم غير الربحية بالمعادل السعودي."
      />
      {empty && tab !== 'migration' ? (
        <Card className="p-6">
          <p className="font-bold">لم يُهيأ دليل الحسابات للمؤسسة بعد.</p>
          <p className="mt-1 text-sm text-muted">
            {can.migrate(profile)
              ? 'يمكنك ترحيل أرشيف المؤسسة السابق (مع استبعاد الأكاديمية تلقائيا) أو إنشاء دليل الحسابات الأساسي للمؤسسة مباشرة.'
              : 'بانتظار تهيئة دليل الحسابات من قبل القيادة أو المسؤول المالي.'}
          </p>
          {(can.migrate(profile) || can.postEntries(profile)) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {can.migrate(profile) && <Button onClick={() => setTab('migration')}>ترحيل أرشيف المؤسسة السابق</Button>}
              {can.postEntries(profile) && (
                <Button
                  variant="outline"
                  onClick={() =>
                    ensureBaseAccounts(new Set()).then(
                      () => toast('تم إنشاء دليل الحسابات الأساسي للمؤسسة'),
                      (e) => toast(errorText(e), true)
                    )
                  }
                >
                  إنشاء دليل الحسابات الأساسي الآن
                </Button>
              )}
            </div>
          )}
        </Card>
      ) : (
        <>
          <Tabs value={tab} onChange={setTab} items={tabs} />
          {tab === 'summary' && <Summary accounts={accounts} />}
          {tab === 'confirm' && <Confirm accounts={accounts} drafts={drafts.data} />}
          {tab === 'entries' && <Entries accounts={accounts} />}
          {tab === 'debts' && <Debts accounts={accounts} />}
          {tab === 'statement' && <Statement accounts={accounts} />}
          {tab === 'reports' && <Statements accounts={accounts} />}
          {tab === 'chart' && <Chart accounts={accounts} />}
          {tab === 'import' && <BankImport accounts={accounts} />}
          {tab === 'months' && <Months />}
          {tab === 'migration' && <Migration />}
        </>
      )}
      {can.backup(profile) && tab === 'summary' && <BackupPanel className="mt-6" />}
    </>
  );
}

type Accs = ReturnType<typeof useFinAccounts>;
const isCashAcc = (id: string, map: Accs['map']) => !!map.get(id)?.cash;
type Money = Record<string, number>;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function periodTotals(entries: FinEntry[], map: Accs['map']) {
  const t = {
    inflow: {} as Money,
    outflow: {} as Money,
    revenue: {} as Money,
    expense: {} as Money,
    byAccount: {} as Record<string, Money>,
  };
  const add = (o: Money, c: string, v: number) => (o[c] = r2((o[c] || 0) + v));
  for (const e of entries) {
    if (e.status !== 'posted') continue;
    const internal =
      e.type === 'transfer' || e.type === 'exchange' || e.type === 'opening' || e.lines.every((l) => isCashAcc(l.account, map));
    for (const l of e.lines) {
      const k = kindOf(l.account);
      const b = lineBase(l, e.date);
      if (!internal && isCashAcc(l.account, map)) {
        if (l.debit) (add(t.inflow, l.currency, l.debit), add(t.inflow, BASE_KEY, b));
        if (l.credit) (add(t.outflow, l.currency, l.credit), add(t.outflow, BASE_KEY, b));
      }
      if (k === 'revenue' || k === 'expense') {
        const sign = (k === 'revenue') === !!l.credit ? 1 : -1;
        const target = k === 'revenue' ? t.revenue : t.expense;
        add(target, BASE_KEY, sign * b);
        const acc = (t.byAccount[l.account] ||= {});
        add(acc, BASE_KEY, sign * b);
        add(acc, l.currency, sign * (l.debit || l.credit));
      }
    }
  }
  return t;
}

/* ===================== 1) الملخص والصندوق الرئيسي وتوزيع المسارات ===================== */

function Summary({ accounts }: { accounts: Accs }) {
  const { profile } = useAuth();
  const settings = useSettings();
  const { all: tracks } = useTracks(profile);
  const [mode, setMode] = useState<'month' | 'year'>('year');
  const [month, setMonth] = useState(thisMonth());
  const [year, setYear] = useState(today().slice(0, 4));
  const [newBox, setNewBox] = useState(false);

  const monthQ = useMonthEntries(month, mode === 'month');
  const yearQ = useYearEntries(year, mode === 'year');
  const entries = mode === 'month' ? monthQ.data : yearQ.data;
  const { balances } = useBalances();

  const t = useMemo(() => periodTotals(entries, accounts.map), [entries, accounts.map]);
  const byTrack = useMemo(() => summarizeByTrack(entries, accounts.trackMap), [entries, accounts.trackMap]);
  const period = mode === 'month' ? monthName(month) : `سنة ${year}`;
  const surplus = r2((t.revenue[BASE_KEY] || 0) - (t.expense[BASE_KEY] || 0));

  const cashAccs = accounts.cash.filter(
    (a) => a.active || Object.values(balances[a.id] || {}).some((v) => Math.abs(v || 0) > 0.004)
  );
  const totalCashBase = r2(cashAccs.reduce((s, a) => s + baseOf(balances[a.id]), 0));

  const expReport = (fn: typeof exportPdf) => {
    const r: Report = {
      title: `الملخص المالي الموحد لمؤسسة حياة — ${period}`,
      info: [
        ['إجمالي أرصدة الصناديق الحالية (معادل)', `${num(totalCashBase)} ر.س`],
        ['العملة الأساسية', 'الريال السعودي (ر.س)'],
      ],
      headers: ['البند', 'المبلغ بالمعادل ر.س'],
      rows: [
        ['إجمالي المقبوضات النقدية للصندوق', t.inflow[BASE_KEY] || 0],
        ['إجمالي المدفوعات النقدية من الصندوق', t.outflow[BASE_KEY] || 0],
        ['إجمالي المنح والإيرادات المعتمدة', t.revenue[BASE_KEY] || 0],
        ['إجمالي المصروفات وتكاليف البرامج', t.expense[BASE_KEY] || 0],
        [surplus >= 0 ? 'صافي الفائض للفترة' : 'صافي العجز للفترة', surplus],
      ],
      filename: `الملخص_المالي_${period}`,
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  return (
    <div className="space-y-6">
      {/* الصندوق الرئيسي وصناديق المؤسسة */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <div>
            <div className="font-extrabold">الصندوق الرئيسي وصناديق المؤسسة (الأرصدة الفعلية الآن)</div>
            <div className="text-xs text-muted">
              تصب موارد ومصروفات جميع المسارات في الصندوق الرئيسي للمؤسسة · الإجمالي بالمعادل: <b>{num(totalCashBase)} ر.س</b>
            </div>
          </div>
          {can.postEntries(profile) && (
            <Button size="sm" variant="outline" onClick={() => setNewBox(true)}>إضافة صندوق فرعي</Button>
          )}
        </div>
        {cashAccs.length === 0 ? (
          <Empty>لا توجد صناديق معرفة بعد.</Empty>
        ) : (
          <Table head={['رقم الصندوق', 'اسم الصندوق', 'الأرصدة بالعملات الأصلية', 'المعادل بالريال السعودي']}>
            {cashAccs.map((a) => (
              <tr key={a.id}>
                <Td className="ltr text-right text-sm text-muted">{a.number}</Td>
                <Td>
                  <div className="font-extrabold">{a.name}</div>
                  {a.note && <div className="text-xs text-muted">{a.note}</div>}
                </Td>
                <Td><Amounts v={balances[a.id] || {}} /></Td>
                <Td className="ltr text-right font-extrabold text-brand-dark">{num(baseOf(balances[a.id]))} ر.س</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {/* فلتر الفترة وبطاقات الحركة */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setMode('month')}
              className={cx(
                'rounded-lg px-3 py-1.5 text-sm font-bold cursor-pointer',
                mode === 'month' ? 'bg-brand text-white' : 'bg-paper text-ink-2'
              )}
            >
              شهري
            </button>
            <button
              onClick={() => setMode('year')}
              className={cx(
                'rounded-lg px-3 py-1.5 text-sm font-bold cursor-pointer',
                mode === 'year' ? 'bg-brand text-white' : 'bg-paper text-ink-2'
              )}
            >
              سنوي
            </button>
            {mode === 'month' ? (
              <MonthSelect value={month} onChange={setMonth} />
            ) : (
              <Select value={year} onChange={(e) => setYear(e.target.value)} className="w-32">
                {['2026', '2025'].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </Select>
            )}
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => expReport(exportPdf)}>PDF</Button>
            <Button size="sm" variant="outline" onClick={() => expReport(exportExcel)}>Excel</Button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-paper p-3">
            <div className="text-xs font-bold text-muted">واردات الصندوق ({period})</div>
            <div className="mt-1 text-lg font-extrabold text-emerald-700">{num(t.inflow[BASE_KEY] || 0)} ر.س</div>
            <Amounts v={t.inflow} className="mt-1 text-xs text-muted" />
          </div>
          <div className="rounded-lg bg-paper p-3">
            <div className="text-xs font-bold text-muted">صادرات الصندوق ({period})</div>
            <div className="mt-1 text-lg font-extrabold text-amber-800">{num(t.outflow[BASE_KEY] || 0)} ر.س</div>
            <Amounts v={t.outflow} className="mt-1 text-xs text-muted" />
          </div>
          <div className="rounded-lg bg-paper p-3">
            <div className="text-xs font-bold text-muted">إجمالي المنح والإيرادات</div>
            <div className="mt-1 text-lg font-extrabold text-brand-dark">{num(t.revenue[BASE_KEY] || 0)} ر.س</div>
          </div>
          <div className="rounded-lg bg-paper p-3">
            <div className="text-xs font-bold text-muted">{surplus >= 0 ? 'فائض الأنشطة' : 'عجز الأنشطة'}</div>
            <div className={cx('mt-1 text-lg font-extrabold', surplus < 0 ? 'text-red-700' : 'text-brand-dark')}>
              {num(surplus)} ر.س
            </div>
            <div className="text-xs text-muted">المصروفات: {num(t.expense[BASE_KEY] || 0)} ر.س</div>
          </div>
        </div>
      </Card>

      {/* التوزيع المالي للمسارات السبعة داخل الصندوق الرئيسي */}
      <Card>
        <div className="border-b border-line p-4">
          <div className="font-extrabold">حركة المسارات الفرعية داخل الصندوق الرئيسي ({period})</div>
          <div className="text-xs text-muted">يوضح نصيب كل مسار من المنح المخصصة والمصروفات الفعلية المنفذة بالمعادل السعودي.</div>
        </div>
        <Table head={['المسار', 'رقم الحساب', 'الدعم الوارد ر.س', 'المصروفات والمشتريات ر.س', 'الصافي ر.س', 'العمليات']}>
          {tracks.map((tr) => {
            const s = byTrack[tr.id] || { supportSAR: 0, spentSAR: 0, netSAR: 0, count: 0 };
            return (
              <tr key={tr.id}>
                <Td className="font-bold">{tr.name}</Td>
                <Td className="ltr text-right text-xs text-muted">{tr.accountNumber}</Td>
                <Td className="ltr text-right text-emerald-700 font-bold">{num(s.supportSAR)}</Td>
                <Td className="ltr text-right text-amber-800 font-bold">{num(s.spentSAR)}</Td>
                <Td className={cx('ltr text-right font-extrabold', s.netSAR < 0 ? 'text-red-700' : 'text-brand-dark')}>
                  {num(s.netSAR)}
                </Td>
                <Td className="text-sm">{s.count}</Td>
              </tr>
            );
          })}
        </Table>
      </Card>

      {newBox && (
        <NewBoxModal
          existingNumbers={new Set(accounts.list.map((a) => a.number))}
          onClose={() => setNewBox(false)}
        />
      )}
    </div>
  );
}

function NewBoxModal({ existingNumbers, onClose }: { existingNumbers: Set<string>; onClose: () => void }) {
  const { profile } = useAuth();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return toast('اكتب اسم الصندوق', true);
    let n = 1211004;
    while (existingNumbers.has(String(n))) n++;
    setBusy(true);
    try {
      await saveFinAccount(
        {
          number: String(n),
          name: name.trim(),
          parent: '1211',
          kind: 'asset',
          group: false,
          cash: 'box',
          active: true,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
        profile!
      );
      toast(`تم إنشاء الصندوق برقم ${n}`);
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="إضافة صندوق جديد تحت صناديق المؤسسة"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ الصندوق</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="اسم الصندوق">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="وصف / رقم حساب بنكي (اختياري)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/* ===================== 2) السندات والقيود ===================== */

function Entries({ accounts }: { accounts: Accs }) {
  const { profile } = useAuth();
  const { all: tracks, byId: trackById } = useTracks(profile);
  const [month, setMonth] = useState(thisMonth());
  const [search, setSearch] = useState('');
  const [trackFilter, setTrackFilter] = useState('');
  const [open, setOpen] = useState<FinEntry | 'receipt' | 'payment' | 'journal' | null>(null);

  const monthQ = useMonthEntries(month);
  const canWrite = can.postEntries(profile) || profile?.role === 'ai_agent';

  const q = normalize(search);
  const list = useMemo(
    () =>
      [...monthQ.data]
        .filter(
          (e) =>
            (!trackFilter || e.trackId === trackFilter || e.lines.some((l) => (l.trackId || accounts.trackMap[l.account]) === trackFilter)) &&
            (!q ||
              normalize(e.person || '').includes(q) ||
              normalize(e.notes || '').includes(q) ||
              String(e.number || '').includes(q))
        )
        .sort((a, b) => b.date.localeCompare(a.date) || (b.number || 0) - (a.number || 0)),
    [monthQ.data, trackFilter, q, accounts.trackMap]
  );

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <div className="flex flex-1 flex-wrap gap-2">
            <MonthSelect value={month} onChange={setMonth} />
            <Select value={trackFilter} onChange={(e) => setTrackFilter(e.target.value)} className="sm:w-52">
              <option value="">كل المسارات</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
            <Input
              placeholder="بحث بالرقم أو الطرف أو البيان…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sm:max-w-xs"
            />
          </div>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setOpen('receipt')}>+ سند قبض</Button>
              <Button size="sm" variant="outline" onClick={() => setOpen('payment')}>+ سند صرف</Button>
              <Button size="sm" variant="outline" onClick={() => setOpen('journal')}>+ قيد يومية</Button>
            </div>
          )}
        </div>

        {list.length === 0 ? (
          <Empty>لا توجد قيود في هذا الشهر.</Empty>
        ) : (
          <Table head={['الرقم', 'التاريخ', 'النوع', 'الطرف / البيان', 'المسار', 'المبلغ', 'الحالة', '']}>
            {list.map((e) => {
              const trId = e.trackId || e.lines.map((l) => l.trackId || accounts.trackMap[l.account]).find(Boolean);
              return (
                <tr key={e.id}>
                  <Td className="ltr text-right font-bold">{e.number || '—'}</Td>
                  <Td className="whitespace-nowrap text-sm">{fmtDate(e.date)}</Td>
                  <Td><Badge>{TYPE_LABEL[e.type]}</Badge></Td>
                  <Td className="max-w-xs">
                    <div className="font-bold">{e.person || '—'}</div>
                    <div className="truncate text-xs text-muted">{e.notes}</div>
                  </Td>
                  <Td className="text-xs font-bold text-brand-dark">{(trId && trackById.get(trId)?.name) || 'عام'}</Td>
                  <Td className="whitespace-nowrap font-bold">
                    <span className="ltr">{num(e.amount)}</span> {CURRENCY_LABEL[e.currency]}
                  </Td>
                  <Td>
                    <Badge tone={e.status === 'posted' ? 'green' : 'amber'}>
                      {e.status === 'posted' ? 'معتمد' : 'بانتظار التثبيت'}
                    </Badge>
                    <div className="text-[11px] text-muted">{SOURCE_LABEL[e.source]}</div>
                  </Td>
                  <Td className="text-left">
                    <Button size="sm" variant="ghost" onClick={() => setOpen(e)}>فتح</Button>
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      {open && (
        <EntryForm
          entry={typeof open === 'string' ? null : open}
          initialMode={typeof open === 'string' ? open : 'receipt'}
          accounts={accounts}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/* ===================== 3) كشف حساب تفصيلي ===================== */

function Statement({ accounts }: { accounts: Accs }) {
  const settings = useSettings();
  const year = today().slice(0, 4);
  const [account, setAccount] = useState<string>('1211001');
  const [currency, setCurrency] = useState<string>('BASE');
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(today());
  const q = useAccountEntries(account);

  const acc = accounts.map.get(account);
  const rows = useMemo(() => {
    const sorted = q.data
      .filter((e) => e.status === 'posted' && e.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.number || 0) - (b.number || 0));
    let open = 0;
    const list: { entry: FinEntry; debit: number; credit: number; balance: number; note: string }[] = [];
    let running = 0;
    for (const e of sorted) {
      for (const l of e.lines) {
        if (l.account !== account) continue;
        if (currency !== 'BASE' && l.currency !== currency) continue;
        const d = currency === 'BASE' ? (l.debit ? lineBase(l, e.date) : 0) : l.debit;
        const c = currency === 'BASE' ? (l.credit ? lineBase(l, e.date) : 0) : l.credit;
        if (e.date < from) {
          open = r2(open + d - c);
          running = open;
        } else {
          running = r2(running + d - c);
          list.push({ entry: e, debit: d, credit: c, balance: running, note: l.note || e.notes || '' });
        }
      }
    }
    return { open, list, close: list.length ? list[list.length - 1].balance : open };
  }, [q.data, account, currency, from, to]);

  const curTxt = currency === 'BASE' ? 'المعادل ر.س' : CURRENCY_LABEL[currency];

  const exp = (fn: typeof exportPdf) => {
    if (!acc) return;
    const r: Report = {
      title: `كشف حساب — ${acc.number} ${acc.name}`,
      info: [
        ['العملة', curTxt],
        ['الفترة', `من ${fmtDate(from)} إلى ${fmtDate(to)}`],
        ['الرصيد الافتتاحي', num(rows.open)],
        ['الرصيد الختامي', num(rows.close)],
      ],
      headers: ['التاريخ', 'السند', 'الطرف / البيان', 'مدين', 'دائن', 'الرصيد الجاري'],
      rows: [
        [fmtDate(from), '—', 'رصيد أول المدة', rows.open > 0 ? rows.open : 0, rows.open < 0 ? -rows.open : 0, rows.open],
        ...rows.list.map((x) => [
          fmtDate(x.entry.date),
          `${TYPE_LABEL[x.entry.type]} ${x.entry.number || ''}`,
          `${x.entry.person ? x.entry.person + ' — ' : ''}${x.note}`,
          x.debit,
          x.credit,
          x.balance,
        ]),
      ],
      filename: `كشف_حساب_${acc.name}_${to}`,
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="الحساب">
            <AccountPicker value={account} onChange={setAccount} accounts={accounts.leaves} />
          </Field>
          <Field label="عرض الأرقام بـ">
            <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="BASE">المعادل بالريال السعودي (شامل)</option>
              {finCurrencies().map((c) => (
                <option key={c} value={c}>{c} ({CURRENCY_LABEL[c]}) فقط</option>
              ))}
            </Select>
          </Field>
          <Field label="من تاريخ">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="إلى تاريخ">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => exp(exportPdf)}>PDF</Button>
          <Button size="sm" variant="outline" onClick={() => exp(exportExcel)}>Excel</Button>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <div className="font-extrabold">{acc ? `${acc.number} - ${acc.name}` : 'اختر حسابا'}</div>
          <div className="text-sm">
            الرصيد الختامي: <b className="ltr">{num(rows.close)}</b> {curTxt}
          </div>
        </div>
        {rows.list.length === 0 ? (
          <Empty>لا توجد حركات معتمدة في هذه الفترة (رصيد أول المدة: {num(rows.open)} {curTxt}).</Empty>
        ) : (
          <Table head={['التاريخ', 'السند', 'البيان', 'مدين', 'دائن', 'الرصيد']}>
            <tr className="bg-paper/50">
              <Td>{fmtDate(from)}</Td>
              <Td>—</Td>
              <Td className="font-bold">رصيد أول المدة</Td>
              <Td className="ltr text-right">{rows.open > 0 ? num(rows.open) : ''}</Td>
              <Td className="ltr text-right">{rows.open < 0 ? num(-rows.open) : ''}</Td>
              <Td className="ltr text-right font-bold">{num(rows.open)}</Td>
            </tr>
            {rows.list.map((x, i) => (
              <tr key={x.entry.id + i}>
                <Td className="whitespace-nowrap text-sm">{fmtDate(x.entry.date)}</Td>
                <Td className="whitespace-nowrap text-xs">{TYPE_LABEL[x.entry.type]} {x.entry.number || ''}</Td>
                <Td className="max-w-md text-sm">
                  {x.entry.person && <b>{x.entry.person}: </b>}
                  {x.note}
                </Td>
                <Td className="ltr text-right text-emerald-700">{x.debit ? num(x.debit) : ''}</Td>
                <Td className="ltr text-right text-amber-800">{x.credit ? num(x.credit) : ''}</Td>
                <Td className="ltr text-right font-bold">{num(x.balance)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

/* ===================== 4) دليل الحسابات ===================== */

function Chart({ accounts }: { accounts: Accs }) {
  const { profile } = useAuth();
  const { balances } = useBalances();
  const rolled = useMemo(() => rollUp(balances, accounts.list), [balances, accounts.list]);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<FinAccount | 'new' | null>(null);
  const canWrite = can.postEntries(profile);

  const q = normalize(search);
  const list = accounts.list.filter((a) => !q || normalize(a.name).includes(q) || a.number.includes(q));

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <Input placeholder="ابحث برقم الحساب أو اسمه…" value={search} onChange={(e) => setSearch(e.target.value)} className="sm:max-w-xs" />
          {canWrite && <Button size="sm" onClick={() => setEdit('new')}>إضافة حساب</Button>}
        </div>
        <Table head={['رقم الحساب', 'اسم الحساب', 'التصنيف', 'النوع', 'الرصيد بالمعادل ر.س', '']}>
          {list.map((a) => {
            const val = natural(a.kind, baseOf(rolled[a.id]));
            return (
              <tr key={a.id} className={cx(a.group && 'bg-paper/50 font-bold')}>
                <Td className="ltr text-right">{a.number}</Td>
                <Td>{a.name}</Td>
                <Td className="text-sm">{KIND_LABEL[a.kind]}</Td>
                <Td className="text-xs">{a.group ? <Badge>رئيسي تجميعي</Badge> : a.cash ? <Badge tone="green">صندوق</Badge> : 'فرعي'}</Td>
                <Td className="ltr text-right font-bold">{Math.abs(val) > 0.004 ? num(val) : '—'}</Td>
                <Td className="text-left">
                  {canWrite && <Button size="sm" variant="ghost" onClick={() => setEdit(a)}>تعديل</Button>}
                </Td>
              </tr>
            );
          })}
        </Table>
      </Card>

      {edit && (
        <AccountFormModal
          account={edit === 'new' ? null : edit}
          groups={accounts.list.filter((a) => a.group)}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}

function AccountFormModal({
  account,
  groups,
  onClose,
}: {
  account: FinAccount | null;
  groups: FinAccount[];
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const { all: tracks } = useTracks(profile);
  const [f, setF] = useState({
    number: account?.number || '',
    name: account?.name || '',
    parent: account?.parent || '311',
    group: account?.group || false,
    cash: account?.cash || undefined,
    trackId: account?.trackId || '',
    active: account?.active ?? true,
    note: account?.note || '',
  });
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const numStr = f.number.trim();
    if (!/^\d+$/.test(numStr) || !f.name.trim()) return toast('اكتب رقم الحساب بالأرقام واسمه', true);
    setBusy(true);
    try {
      await saveFinAccount(
        {
          number: numStr,
          name: f.name.trim(),
          parent: f.parent || null,
          kind: kindOf(numStr),
          group: f.group,
          ...(f.cash ? { cash: f.cash } : {}),
          ...(f.trackId ? { trackId: f.trackId } : {}),
          active: f.active,
          ...(f.note.trim() ? { note: f.note.trim() } : {}),
        },
        profile!
      );
      toast('تم حفظ الحساب');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={account ? `تعديل حساب ${account.number}` : 'إضافة حساب جديد'}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="رقم الحساب">
          <Input className="ltr" value={f.number} disabled={!!account} onChange={(e) => setF({ ...f, number: e.target.value })} />
        </Field>
        <Field label="اسم الحساب">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="الحساب الأب">
          <Select value={f.parent || ''} onChange={(e) => setF({ ...f, parent: e.target.value })}>
            <option value="">— جذر رئيسي —</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.number} - {g.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="نوع الحساب">
          <Select value={f.group ? '1' : '0'} onChange={(e) => setF({ ...f, group: e.target.value === '1' })}>
            <option value="0">فرعي يقبل القيود</option>
            <option value="1">رئيسي تجميعي</option>
          </Select>
        </Field>
        <Field label="ربط بمسار (اختياري)">
          <Select value={f.trackId} onChange={(e) => setF({ ...f, trackId: e.target.value })}>
            <option value="">— غير مرتبط بمسار —</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحالة">
          <Select value={f.active ? '1' : '0'} onChange={(e) => setF({ ...f, active: e.target.value === '1' })}>
            <option value="1">فعال</option>
            <option value="0">موقوف</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

/* ===================== 5) إقفال الأشهر ===================== */

function Months() {
  const { profile } = useAuth();
  const months = useFinMonths();
  const list = monthsBetween(FIRST_MONTH, thisMonth()).reverse();
  const [busy, setBusy] = useState('');

  const canLock = can.lockMonths(profile);
  const canUnlock = can.unlockMonths(profile);
  const lockedList = months.data.filter((m) => m.locked).map((m) => m.id);

  const lock = async (m: string) => {
    setBusy(m);
    try {
      await lockMonth(m, profile!);
      toast(`تم إقفال شهر ${monthName(m)}`);
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy('');
    }
  };

  const unlock = async (m: string) => {
    if (!window.confirm(`فتح الشهر المقفل ${monthName(m)} (سيفتح معه الأشهر التالية له)؟`)) return;
    setBusy(m);
    try {
      await unlockMonth(m, lockedList, profile!);
      toast('تم فتح الشهر');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy('');
    }
  };

  return (
    <Card>
      <div className="border-b border-line p-4">
        <div className="font-extrabold">إقفال الأشهر المالية</div>
        <div className="text-xs text-muted">
          الشهر المقفل تُحفظ أرصدته التراكمية وتُمنع فيه أي إضافة أو تعديل أو حذف في قواعد الخادم (حوكمة مالية).
        </div>
      </div>
      <Table head={['الشهر', 'الحالة', 'أُقفل بواسطة', 'تاريخ الإقفال', '']}>
        {list.map((m) => {
          const doc = months.map.get(m);
          const locked = !!doc?.locked;
          return (
            <tr key={m}>
              <Td className="font-bold">{monthName(m)}</Td>
              <Td>{locked ? <Badge tone="green">مقفل ومعتمد</Badge> : <Badge tone="amber">مفتوح</Badge>}</Td>
              <Td className="text-sm">{doc?.lockedBy || '—'}</Td>
              <Td className="text-sm">{fmtDate(doc?.lockedAt) || '—'}</Td>
              <Td className="text-left">
                {!locked && canLock && (
                  <Button size="sm" onClick={() => lock(m)} busy={busy === m}>إقفال الشهر</Button>
                )}
                {locked && canUnlock && (
                  <Button size="sm" variant="outline" onClick={() => unlock(m)} busy={busy === m}>فتح الشهر</Button>
                )}
              </Td>
            </tr>
          );
        })}
      </Table>
    </Card>
  );
}
