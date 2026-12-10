import { useMemo, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useCollection } from '../../lib/store';
import { useTracks } from '../../lib/tracks';
import { useSettings } from '../../lib/hooks';
import { can, isLeadership } from '../../lib/roles';
import { createDebt, debtRemaining, deleteDebt, disburseDebt, payDebt } from '../../lib/api';
import { ensureBaseAccounts } from '../../lib/finApi';
import { ACC } from '../../lib/finance';
import { CURRENCY_LABEL, fmtDate, intlPhone, money, num, reminderMessage, today, waLink } from '../../lib/format';
import { exportExcel, exportPdf, type Report } from '../../lib/exporter';
import type { Debt, FinCurrency } from '../../lib/types';
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Table, Td, Textarea, errorText, toast } from '../../ui';
import { AccountPicker, CurrencySelect } from './common';
import type { useFinAccounts } from '../../lib/finHooks';

type Accs = ReturnType<typeof useFinAccounts>;

export default function Debts({ accounts }: { accounts: Accs }) {
  const { profile } = useAuth();
  const settings = useSettings();
  const { byId: trackById } = useTracks(profile);
  const debts = useCollection<Debt>('debts', [], !!profile);
  const [form, setForm] = useState<'in' | 'out' | null>(null);
  const [pay, setPay] = useState<Debt | null>(null);
  const [disb, setDisb] = useState<Debt | null>(null);

  const canManage = can.manageDebts(profile) || can.postEntries(profile);
  const canPost = can.postEntries(profile);
  const canDel = can.deleteRecords(profile);

  const requested = debts.data.filter((d) => d.status === 'requested');
  const outs = useMemo(() => debts.data.filter((d) => d.direction === 'out' && d.status !== 'closed'), [debts.data]);
  const ins = useMemo(() => debts.data.filter((d) => d.direction === 'in' && d.status === 'open'), [debts.data]);
  const closed = debts.data.filter((d) => d.status === 'closed').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);

  const outTotals: Partial<Record<FinCurrency, number>> = {};
  outs.forEach((d) => (outTotals[d.currency] = (outTotals[d.currency] || 0) + debtRemaining(d)));

  const report = (dir: 'out' | 'in'): Report => {
    const src = dir === 'out' ? outs : ins;
    return {
      title: dir === 'out' ? 'كشف مستحقات الموردين والالتزامات علينا' : 'كشف العُهَد والسلف والمبالغ المستحقة لنا',
      headers: ['م', 'الجهة / الشخص', 'المسار', 'المقابل', 'المبلغ', 'المسدد', 'المتبقي', 'العملة', 'التاريخ'],
      rows: src.map((d, i) => [
        i + 1,
        d.party,
        (d.trackId && trackById.get(d.trackId)?.name) || 'عام',
        d.reason,
        d.amount,
        d.amount - debtRemaining(d),
        debtRemaining(d),
        CURRENCY_LABEL[d.currency],
        fmtDate(d.date),
      ]),
      filename: dir === 'out' ? 'مستحقات_الموردين_علينا' : 'العهد_والديون_لنا',
    };
  };

  const row = (d: Debt) => {
    const rem = debtRemaining(d);
    const tr = d.trackId ? trackById.get(d.trackId) : undefined;
    return (
      <tr key={d.id}>
        <Td>
          <div className="font-bold">{d.party}</div>
          {tr && <div className="text-xs font-bold text-brand-dark">{tr.name}</div>}
          {d.phone && <div className="ltr text-right text-xs text-muted">{d.phone}</div>}
        </Td>
        <Td className="max-w-xs text-sm">
          {d.reason}
          <div className="text-xs text-muted">
            {fmtDate(d.date)}
            {d.dueDate && ` · استحقاق ${fmtDate(d.dueDate)}`} · {accounts.names[d.account] || d.account}
          </div>
        </Td>
        <Td className="whitespace-nowrap">{money(d.amount, d.currency)}</Td>
        <Td className="whitespace-nowrap">
          {d.status === 'closed' ? <Badge tone="green">مسدد</Badge> : <b className="text-amber-700">{num(rem)} {CURRENCY_LABEL[d.currency]}</b>}
        </Td>
        <Td className="whitespace-nowrap text-left">
          {d.status === 'requested' && canPost && <Button size="sm" onClick={() => setDisb(d)}>صرف المبلغ</Button>}
          {d.status === 'open' && canPost && (
            <Button size="sm" variant="ghost" onClick={() => setPay(d)}>{d.direction === 'in' ? 'تحصيل / تسوية' : 'سداد'}</Button>
          )}
          {d.status === 'open' && d.direction === 'in' && intlPhone(d.phone) && (
            <a
              href={waLink(d.phone, reminderMessage(settings.reminderText, d.party, money(rem, d.currency), d.reason))}
              target="_blank"
              rel="noreferrer"
              className="mx-1 inline-flex h-8 items-center rounded-lg border border-brand px-2 text-xs font-bold text-brand hover:bg-brand-soft"
            >
              واتساب
            </a>
          )}
          {canDel && !d.payments.length && !d.disbursedEntryId && (
            <Button
              size="sm"
              variant="ghost"
              className="!text-red-600"
              onClick={() => window.confirm('حذف السجل؟') && deleteDebt(profile!, d).catch((e) => toast(errorText(e), true))}
            >
              حذف
            </Button>
          )}
        </Td>
      </tr>
    );
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setForm('out')}>تسجيل مستحق لمورد / دين علينا</Button>
          <Button variant="outline" onClick={() => setForm('in')}>تسجيل عهدة / سلفة / طلب صرف</Button>
        </div>
      )}

      {requested.length > 0 && (
        <Card className="border-amber-300">
          <div className="border-b border-line bg-amber-50 p-4 font-extrabold text-amber-800">
            طلبات صرف عهد ومبالغ بانتظار المسؤول المالي ({requested.length})
          </div>
          <Table head={['الشخص / الجهة', 'المقابل', 'المبلغ', 'الحالة', '']}>{requested.map(row)}</Table>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <div>
            <div className="font-extrabold">الموردون والمستحقات علينا ({outs.length})</div>
            <div className="text-sm text-muted">
              {(Object.entries(outTotals) as [FinCurrency, number][]).map(([c, v]) => money(v, c)).join(' + ') || 'لا توجد التزامات قائمة'}
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => exportPdf(report('out'), settings)}>PDF</Button>
            <Button size="sm" variant="outline" onClick={() => exportExcel(report('out'), settings)}>Excel</Button>
          </div>
        </div>
        {outs.length === 0 ? (
          <Empty>لا توجد مستحقات موردين أو ديون علينا حاليا.</Empty>
        ) : (
          <Table head={['المورد / الجهة', 'المقابل', 'المبلغ', 'المتبقي', '']}>{outs.map(row)}</Table>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <div className="font-extrabold">العُهَد والسلف والديون لنا ({ins.length})</div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => exportPdf(report('in'), settings)}>PDF</Button>
            <Button size="sm" variant="outline" onClick={() => exportExcel(report('in'), settings)}>Excel</Button>
          </div>
        </div>
        {ins.length === 0 ? (
          <Empty>لا توجد عهد أو مبالغ مستحقة لنا حاليا.</Empty>
        ) : (
          <Table head={['الشخص / الجهة', 'المقابل', 'المبلغ', 'المتبقي', '']}>{ins.map(row)}</Table>
        )}
      </Card>

      {closed.length > 0 && (
        <Card>
          <div className="border-b border-line p-4 font-extrabold text-muted">سجلات مسددة ومغلقة (آخر 20)</div>
          <Table head={['الطرف', 'المقابل', 'المبلغ', 'الحالة', '']}>{closed.map(row)}</Table>
        </Card>
      )}

      {form && <DebtForm direction={form} accounts={accounts} onClose={() => setForm(null)} />}
      {pay && <PayForm debt={pay} accounts={accounts} onClose={() => setPay(null)} />}
      {disb && <DisburseForm debt={disb} accounts={accounts} onClose={() => setDisb(null)} />}
    </div>
  );
}

