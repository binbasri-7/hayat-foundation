import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { AI_BY } from './roles';
import type { Balances, EntryType, FinAccount, FinEntry, Role } from './types';
import { applyEntries, BASE_ACCOUNTS, makeEntry, prevMonth, type EntryDraft } from './finance';
import { nowISO } from './format';
import { markDirty } from './session';
import { logAudit } from './audit';
import type { CurrencyDef } from './currency';

const counterField = (t: EntryType): 'receipt' | 'payment' | 'journal' =>
  t === 'receipt' ? 'receipt' : t === 'payment' ? 'payment' : 'journal';

export function actor(profile: { id: string; name: string; role: Role }) {
  const agent = profile.role === 'ai_agent';
  return { by: agent ? AI_BY : profile.name, agent };
}

export async function createEntry(d: EntryDraft, profile: { id: string; name: string; role: Role }): Promise<string> {
  const { by, agent } = actor(profile);
  const id = d.id || doc(collection(db, 'fin_entries')).id;
  await runTransaction(db, async (tx) => {
    const cRef = doc(db, 'counters', 'fin');
    const c = agent || d.status === 'draft' ? null : await tx.get(cRef);
    let number = d.number;
    if (number === undefined && c && c.exists()) {
      const f = counterField(d.type);
      number = c.data()[f] as number;
      tx.update(cRef, { [f]: number + 1 });
    }
    tx.set(
      doc(db, 'fin_entries', id),
      makeEntry({ ...d, number, by, status: agent ? 'draft' : d.status, source: d.source || 'manual' })
    );
  });
  markDirty();
  await logAudit(profile, 'create', 'المالية', `إنشاء ${d.type} بمبلغ ${d.lines[0]?.debit || d.lines[0]?.credit || 0} (${d.notes || ''})`, {
    targetId: id,
    trackId: d.trackId,
  });
  return id;
}

export async function updateEntry(e: FinEntry, d: EntryDraft, profile: { id: string; name: string; role: Role }) {
  const { by, agent } = actor(profile);
  const data = makeEntry({
    ...d,
    number: e.number,
    by: e.by,
    createdAt: e.createdAt,
    status: agent ? 'draft' : d.status,
    source: e.source,
  });
  await setDoc(doc(db, 'fin_entries', e.id), { ...data, updatedAt: nowISO(), ...(agent ? {} : { editedBy: by }) });
  markDirty();
  await logAudit(profile, 'update', 'المالية', `تعديل قيد مالي رقم ${e.number || e.id}`, {
    targetId: e.id,
    trackId: d.trackId || e.trackId,
  });
}

/**
 * تثبيت قيد معلق (مسودة): يأخذ رقمه المتسلسل، ويحدّث الصندوق إن تغير،
 * ويعكس حالة "معتمد/مكتمل" على عملية المسار المرتبطة (الجانب على الجانب).
 */
export async function approveEntry(
  id: string,
  profile: { id: string; name: string; role: Role },
  opts?: { cashAccount?: string }
) {
  await runTransaction(db, async (tx) => {
    const eRef = doc(db, 'fin_entries', id);
    const cRef = doc(db, 'counters', 'fin');
    const [e, c] = await Promise.all([tx.get(eRef), tx.get(cRef)]);
    const data = e.data() as FinEntry;
    const links = data.links || {};
    const opRef = links.trackOpId ? doc(db, 'track_ops', links.trackOpId) : null;
    const opSnap = opRef ? await tx.get(opRef) : null;

    const patch: Record<string, any> = { status: 'posted', approvedBy: profile.name, updatedAt: nowISO() };
    if (!data.number && c.exists()) {
      const f = counterField(data.type);
      patch.number = c.data()[f];
      tx.update(cRef, { [f]: (c.data()[f] as number) + 1 });
    }
    if (opts?.cashAccount && data.cashAccount && opts.cashAccount !== data.cashAccount) {
      patch.lines = data.lines.map((l) =>
        l.account === data.cashAccount ? { ...l, account: opts.cashAccount!, accountName: '' } : l
      );
      patch.accounts = [...new Set((patch.lines as FinEntry['lines']).map((l) => l.account))];
      patch.cashAccount = opts.cashAccount;
    }
    tx.update(eRef, patch);

    if (opRef && opSnap?.exists()) {
      tx.update(opRef, { status: 'completed', updatedAt: nowISO() });
    }
  });
  markDirty();
  await logAudit(profile, 'approve', 'المالية', `تثبيت واعتماد قيد مالي (${id})`, { targetId: id });
}

export async function deleteEntry(id: string, profile: { id: string; name: string; role: Role }) {
  await deleteDoc(doc(db, 'fin_entries', id));
  markDirty();
  await logAudit(profile, 'delete', 'المالية', `حذف قيد مالي (${id})`, { targetId: id });
}

/* ---------- دليل الحسابات ---------- */
export async function saveFinAccount(a: Omit<FinAccount, 'id'>, profile?: { id: string; name: string; role: Role }) {
  await setDoc(doc(db, 'fin_accounts', a.number), JSON.parse(JSON.stringify(a)));
  markDirty();
  if (profile) {
    await logAudit(profile, 'update', 'دليل الحسابات', `حفظ حساب: ${a.number} - ${a.name}`, { targetId: a.number });
  }
}

