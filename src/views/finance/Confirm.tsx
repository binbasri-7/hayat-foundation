import { useMemo, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useTracks } from '../../lib/tracks';
import { can, isLeadership } from '../../lib/roles';
import { approveEntry } from '../../lib/finApi';
import { SOURCE_LABEL, TYPE_LABEL, isPendingCash, lineBase } from '../../lib/finance';
import { CURRENCY_LABEL, fmtDate, num } from '../../lib/format';
import type { FinEntry } from '../../lib/types';
import type { useFinAccounts } from '../../lib/finHooks';
import { Badge, Button, Card, Empty, Table, Td, errorText, toast } from '../../ui';
import { AccountPicker } from './common';
import EntryForm from './EntryForm';

type Accs = ReturnType<typeof useFinAccounts>;

export default function Confirm({ accounts, drafts }: { accounts: Accs; drafts: FinEntry[] }) {
  const { profile } = useAuth();
  const { byId: trackById } = useTracks(profile);
  const leader = isLeadership(profile);
  const canPost = can.postEntries(profile);
  const [boxes, setBoxes] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<FinEntry | null>(null);
  const [busy, setBusy] = useState('');
  const list = useMemo(() => [...drafts].sort((a, b) => a.date.localeCompare(b.date)), [drafts]);
  const boxList = accounts.cash.filter((a) => a.active);

  const blocked = (e: FinEntry) =>
    e.type === 'exchange' && !leader
      ? 'يحتاج تأكيد القيادة'
      : e.cashAccount && isPendingCash(e.cashAccount) && !boxes[e.id]
        ? 'اختر الصندوق'
        : '';

  const approve = async (e: FinEntry) => {
    const why = blocked(e);
    if (why) return toast(why, true);
    setBusy(e.id);
    try {
      await approveEntry(e.id, profile!, boxes[e.id] ? { cashAccount: boxes[e.id] } : undefined);
      toast('تم التثبيت والاعتماد');
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setBusy('');
    }
  };

  const approveSelected = async () => {
    const items = list.filter((e) => sel.has(e.id));
    const ok = items.filter((e) => !blocked(e));
    if (!ok.length) return toast('اختر الصندوق للمبالغ المعلقة أولا', true);
    setBusy('all');
    let n = 0;
    for (const e of ok) {
      try {
        await approveEntry(e.id, profile!, boxes[e.id] ? { cashAccount: boxes[e.id] } : undefined);
        n++;
      } catch (err) {
        toast(errorText(err), true);
      }
    }
    setSel(new Set());
    setBusy('');
    toast(`ثُبّت ${n} من ${items.length}`);
  };

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
          <div>
            <div className="font-extrabold">بانتظار التثبيت والاعتماد ({list.length})</div>
            <div className="text-sm text-muted">
              طلبات الشراء والدعم المرفوعة من مسؤولي المسارات أو السكرتير ومسودات الوكيل الذكي؛ لا تدخل في أرصدة الصندوق الرئيسي حتى تُثبَّت هنا.
            </div>
          </div>
          {canPost && sel.size > 0 && (
            <Button onClick={approveSelected} busy={busy === 'all'}>تثبيت المحدد ({sel.size})</Button>
          )}
        </div>
        {list.length === 0 ? (
          <Empty>لا توجد عمليات أو مسودات بانتظار التثبيت.</Empty>
        ) : (
          <Table head={['', 'التاريخ', 'البيان / المسار', 'المبلغ', 'الصندوق', 'المصدر', '']}>
            {list.map((e) => {
              const pendingBox = e.cashAccount && isPendingCash(e.cashAccount);
              const tr = e.trackId ? trackById.get(e.trackId) : undefined;
              return (
                <tr key={e.id}>
                  <Td>
                    {canPost && (
                      <input
                        type="checkbox"
                        checked={sel.has(e.id)}
                        onChange={(ev) => {
                          const n = new Set(sel);
                          ev.target.checked ? n.add(e.id) : n.delete(e.id);
                          setSel(n);
                        }}
                      />
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">{fmtDate(e.date)}</Td>
                  <Td className="max-w-xs">
                    <div className="font-bold">{e.person || TYPE_LABEL[e.type]}</div>
                    {tr && <div className="text-xs font-bold text-brand-dark">{tr.name}</div>}
                    <div className="truncate text-xs text-muted">{e.notes}</div>
                  </Td>
                  <Td className="whitespace-nowrap">
                    <span className="ltr font-bold">{num(e.amount)}</span> {CURRENCY_LABEL[e.currency]}
                    {e.currency !== 'SAR' && (
                      <div className="text-xs text-muted">
                        ≈ {num(e.baseAmount ?? e.lines.filter((l) => l.debit).reduce((t, l) => t + lineBase(l, e.date), 0))} ر.س
                      </div>
                    )}
                  </Td>
                  <Td className="min-w-[12rem]">
                    {e.cashAccount ? (
                      <AccountPicker
                        value={boxes[e.id] || (pendingBox ? '' : e.cashAccount)}
                        onChange={(v) => setBoxes({ ...boxes, [e.id]: v })}
                        accounts={boxList}
                        placeholder={pendingBox ? 'معلق: اختر الصندوق' : ''}
                        className={pendingBox && !boxes[e.id] ? 'border-amber-400' : ''}
                      />
                    ) : (
                      <span className="text-sm text-muted">{TYPE_LABEL[e.type]}</span>
                    )}
                  </Td>
                  <Td className="text-sm">
                    <Badge>{SOURCE_LABEL[e.source]}</Badge>
                    <div className="text-xs text-muted">{e.by}</div>
                    {e.type === 'exchange' && <Badge tone="amber">مصارفة</Badge>}
                  </Td>
                  <Td className="whitespace-nowrap text-left">
                    {canPost && (e.type !== 'exchange' || leader) && (
                      <Button size="sm" onClick={() => approve(e)} busy={busy === e.id}>تثبيت</Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setOpen(e)}>فتح</Button>
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
      {open && <EntryForm entry={open} accounts={accounts} onClose={() => setOpen(null)} />}
    </>
  );
}