function DebtForm({ direction, accounts, onClose }: { direction: 'in' | 'out'; accounts: Accs; onClose: () => void }) {
  const { profile } = useAuth();
  const { all: tracks } = useTracks(profile);
  const leader = isLeadership(profile);
  const [f, setF] = useState({
    party: '',
    phone: '',
    trackId: '',
    amount: 0,
    currency: 'YER' as FinCurrency,
    reason: '',
    account: (direction === 'in' ? ACC.debtsIn : ACC.debtsOut) as string,
    date: today(),
    dueDate: '',
    notes: '',
  });
  const [mode, setMode] = useState<'now' | 'request' | 'none'>(direction === 'in' ? (leader ? 'request' : 'now') : 'none');
  const [cash, setCash] = useState<string>(ACC.mainBox);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!f.party.trim() || !(f.amount > 0) || !f.reason.trim()) return toast('اكتب الاسم والمبلغ والمقابل', true);
    setBusy(true);
    try {
      await ensureBaseAccounts(new Set(accounts.list.map((a) => a.id)));
      await createDebt(
        profile!,
        {
          direction,
          ...f,
          party: f.party.trim(),
          reason: f.reason.trim(),
          amount: Number(f.amount),
          ...(f.trackId ? { trackId: f.trackId } : {}),
        },
        { now: mode === 'now', request: mode === 'request', cashAccount: cash }
      );
      toast(mode === 'request' ? 'أُرسل طلب الصرف للمسؤول المالي' : 'تم التسجيل');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={direction === 'in' ? 'عهدة / سلفة / طلب صرف' : 'مستحق لمورد / دين علينا'}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={direction === 'in' ? 'اسم صاحب العهدة / المستفيد' : 'اسم المورد / الجهة الدائنة'}>
          <Input value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} autoFocus />
        </Field>
        <Field label="رقم الجوال (اختياري)">
          <Input className="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="المبلغ">
          <Input type="number" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value) })} />
        </Field>
        <Field label="العملة">
          <CurrencySelect value={f.currency} onChange={(c) => setF({ ...f, currency: c })} />
        </Field>
        <Field label="المسار المرتبط (اختياري)">
          <Select value={f.trackId} onChange={(e) => setF({ ...f, trackId: e.target.value })}>
            <option value="">— عام للمؤسسة —</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحساب المحاسبي">
          <AccountPicker value={f.account} onChange={(v) => setF({ ...f, account: v })} accounts={accounts.leaves} />
        </Field>
        <Field label="التاريخ">
          <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="تاريخ الاستحقاق (اختياري)">
          <Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        </Field>

        {direction === 'in' && (
          <Field label="طريقة الصرف" className="sm:col-span-2">
            <Select value={mode} onChange={(e) => setMode(e.target.value as any)}>
              <option value="request">طلب صرف (يصل إشعار للمسؤول المالي لصرفه)</option>
              <option value="now">صُرف الآن من الصندوق (ينشئ سند صرف فوري)</option>
              <option value="none">إثبات ذمة بدون صرف نقدي الآن</option>
            </Select>
          </Field>
        )}

        {direction === 'in' && mode === 'now' && (
          <Field label="الصرف من صندوق" className="sm:col-span-2">
            <AccountPicker value={cash} onChange={setCash} accounts={accounts.cash} />
          </Field>
        )}

        <Field label="المقابل / البيان" className="sm:col-span-2">
          <Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function PayForm({ debt, accounts, onClose }: { debt: Debt; accounts: Accs; onClose: () => void }) {
  const { profile } = useAuth();
  const rem = debtRemaining(debt);
  const [amount, setAmount] = useState(rem);
  const [date, setDate] = useState(today());
  const [cash, setCash] = useState<string>(ACC.mainBox);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!(amount > 0) || amount > rem + 0.01) return toast('تحقق من المبلغ', true);
    setBusy(true);
    try {
      await payDebt(profile!, debt, { amount: Number(amount), date, cashAccount: cash, ...(note ? { note } : {}) });
      toast('تم تسجيل السداد وإنشاء السند المالي');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${debt.direction === 'in' ? 'تحصيل / تسوية' : 'سداد مستحق'} — ${debt.party}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>تأكيد وإنشاء السند</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="rounded-lg bg-paper p-3 text-sm">
          المتبقي الحالي: <b>{money(rem, debt.currency)}</b>
        </div>
        <Field label={`المبلغ (${CURRENCY_LABEL[debt.currency]})`}>
          <Input type="number" min={0} max={rem} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
        </Field>
        <Field label={debt.direction === 'in' ? 'إلى الصندوق' : 'من الصندوق'}>
          <AccountPicker value={cash} onChange={setCash} accounts={accounts.cash} />
        </Field>
        <Field label="التاريخ">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="ملاحظة / رقم حوالة">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function DisburseForm({ debt, accounts, onClose }: { debt: Debt; accounts: Accs; onClose: () => void }) {
  const { profile } = useAuth();
  const [cash, setCash] = useState<string>(ACC.mainBox);
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await disburseDebt(profile!, debt, cash, date);
      toast('تم الصرف وإنشاء سند الصرف');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`صرف المبلغ المطلوب — ${debt.party}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>تأكيد الصرف</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="rounded-lg bg-paper p-3 text-sm">
          المبلغ المطلوب صرفه: <b>{money(debt.amount, debt.currency)}</b> — {debt.reason}
        </div>
        <Field label="الصرف من صندوق">
          <AccountPicker value={cash} onChange={setCash} accounts={accounts.cash} />
        </Field>
        <Field label="تاريخ الصرف">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