export async function ensureBaseAccounts(existing: Set<string>) {
  const missing = BASE_ACCOUNTS.filter((a) => !existing.has(a.number));
  if (!missing.length) return 0;
  const b = writeBatch(db);
  missing.forEach((a) => b.set(doc(db, 'fin_accounts', a.number), JSON.parse(JSON.stringify(a))));
  await b.commit();
  return missing.length;
}

export async function ensureCounters(init: { receipt: number; payment: number; journal: number }) {
  const ref = doc(db, 'counters', 'fin');
  const s = await getDoc(ref);
  if (!s.exists()) await setDoc(ref, init);
  else {
    const cur = s.data() as typeof init;
    const next = {
      receipt: Math.max(cur.receipt || 1, init.receipt),
      payment: Math.max(cur.payment || 1, init.payment),
      journal: Math.max(cur.journal || 1, init.journal),
    };
    if (next.receipt !== cur.receipt || next.payment !== cur.payment || next.journal !== cur.journal) await setDoc(ref, next);
  }
}

/* ---------- إقفال الأشهر ---------- */

export async function lockMonth(m: string, profile: { id: string; name: string; role: Role }) {
  const prev = prevMonth(m);
  const prevSnap = await getDoc(doc(db, 'fin_months', prev));
  let base: Balances = {};
  if (prevSnap.exists() && prevSnap.data().locked) base = prevSnap.data().closing || {};
  else {
    const before = await getDocs(query(collection(db, 'fin_entries'), where('month', '<', m)));
    if (!before.empty) throw new Error(`يجب إقفال الشهر السابق (${prev}) أولا.`);
  }
  const entries = await getDocs(query(collection(db, 'fin_entries'), where('month', '==', m)));
  const list = entries.docs.map((d) => d.data() as FinEntry);
  const drafts = list.filter((e) => e.status === 'draft').length;
  if (drafts) throw new Error(`في هذا الشهر ${drafts} مسودة غير معتمدة. اعتمدها أو احذفها قبل الإقفال.`);
  const closing = applyEntries(base, list);
  await setDoc(doc(db, 'fin_months', m), { locked: true, lockedBy: profile.name, lockedAt: nowISO(), closing });
  markDirty();
  await logAudit(profile, 'lock_month', 'إقفال الأشهر', `إقفال الشهر المالي ${m}`, { targetId: m });
}

export async function unlockMonth(m: string, lockedMonths: string[], profile: { id: string; name: string; role: Role }) {
  const b = writeBatch(db);
  lockedMonths.filter((x) => x >= m).forEach((x) => b.update(doc(db, 'fin_months', x), { locked: false }));
  await b.commit();
  markDirty();
  await logAudit(profile, 'unlock_month', 'إقفال الأشهر', `فتح الشهر المالي المقفل ${m} وما بعده`, { targetId: m });
}

/* ---------- كتابة جماعية ---------- */

export async function writeEntries(
  items: { id: string; data: Omit<FinEntry, 'id'> }[],
  existingIds: Set<string>,
  onProgress?: (done: number, total: number) => void
) {
  const todo = items.filter((i) => !existingIds.has(i.id));
  let done = 0;
  const CHUNK = 8;
  for (let i = 0; i < todo.length; i += CHUNK) {
    await Promise.all(
      todo.slice(i, i + CHUNK).map(async (it) => {
        await setDoc(doc(db, 'fin_entries', it.id), JSON.parse(JSON.stringify(it.data)));
        done++;
      })
    );
    onProgress?.(done, todo.length);
  }
  markDirty();
  return { written: done, skipped: items.length - todo.length };
}

export async function existingEntryIds(filter?: [string, string]) {
  const q = filter ? query(collection(db, 'fin_entries'), where(filter[0], '==', filter[1])) : collection(db, 'fin_entries');
  const s = await getDocs(q);
  return new Set(s.docs.map((d) => d.id));
}

export async function reserveNumbers(need: { receipt: number; payment: number; journal: number }) {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, 'counters', 'fin');
    const s = await tx.get(ref);
    if (!s.exists()) {
      const init = { receipt: 1 + need.receipt, payment: 1 + need.payment, journal: 1 + need.journal };
      tx.set(ref, init);
      return { receipt: 1, payment: 1, journal: 1 };
    }
    const c = s.data() as { receipt: number; payment: number; journal: number };
    tx.update(ref, { receipt: c.receipt + need.receipt, payment: c.payment + need.payment, journal: c.journal + need.journal });
    return { ...c };
  });
}

/* ---------- دليل العملات ---------- */

export async function saveCurrency(c: CurrencyDef, profile?: { id: string; name: string; role: Role }) {
  const { id, ...data } = c;
  await setDoc(doc(db, 'currencies', id || c.code), JSON.parse(JSON.stringify({ ...data, updatedAt: nowISO() })));
  markDirty();
  if (profile) {
    await logAudit(profile, 'update', 'دليل العملات', `تحديث عملة/سعر صرف: ${c.name} (${c.code})`, { targetId: c.code });
  }
}

export async function seedCurrencies(list: CurrencyDef[]) {
  const b = writeBatch(db);
  list.forEach(({ id, ...c }) => b.set(doc(db, 'currencies', id), JSON.parse(JSON.stringify(c))));
  await b.commit();
}
