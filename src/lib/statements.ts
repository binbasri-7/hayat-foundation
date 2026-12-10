/**
 * القوائم المالية للمؤسسة غير الربحية:
 * 1) ميزان المراجعة
 * 2) قائمة الأنشطة (الإيرادات والمنح والمصروفات — صافي الفائض أو العجز)
 * 3) قائمة المركز المالي وصافي الأصول
 * 4) التقرير المالي المقارن حسب مسارات المؤسسة السبعة
 */
import type { AccountKind, FinAccount, FinEntry, TrackDef, TrackKey } from './types';
import { kindOf, lineBase, summarizeByTrack } from './finance';

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface AccMove {
  open: number;
  debit: number;
  credit: number;
  close: number;
}

export function accountMoves(entries: FinEntry[], from: string, to: string) {
  const m = new Map<string, AccMove>();
  const get = (id: string) => {
    let x = m.get(id);
    if (!x) m.set(id, (x = { open: 0, debit: 0, credit: 0, close: 0 }));
    return x;
  };
  for (const e of entries) {
    if (e.status !== 'posted' || e.date > to) continue;
    for (const l of e.lines) {
      const b = lineBase(l, e.date);
      const x = get(l.account);
      if (e.date < from) x.open += l.debit ? b : -b;
      else if (l.debit) x.debit += b;
      else x.credit += b;
    }
  }
  m.forEach((x) => {
    x.open = r2(x.open);
    x.debit = r2(x.debit);
    x.credit = r2(x.credit);
    x.close = r2(x.open + x.debit - x.credit);
  });
  return m;
}

export function ancestorAt(id: string, level: number, map: Map<string, FinAccount>) {
  const chain: string[] = [id];
  let p = map.get(id)?.parent;
  while (p && chain.length < 12) {
    chain.unshift(p);
    p = map.get(p)?.parent;
  }
  return chain[Math.min(level, chain.length) - 1];
}

export interface TBRow {
  id: string;
  name: string;
  kind: AccountKind;
  openD: number;
  openC: number;
  debit: number;
  credit: number;
  closeD: number;
  closeC: number;
}

export function trialBalance(moves: Map<string, AccMove>, accounts: FinAccount[], level: number, names: Record<string, string> = {}) {
  const map = new Map(accounts.map((a) => [a.id, a]));
  const agg = new Map<string, AccMove>();
  moves.forEach((mv, id) => {
    const key = level > 0 ? ancestorAt(id, level, map) : id;
    const t = agg.get(key) || { open: 0, debit: 0, credit: 0, close: 0 };
    t.open += mv.open;
    t.debit += mv.debit;
    t.credit += mv.credit;
    t.close += mv.close;
    agg.set(key, t);
  });
  const rows: TBRow[] = [];
  agg.forEach((t, id) => {
    const open = r2(t.open);
    const close = r2(t.close);
    if (!open && !t.debit && !t.credit && !close) return;
    rows.push({
      id,
      name: map.get(id)?.name || names[id] || id,
      kind: map.get(id)?.kind || kindOf(id),
      openD: open > 0 ? open : 0,
      openC: open < 0 ? -open : 0,
      debit: r2(t.debit),
      credit: r2(t.credit),
      closeD: close > 0 ? close : 0,
      closeC: close < 0 ? -close : 0,
    });
  });
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const sum = (k: keyof TBRow) => r2(rows.reduce((s, r) => s + (r[k] as number), 0));
  const totals = {
    openD: sum('openD'),
    openC: sum('openC'),
    debit: sum('debit'),
    credit: sum('credit'),
    closeD: sum('closeD'),
    closeC: sum('closeC'),
  };
  const balanced = Math.abs(totals.debit - totals.credit) < 0.05 && Math.abs(totals.closeD - totals.closeC) < 0.05;
  return { rows, totals, balanced };
}

export interface Line {
  id: string;
  name: string;
  amount: number;
}

