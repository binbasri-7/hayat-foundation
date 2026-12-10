import { useMemo, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useCollection } from '../../lib/store';
import { useTracks } from '../../lib/tracks';
import { can, isLeadership } from '../../lib/roles';
import { approveEntry, createEntry, deleteEntry, updateEntry } from '../../lib/finApi';
import { ACC, SOURCE_LABEL, TYPE_LABEL, amountInWords, imbalance, isExchange, isPendingCash, lineBase, simpleLines } from '../../lib/finance';
import { fromBase, rateText, toBase } from '../../lib/currency';
import { CURRENCY_LABEL, fmtDate, num, today } from '../../lib/format';
import { exportReceipt } from '../../lib/exporter';
import { useSettings } from '../../lib/hooks';
import { notify } from '../../lib/api';
import type { Donor, EntryLine, EntryType, FinAccount, FinCurrency, FinEntry } from '../../lib/types';
import { Badge, Button, Field, Input, Modal, Select, Textarea, cx, errorText, toast } from '../../ui';
import { AccountPicker, CurrencySelect } from './common';

type Mode = 'receipt' | 'payment' | 'journal' | 'compound';

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: 'receipt', label: 'سند قبض', hint: 'مبلغ وارد إلى الصندوق الرئيسي أو النثريات' },
  { key: 'payment', label: 'سند صرف', hint: 'مبلغ صادر من الصندوق' },
  { key: 'journal', label: 'قيد بسيط', hint: 'طرف مدين وطرف دائن، ويمكن أن يكونا بعملتين' },
  { key: 'compound', label: 'قيد مزدوج', hint: 'عدة أطراف مدينة ودائنة بأي عملات' },
];

