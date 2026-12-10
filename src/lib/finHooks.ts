import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useCollection } from './store';
import { applyEntries } from './finance';
import { currenciesVersion, onCurrenciesChange, setCurrencies, type CurrencyDef } from './currency';
import { ARCHIVE_ACCOUNT_TO_TRACK } from './tracks';
import type { Balances, FinAccount, FinEntry, FinMonth, TrackKey } from './types';

export function useFinAccounts() {
  const q = useCollection<FinAccount>('fin_accounts');
  const list = useMemo(() => [...q.data].sort((a, b) => a.number.localeCompare(b.number)), [q.data]);
  const map = useMemo(() => new Map(list.map((a) => [a.id, a])), [list]);
  const leaves = useMemo(() => list.filter((a) => !a.group), [list]);
  const cash = useMemo(() => list.filter((a) => a.cash && !a.group), [list]);
  const names = useMemo(() => Object.fromEntries(list.map((a) => [a.id, a.name])), [list]);
  const trackMap = useMemo(() => {
    const out: Record<string, TrackKey> = { ...ARCHIVE_ACCOUNT_TO_TRACK };
    list.forEach((a) => {
      if (a.trackId) out[a.id] = a.trackId;
    });
    return out;
  }, [list]);
  return { ...q, list, map, leaves, cash, names, trackMap };
}

export function useFinMonths() {
  const q = useCollection<FinMonth>('fin_months');
  const map = useMemo(() => new Map(q.data.map((m) => [m.id, m])), [q.data]);
  const lastLocked = useMemo(
    () => q.data.filter((m) => m.locked).map((m) => m.id).sort().pop() || null,
    [q.data]
  );
  return { ...q, map, lastLocked };
}

export function useBalances(enabled = true) {
  const months = useFinMonths();
  const last = months.lastLocked;
  const ready = enabled && !months.loading;
  const open = useCollection<FinEntry>('fin_entries', last ? [['month', '>', last]] : [], ready);
  const balances: Balances = useMemo(
    () => applyEntries((last && months.map.get(last)?.closing) || {}, open.data),
    [last, months.map, open.data]
  );
  return {
    balances,
    loading: months.loading || open.loading,
    lastLocked: last,
    openEntries: open.data,
    error: open.error || months.error,
  };
}

export const useMonthEntries = (month: string, enabled = true) =>
  useCollection<FinEntry>('fin_entries', [['month', '==', month]], enabled && !!month);

export const useYearEntries = (year: string, enabled = true) =>
  useCollection<FinEntry>('fin_entries', [['month', '>=', `${year}-01`], ['month', '<=', `${year}-12`]], enabled && !!year);

export const useDrafts = (enabled = true) => useCollection<FinEntry>('fin_entries', [['status', '==', 'draft']], enabled);

export const useAccountEntries = (account: string) =>
  useCollection<FinEntry>('fin_entries', [['accounts', 'array-contains', account]], !!account);

export function useCurrencySync(enabled: boolean) {
  const q = useCollection<CurrencyDef>('currencies', [], enabled);
  useEffect(() => {
    if (q.data.length) setCurrencies(q.data);
  }, [q.data]);
  return useSyncExternalStore(onCurrenciesChange, currenciesVersion);
}