/** قائمة الأنشطة (الإيرادات والمنح مقابل المصروفات وتكاليف البرامج — الفائض أو العجز) */
export function incomeStatement(moves: Map<string, AccMove>, accounts: FinAccount[], level: number, names: Record<string, string> = {}) {
  const map = new Map(accounts.map((a) => [a.id, a]));
  const rev = new Map<string, number>();
  const exp = new Map<string, number>();
  moves.forEach((mv, id) => {
    const k = kindOf(id);
    if (k !== 'revenue' && k !== 'expense') return;
    const key = level > 0 ? ancestorAt(id, level, map) : id;
    if (k === 'revenue') rev.set(key, (rev.get(key) || 0) + mv.credit - mv.debit);
    else exp.set(key, (exp.get(key) || 0) + mv.debit - mv.credit);
  });
  const toLines = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([id, v]) => ({ id, name: map.get(id)?.name || names[id] || id, amount: r2(v) }))
      .filter((l) => Math.abs(l.amount) > 0.004)
      .sort((a, b) => a.id.localeCompare(b.id));
  const revenues = toLines(rev);
  const expenses = toLines(exp);
  const totalRevenue = r2(revenues.reduce((s, l) => s + l.amount, 0));
  const totalExpense = r2(expenses.reduce((s, l) => s + l.amount, 0));
  return { revenues, expenses, totalRevenue, totalExpense, net: r2(totalRevenue - totalExpense) };
}

/** قائمة المركز المالي وصافي الأصول */
export function balanceSheet(moves: Map<string, AccMove>, accounts: FinAccount[], level: number, names: Record<string, string> = {}) {
  const map = new Map(accounts.map((a) => [a.id, a]));
  const groups: Record<'asset' | 'liability' | 'equity', Map<string, number>> = {
    asset: new Map(),
    liability: new Map(),
    equity: new Map(),
  };
  let surplus = 0;
  moves.forEach((mv, id) => {
    const k = kindOf(id);
    if (k === 'revenue' || k === 'expense') {
      surplus += -mv.close;
      return;
    }
    const key = level > 0 ? ancestorAt(id, level, map) : id;
    const v = k === 'asset' ? mv.close : -mv.close;
    groups[k].set(key, (groups[k].get(key) || 0) + v);
  });
  const toLines = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([id, v]) => ({ id, name: map.get(id)?.name || names[id] || id, amount: r2(v) }))
      .filter((l) => Math.abs(l.amount) > 0.004)
      .sort((a, b) => a.id.localeCompare(b.id));
  const assets = toLines(groups.asset);
  const liabilities = toLines(groups.liability);
  const equity = toLines(groups.equity);
  const sum = (ls: Line[]) => r2(ls.reduce((s, l) => s + l.amount, 0));
  const totalAssets = sum(assets);
  const totalLiab = sum(liabilities);
  const totalEquity = sum(equity);
  surplus = r2(surplus);
  const totalLE = r2(totalLiab + totalEquity + surplus);
  return {
    assets,
    liabilities,
    equity,
    profit: surplus,
    totalAssets,
    totalLiab,
    totalEquity,
    totalLE,
    balanced: Math.abs(totalAssets - totalLE) < 0.05,
  };
}

export function tracksFinancialReport(
  entries: FinEntry[],
  from: string,
  to: string,
  tracks: TrackDef[],
  accountTrackMap: Record<string, TrackKey>
) {
  const periodEntries = entries.filter((e) => e.status === 'posted' && e.date >= from && e.date <= to);
  const byTrack = summarizeByTrack(periodEntries, accountTrackMap);
  const rows = tracks.map((t) => {
    const s = byTrack[t.id] || { supportSAR: 0, spentSAR: 0, netSAR: 0, count: 0 };
    return {
      trackId: t.id,
      name: t.name,
      accountNumber: t.accountNumber,
      supportSAR: s.supportSAR,
      spentSAR: s.spentSAR,
      netSAR: s.netSAR,
      count: s.count,
    };
  });
  const totals = {
    supportSAR: r2(rows.reduce((s, r) => s + r.supportSAR, 0)),
    spentSAR: r2(rows.reduce((s, r) => s + r.spentSAR, 0)),
    netSAR: r2(rows.reduce((s, r) => s + r.netSAR, 0)),
    count: rows.reduce((s, r) => s + r.count, 0),
  };
  return { rows, totals };
}