const emptyLine = (c: FinCurrency = 'SAR'): EntryLine => ({ account: '', accountName: '', currency: c, debit: 0, credit: 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;

export default function EntryForm({
  entry,
  initialMode = 'receipt',
  accounts,
  onClose,
}: {
  entry?: FinEntry | null;
  initialMode?: Mode;
  accounts: { leaves: FinAccount[]; cash: FinAccount[]; names: Record<string, string> };
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const settings = useSettings();
  const { all: tracks } = useTracks(profile);
  const donorsQ = useCollection<Donor>('donors', [], !!profile && (can.viewDonors(profile) || can.accounting(profile)));

  const isAgent = profile?.role === 'ai_agent';
  const leader = isLeadership(profile);
  const linked = !!entry && ['track_op', 'debt'].includes(entry.source);
  const readOnly = !!entry && (entry.source === 'archive' || linked);
  const canEdit =
    !readOnly &&
    (can.postEntries(profile) || (isAgent && (!entry || (entry.status === 'draft' && entry.by === 'ذكاء اصطناعي'))));
  const cashIds = useMemo(() => new Set(accounts.cash.map((a) => a.id)), [accounts.cash]);

  const init = useMemo(() => {
    const e = entry;
    const debitLine = e?.lines.find((l) => l.debit > 0);
    const creditLine = e?.lines.find((l) => l.credit > 0);
    let mode: Mode = initialMode;
    if (e) {
      if ((e.type === 'receipt' || e.type === 'payment') && e.lines.length === 2 && e.cashAccount) mode = e.type;
      else if (e.lines.length === 2 && debitLine && creditLine) mode = 'journal';
      else mode = 'compound';
    }
    return {
      mode,
      date: e?.date || today(),
      person: e?.person || '',
      trackId: e?.trackId || '',
      donorId: e?.donorId || '',
      notes: e?.notes || '',
      ref: e?.ref || '',
      cash: e?.cashAccount || accounts.cash.find((a) => a.active)?.id || ACC.mainBox,
      counter: e && e.cashAccount ? e.lines.find((l) => l.account !== e.cashAccount)?.account || '' : '',
      amount: e?.cashAccount
        ? e.lines.find((l) => l.account === e.cashAccount)?.[e.type === 'payment' ? 'credit' : 'debit'] || e.amount
        : e?.amount || 0,
      currency: (e?.cashAccount ? e.lines.find((l) => l.account === e.cashAccount)?.currency : e?.currency) || 'SAR',
      dAcc: debitLine?.account || '',
      dCur: debitLine?.currency || 'SAR',
      dAmt: debitLine?.debit || 0,
      cAcc: creditLine?.account || '',
      cCur: creditLine?.currency || 'SAR',
      cAmt: creditLine?.credit || 0,
      cManual: !!e,
      lines: e ? e.lines.map((l) => ({ ...l })) : [emptyLine(), emptyLine()],
    };
  }, [entry, accounts.cash, initialMode]);

  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const [approveCash, setApproveCash] = useState(entry && isPendingCash(entry.cashAccount) ? '' : entry?.cashAccount || '');
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  const simpleBase = toBase(Number(f.dAmt) || 0, f.dCur, f.date);
  const cAmtAuto = f.cCur === f.dCur ? Number(f.dAmt) || 0 : fromBase(simpleBase, f.cCur, f.date);
  const cAmt = f.cCur === f.dCur ? Number(f.dAmt) || 0 : f.cManual ? Number(f.cAmt) || 0 : cAmtAuto;

  const lines: EntryLine[] = useMemo(() => {
    const n = accounts.names;
    const tr = f.trackId || undefined;
    if (f.mode === 'receipt') return simpleLines('in', f.cash, f.counter, Number(f.amount) || 0, f.currency, n, f.date, tr);
    if (f.mode === 'payment') return simpleLines('out', f.cash, f.counter, Number(f.amount) || 0, f.currency, n, f.date, tr);
    if (f.mode === 'journal')
      return [
        { account: f.dAcc, accountName: n[f.dAcc] || '', currency: f.dCur, debit: Number(f.dAmt) || 0, credit: 0, base: simpleBase, ...(tr ? { trackId: tr } : {}) },
        { account: f.cAcc, accountName: n[f.cAcc] || '', currency: f.cCur, debit: 0, credit: cAmt, base: simpleBase, ...(tr ? { trackId: tr } : {}) },
      ];
    return f.lines.map((l) => ({ ...l, accountName: n[l.account] || '', debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 }));
  }, [f, accounts.names, simpleBase, cAmt]);

  const diff = imbalance(lines, f.date);
  const exchange = isExchange(lines, cashIds);
  const needsLeader = exchange && !leader;
  const problems: string[] = [];
  if (lines.some((l) => !l.account)) problems.push('اختر كل الحسابات');
  if (Math.abs(diff) >= 0.01) problems.push(`القيد غير متوازن بالمعادل السعودي: الفرق ${num(diff)} ر.س`);
  if (!lines.some((l) => l.debit > 0)) problems.push('اكتب المبلغ');
  if (f.mode === 'journal' && f.dAcc && f.dAcc === f.cAcc && f.dCur === f.cCur) problems.push('اختر حسابين مختلفين');

  const impliedRate =
    f.mode === 'journal' && f.dCur !== f.cCur && Number(f.dAmt) > 0 && cAmt > 0
      ? (() => {
          const a = Number(f.dAmt);
          return cAmt >= a
            ? `1 ${CURRENCY_LABEL[f.dCur]} = ${num(cAmt / a)} ${CURRENCY_LABEL[f.cCur]}`
            : `1 ${CURRENCY_LABEL[f.cCur]} = ${num(a / cAmt)} ${CURRENCY_LABEL[f.dCur]}`;
        })()
      : '';

  const balanceLast = () => {
    const ls = f.lines.map((l) => ({ ...l, base: lineBase(l, f.date) }));
    const last = ls[ls.length - 1];
    const d = imbalance(ls, f.date);
    last.base = r2(Math.abs((last.base || 0) + (last.credit ? d : -d)));
    set({ lines: ls });
  };

  const submit = async (status: 'posted' | 'draft') => {
    if (problems.length) return toast(problems[0], true);
    if (needsLeader) status = 'draft';
    setBusy(true);
    try {
      const type: EntryType = exchange && (f.mode === 'journal' || f.mode === 'compound') ? 'exchange' : f.mode;
      const draft = {
        type,
        date: f.date,
        lines,
        cashAccount: f.mode === 'receipt' || f.mode === 'payment' ? f.cash : undefined,
        trackId: f.trackId || undefined,
        donorId: f.donorId || undefined,
        restricted: !!f.trackId,
        person: f.person.trim() || undefined,
        notes:
          (exchange && impliedRate && !f.notes.includes('سعر الصرف')
            ? `سعر الصرف: ${impliedRate}${f.notes.trim() ? ' - ' + f.notes.trim() : ''}`
            : f.notes.trim()) || undefined,
        ref: f.ref.trim() || undefined,
        source: entry?.source || (f.donorId ? ('donor' as const) : ('manual' as const)),
        status,
        by: profile!.name,
        ...(f.donorId ? { links: { ...entry?.links, donorId: f.donorId } } : {}),
      };
      if (entry) await updateEntry(entry, draft, profile!);
      else await createEntry(draft, profile!);

      if (needsLeader || (status === 'draft' && isAgent)) {
        await notify(
          { id: profile!.id, name: profile!.name },
          'finance',
          needsLeader ? 'مصارفة بانتظار تأكيد القيادة' : 'مسودة جديدة من الوكيل الذكي',
          `${num(lines[0]?.debit || 0)} ${CURRENCY_LABEL[lines[0]?.currency || 'SAR']}${impliedRate ? ` · ${impliedRate}` : ''}`,
          {
            link: 'finance',
            roles: needsLeader ? ['president', 'executive_director'] : ['president', 'executive_director', 'financial_manager'],
          }
        );
      }
      toast(needsLeader ? 'أُرسلت المصارفة لتأكيد القيادة' : isAgent || status === 'draft' ? 'تم الحفظ كمسودة بانتظار الاعتماد' : 'تم الحفظ');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!entry) return;
    if (entry.cashAccount && isPendingCash(entry.cashAccount) && !approveCash)
      return toast('اختر الصندوق الذي سقط فيه المبلغ', true);
    setBusy(true);
    try {
      await approveEntry(entry.id, profile!, approveCash && approveCash !== entry.cashAccount ? { cashAccount: approveCash } : undefined);
      toast('تم التثبيت والاعتماد');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!entry || !window.confirm('حذف هذا القيد نهائيا؟')) return;
    try {
      await deleteEntry(entry.id, profile!);
      toast('تم الحذف');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    }
  };

  const printReceipt = () =>
    entry &&
    exportReceipt(
      {
        no: entry.number,
        date: entry.date,
        from: entry.person || '—',
        amount: entry.amount,
        currency: entry.currency,
        amountWords: amountInWords(entry.amount, entry.currency),
        purpose: entry.notes || accounts.names[entry.lines.find((l) => l.account !== entry.cashAccount)?.account || ''] || '',
        method: accounts.names[entry.cashAccount || ''] || '',
        trackName: tracks.find((t) => t.id === entry.trackId)?.name,
        by: entry.by,
        title: entry.type === 'payment' ? 'سند صرف' : 'سند قبض',
        code: entry.id,
        pending: entry.status === 'draft',
      },
      settings
    ).catch((e) => toast(errorText(e), true));

  const title = entry ? `${TYPE_LABEL[entry.type]}${entry.number ? ` رقم ${entry.number}` : ''}` : 'إضافة سند / قيد';
  const boxes = accounts.cash.filter((a) => a.active || [f.cash].includes(a.id));
  const leaves = accounts.leaves.filter((a) => a.active);
  const canApprove = entry?.status === 'draft' && can.postEntries(profile) && (entry.type !== 'exchange' || leader);

  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          {entry && can.deleteRecords(profile) && entry.source !== 'archive' && !linked && (
            <Button variant="danger" onClick={remove} className="ml-auto">حذف</Button>
          )}
          {entry && (entry.type === 'receipt' || entry.type === 'payment') && (
            <Button variant="outline" onClick={printReceipt}>{entry.type === 'payment' ? 'سند صرف PDF' : 'سند قبض PDF'}</Button>
          )}
          {canApprove && (
            <Button variant="dark" onClick={approve} busy={busy}>
              {entry!.type === 'exchange' ? 'تأكيد المصارفة' : 'تثبيت واعتماد'}
            </Button>
          )}
          {canEdit && (
            <>
              {!isAgent && !needsLeader && (
                <Button variant="outline" onClick={() => submit('draft')} busy={busy}>حفظ كمسودة</Button>
              )}
              <Button onClick={() => submit(isAgent ? 'draft' : 'posted')} busy={busy}>
                {isAgent ? 'حفظ كمسودة' : needsLeader ? 'إرسال لتأكيد القيادة' : 'حفظ واعتماد'}
              </Button>
            </>
          )}
        </>
      }
    >
      {entry && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          <Badge tone={entry.status === 'draft' ? 'amber' : 'green'}>
            {entry.status === 'draft' ? 'بانتظار التثبيت' : 'معتمد'}
          </Badge>
          <Badge>{SOURCE_LABEL[entry.source]}</Badge>
          {entry.trackId && <Badge tone="blue">{tracks.find((t) => t.id === entry.trackId)?.name || entry.trackId}</Badge>}
          <span className="text-muted">
            بواسطة {entry.by}
            {entry.approvedBy ? ` · ثبّته ${entry.approvedBy}` : ''}
          </span>
        </div>
      )}

      {readOnly && (
        <p className="mb-4 rounded-lg bg-paper p-3 text-sm text-ink-2">
          {entry!.source === 'archive'
            ? 'قيد مرحّل من أرشيف النظام السابق: للعرض فقط.'
            : 'هذا السند مرتبط بعملية مسار أو سجل مورد/عهدة؛ يمكنك تثبيته من هنا، ويُحذف من مكانه الأصلي حفاظا على التطابق.'}
        </p>
      )}

      {canApprove && entry?.cashAccount && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <Field label={isPendingCash(entry.cashAccount) ? 'المبلغ معلق: اختر الصندوق قبل التثبيت' : 'الصندوق (يمكن تغييره قبل التثبيت)'}>
            <AccountPicker value={approveCash} onChange={setApproveCash} accounts={boxes} placeholder="اختر الصندوق" />
          </Field>
        </div>
      )}

      {!entry && canEdit && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => set({ mode: m.key })}
              title={m.hint}
              className={cx(
                'h-10 rounded-lg border text-sm font-bold cursor-pointer',
                f.mode === m.key ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink-2'
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      <fieldset disabled={!canEdit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="التاريخ">
            <Input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label={f.mode === 'payment' ? 'المستفيد / المورد' : f.mode === 'receipt' ? 'الداعم / المستلم منه' : 'الطرف / الشخص'}>
            <Input value={f.person} onChange={(e) => set({ person: e.target.value })} />
          </Field>
          <Field label="المرجع (حوالة / فاتورة)">
            <Input value={f.ref} onChange={(e) => set({ ref: e.target.value })} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="المسار المرتبط (اختياري — للفصل المالي بين المسارات)">
            <Select value={f.trackId} onChange={(e) => set({ trackId: e.target.value })}>
              <option value="">— عام للمؤسسة —</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
          {f.mode === 'receipt' && donorsQ.data.length > 0 && (
            <Field label="ربط بملف داعم / شريك (اختياري)">
              <Select
                value={f.donorId}
                onChange={(e) => {
                  const d = donorsQ.data.find((x) => x.id === e.target.value);
                  set({ donorId: e.target.value, ...(d && !f.person ? { person: d.name } : {}) });
                }}
              >
                <option value="">— غير مرتبط بملف داعم —</option>
                {donorsQ.data.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>

        {(f.mode === 'receipt' || f.mode === 'payment') && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={f.mode === 'receipt' ? 'إلى الصندوق' : 'من الصندوق'}>
              <AccountPicker value={f.cash} onChange={(v) => set({ cash: v })} accounts={boxes} />
            </Field>
            <Field label={f.mode === 'receipt' ? 'الحساب المقابل (بند المنحة / الإيراد)' : 'الحساب المقابل (بند المصروف / المسار)'}>
              <AccountPicker value={f.counter} onChange={(v) => set({ counter: v })} accounts={leaves} />
            </Field>
            <Field label="المبلغ">
              <Input type="number" min={0} value={f.amount} onChange={(e) => set({ amount: Number(e.target.value) })} />
            </Field>
            <Field
              label="العملة"
              hint={
                f.currency !== 'SAR'
                  ? `المعادل بالسعودي: ≈ ${num(toBase(Number(f.amount) || 0, f.currency, f.date))} ر.س (${rateText(f.currency, f.date)})`
                  : undefined
              }
            >
              <CurrencySelect value={f.currency} onChange={(c) => set({ currency: c })} />
            </Field>
          </div>
        )}

        {f.mode === 'journal' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-line p-3">
              <div className="font-bold text-emerald-700">الطرف المدين</div>
              <AccountPicker value={f.dAcc} onChange={(v) => set({ dAcc: v })} accounts={leaves} />
              <div className="grid grid-cols-2 gap-2">
                <Input type="number" min={0} value={f.dAmt} onChange={(e) => set({ dAmt: Number(e.target.value) })} />
                <CurrencySelect value={f.dCur} onChange={(c) => set({ dCur: c, cManual: false })} />
              </div>
            </div>
            <div className="space-y-3 rounded-lg border border-line p-3">
              <div className="font-bold text-amber-700">الطرف الدائن</div>
              <AccountPicker value={f.cAcc} onChange={(v) => set({ cAcc: v })} accounts={leaves} />
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  min={0}
                  value={f.cCur === f.dCur ? cAmt : f.cManual ? f.cAmt : cAmtAuto}
                  disabled={f.cCur === f.dCur}
                  onChange={(e) => set({ cAmt: Number(e.target.value), cManual: true })}
                />
                <CurrencySelect value={f.cCur} onChange={(c) => set({ cCur: c, cManual: false })} />
              </div>
            </div>
            <p className="text-sm text-muted sm:col-span-2">
              المعادل بالسعودي: <b>{num(simpleBase)} ر.س</b>
              {impliedRate && <b className="mr-1 text-brand-dark">· السعر الفعلي: {impliedRate}</b>}
            </p>
          </div>
        )}

        {f.mode === 'compound' && (
          <div className="space-y-2">
            {f.lines.map((l, i) => (
              <div key={i} className="grid grid-cols-12 gap-2">
                <div className="col-span-12 sm:col-span-5">
                  <AccountPicker
                    value={l.account}
                    onChange={(v) => set({ lines: f.lines.map((x, j) => (j === i ? { ...x, account: v } : x)) })}
                    accounts={leaves}
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <CurrencySelect
                    value={l.currency}
                    onChange={(c) => set({ lines: f.lines.map((x, j) => (j === i ? { ...x, currency: c, base: undefined } : x)) })}
                  />
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <Input
                    type="number"
                    placeholder="مدين"
                    value={l.debit || ''}
                    onChange={(e) =>
                      set({ lines: f.lines.map((x, j) => (j === i ? { ...x, debit: Number(e.target.value), credit: 0, base: undefined } : x)) })
                    }
                  />
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <Input
                    type="number"
                    placeholder="دائن"
                    value={l.credit || ''}
                    onChange={(e) =>
                      set({ lines: f.lines.map((x, j) => (j === i ? { ...x, credit: Number(e.target.value), debit: 0, base: undefined } : x)) })
                    }
                  />
                </div>
                <button
                  type="button"
                  className="col-span-2 text-sm font-bold text-red-600 sm:col-span-1"
                  onClick={() => set({ lines: f.lines.filter((_, j) => j !== i) })}
                  disabled={f.lines.length <= 2}
                >
                  حذف
                </button>
              </div>
            ))}
            {canEdit && (
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => set({ lines: [...f.lines, emptyLine(f.lines[0]?.currency)] })}>
                  إضافة سطر
                </Button>
                {Math.abs(diff) >= 0.01 && Math.abs(diff) < 50 && (
                  <Button size="sm" variant="outline" onClick={balanceLast}>
                    موازنة فرق الصرف ({num(diff)} ر.س)
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        <Field label="البيان والتفاصيل">
          <Textarea value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </fieldset>

      <div className="mt-4 rounded-lg border border-line">
        <div className="border-b border-line bg-paper/60 px-3 py-2 text-sm font-bold text-muted">
          معاينة القيد المحاسبي (العملة الأصلية والمعادل بالسعودي)
        </div>
        <table className="w-full text-right text-sm">
          <tbody className="divide-y divide-line">
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-3 py-1.5">{l.account ? `${l.account} - ${accounts.names[l.account] || l.accountName}` : '—'}</td>
                <td className="px-3 py-1.5 text-emerald-700">{l.debit ? `مدين ${num(l.debit)} ${CURRENCY_LABEL[l.currency]}` : ''}</td>
                <td className="px-3 py-1.5 text-amber-700">{l.credit ? `دائن ${num(l.credit)} ${CURRENCY_LABEL[l.currency]}` : ''}</td>
                <td className="px-3 py-1.5 text-muted">≈ {num(lineBase(l, f.date))} ر.س</td>
              </tr>
            ))}
          </tbody>
        </table>
        {problems.length > 0 && canEdit && (
          <div className="border-t border-line px-3 py-2 text-sm font-bold text-amber-700">{problems.join(' · ')}</div>
        )}
        {entry && <div className="border-t border-line px-3 py-2 text-xs text-muted">تاريخ السند: {fmtDate(entry.date)}</div>}
      </div>
    </Modal>
  );
}
