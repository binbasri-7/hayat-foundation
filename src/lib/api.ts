import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import { db, secondaryApp, usernameToEmail } from './firebase';
import { logAudit } from './audit';
import { can } from './roles';
import {
  CURRENCY_LABEL,
  DEFAULT_DONOR_TEMPLATE,
  DEFAULT_REMINDER,
  TRACK_OP_LABEL,
  nextReportDateFrom,
  nowISO,
  num,
  today,
} from './format';
import { ACC, cashAccountFor, cutoffOf, isPendingCash, makeEntry, simpleLines } from './finance';
import { DEFAULT_TRACKS } from './tracks';
import { markDirty } from './session';
import type {
  AttendanceDay,
  Beneficiary,
  Debt,
  DebtPayment,
  Donor,
  DonorReportLog,
  Mark,
  NotifyTopic,
  Perm,
  Program,
  Role,
  Settings,
  Task,
  TrackDef,
  TrackKey,
  TrackOperation,
  UserProfile,
} from './types';

export const DEFAULT_SETTINGS: Settings = {
  orgName: 'مؤسسة حياة للتنمية والتعليم',
  orgNameEn: 'Hayat Foundation for Education and Development',
  licenseNo: '2024/659',
  tagline: 'نصنع الأثر… ببناء الإنسان والمجتمع',
  phone: '+967 777 471 497',
  email: 'info@hayat-foundation.com',
  website: 'www.hayat-foundation.com',
  address: 'سيئون – حضرموت – اليمن',
  paymentMethods: ['الصندوق الرئيسي', 'مصرف المشقاص', 'نقدا', 'تحويل بنكي'],
  defaultCurrency: 'SAR',
  cutoffDate: '2026-11-16',
  financeEnabled: true,
  idleMinutes: 5,
  donorReportTemplate: DEFAULT_DONOR_TEMPLATE,
  reminderText: DEFAULT_REMINDER,
};

type Actor = Pick<UserProfile, 'id' | 'name' | 'role'>;

const clean = <T>(o: T): T => JSON.parse(JSON.stringify(o));

/* ======================= الإشعارات ======================= */

export const TOPIC_ROLES: Record<NotifyTopic, Role[]> = {
  operations: ['president', 'executive_director', 'financial_manager', 'secretary'],
  finance: ['president', 'executive_director', 'financial_manager'],
  donors: ['president', 'executive_director', 'secretary', 'financial_manager'],
  debts: ['president', 'executive_director', 'financial_manager', 'secretary'],
  tasks: [],
};

export const TOPIC_LABEL: Record<NotifyTopic, string> = {
  operations: 'عمليات المسارات (شراء، صرف، دعم، أنشطة)',
  finance: 'المالية والصندوق الرئيسي والتثبيت',
  donors: 'المانحون وتذكيرات التقارير الدورية',
  debts: 'الموردون والديون والعهد وطلبات الصرف',
  tasks: 'المهام المسندة والمراجعات',
};

let usersCache: { at: number; list: UserProfile[] } | null = null;
export function clearUsersCache() {
  usersCache = null;
}

async function fetchUsers() {
  if (!usersCache || Date.now() - usersCache.at > 60_000) {
    const s = await getDocs(collection(db, 'users'));
    usersCache = { at: Date.now(), list: s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) })) };
  }
  return usersCache.list;
}

export async function notify(
  from: { id: string; name: string },
  topic: NotifyTopic,
  title: string,
  body: string,
  opts: { link?: string; users?: string[]; roles?: Role[] } = {}
) {
  try {
    const all = await fetchUsers();
    const roles = opts.roles || TOPIC_ROLES[topic];
    const to = new Set<string>(opts.users || []);
    all.filter((u) => u.active && roles.includes(u.role)).forEach((u) => to.add(u.id));
    to.delete(from.id);
    const recipients = all.filter((u) => to.has(u.id) && u.active && !(u.mute || []).includes(topic));
    if (!recipients.length) return;
    const b = writeBatch(db);
    const createdAt = nowISO();
    recipients.forEach((u) =>
      b.set(doc(collection(db, 'notifications')), {
        to: u.id,
        from: from.id,
        fromName: from.name,
        topic,
        title,
        body,
        link: opts.link || '',
        read: false,
        createdAt,
      })
    );
    await b.commit();
  } catch (e) {
    console.warn('notify failed', e);
  }
}

export const markRead = (id: string) => updateDoc(doc(db, 'notifications', id), { read: true });
export async function markAllRead(ids: string[]) {
  const b = writeBatch(db);
  ids.forEach((id) => b.update(doc(db, 'notifications', id), { read: true }));
  await b.commit();
}
export const setMute = (uid: string, mute: NotifyTopic[]) =>
  updateDoc(doc(db, 'users', uid), { mute, updatedAt: nowISO() });

/* ======================= المستخدمون والصلاحيات ======================= */

export async function createStaffUser(
  me: Actor,
  input: {
    name: string;
    username: string;
    password: string;
    role: Role;
    title?: string;
    phone?: string;
    customMode?: boolean;
    permissions?: Perm[];
    allowedTracks?: string[];
  }
) {
  const secAuth = getAuth(secondaryApp());
  const uname = input.username.trim().toLowerCase();
  const cred = await createUserWithEmailAndPassword(secAuth, usernameToEmail(uname), input.password);
  try {
    await setDoc(
      doc(db, 'users', cred.user.uid),
      clean({
        name: input.name.trim(),
        username: uname,
        role: input.role,
        title: input.title?.trim() || '',
        phone: input.phone?.trim() || '',
        active: true,
        customMode: !!input.customMode || input.role === 'custom',
        permissions: input.permissions || [],
        allowedTracks: input.allowedTracks?.length ? input.allowedTracks : ['*'],
        createdAt: nowISO(),
      })
    );
  } finally {
    await signOut(secAuth).catch(() => {});
  }
  clearUsersCache();
  markDirty();
  await logAudit(me, 'create', 'المستخدمون', `إنشاء حساب مستخدم: ${input.name} (${uname})`, { targetId: cred.user.uid });
  return cred.user.uid;
}

export async function updateUser(
  me: Actor,
  uid: string,
  patch: Partial<Pick<UserProfile, 'name' | 'role' | 'title' | 'phone' | 'active' | 'customMode' | 'permissions' | 'allowedTracks'>>
) {
  await updateDoc(doc(db, 'users', uid), clean({ ...patch, updatedAt: nowISO() }));
  clearUsersCache();
  markDirty();
  await logAudit(me, 'update', 'المستخدمون', `تحديث بيانات/صلاحيات المستخدم: ${patch.name || uid}`, { targetId: uid });
}

/* ======================= الإعدادات والمسارات ======================= */

export async function saveSettings(me: Actor, s: Partial<Settings>) {
  await setDoc(doc(db, 'settings', 'main'), clean({ ...s, updatedAt: nowISO() }), { merge: true });
  markDirty();
  await logAudit(me, 'update', 'الإعدادات', 'تحديث إعدادات المؤسسة');
}

export async function seedDefaultTracks() {
  const b = writeBatch(db);
  DEFAULT_TRACKS.forEach((t) => b.set(doc(db, 'tracks', t.id), clean(t), { merge: true }));
  await b.commit();
}

export async function saveTrack(me: Actor, t: TrackDef) {
  await setDoc(doc(db, 'tracks', t.id), clean({ ...t, updatedAt: nowISO() }), { merge: true });
  markDirty();
  await logAudit(me, 'update', 'المسارات', `حفظ بيانات المسار: ${t.name}`, { targetId: t.id, trackId: t.id });
}

/* ======================= البرامج والأنشطة والحلقات ======================= */

export async function saveProgram(me: Actor, p: Partial<Program> & { trackId: TrackKey; trackName: string; name: string }) {
  const { id, ...rest } = p;
  if (id) {
    await updateDoc(doc(db, 'programs', id), clean({ ...rest, updatedAt: nowISO() }));
    // تحديث اسم البرنامج في المستفيدين والعمليات المرتبطة به
    const [bSnap, opSnap] = await Promise.all([getDocs(collection(db, 'beneficiaries')), getDocs(collection(db, 'track_ops'))]);
    const batch = writeBatch(db);
    let count = 0;
    bSnap.docs.forEach((d) => {
      if (d.data().programId === id && d.data().programName !== p.name) {
        batch.update(d.ref, { programName: p.name });
        count++;
      }
    });
    opSnap.docs.forEach((d) => {
      if (d.data().programId === id && d.data().programName !== p.name) {
        batch.update(d.ref, { programName: p.name });
        count++;
      }
    });
    if (count > 0) await batch.commit();
    markDirty();
    await logAudit(me, 'update', 'البرامج والأنشطة', `تعديل برنامج: ${p.name} (${p.trackName})`, { targetId: id, trackId: p.trackId });
    return id;
  } else {
    const ref = await addDoc(
      collection(db, 'programs'),
      clean({
        ...rest,
        status: rest.status || 'running',
        targetBeneficiaries: Number(rest.targetBeneficiaries) || 0,
        startDate: rest.startDate || today(),
        createdAt: nowISO(),
        createdBy: me.name,
      })
    );
    markDirty();
    await logAudit(me, 'create', 'البرامج والأنشطة', `إضافة برنامج جديد: ${p.name} (${p.trackName})`, {
      targetId: ref.id,
      trackId: p.trackId,
    });
    return ref.id;
  }
}

export async function deleteProgram(me: Actor, p: Program) {
  await deleteDoc(doc(db, 'programs', p.id));
  markDirty();
  await logAudit(me, 'delete', 'البرامج والأنشطة', `حذف برنامج: ${p.name} (${p.trackName})`, { targetId: p.id, trackId: p.trackId });
}

/* ======================= المستفيدون والطلاب والمتطوعون ======================= */

export async function saveBeneficiary(
  me: Actor,
  b: Partial<Beneficiary> & { trackId: TrackKey; trackName: string; name: string }
) {
  const { id, ...rest } = b;
  if (id) {
    await updateDoc(doc(db, 'beneficiaries', id), clean({ ...rest, updatedAt: nowISO() }));
    markDirty();
    await logAudit(me, 'update', 'المستفيدون', `تعديل بيانات: ${b.name} (${b.trackName})`, { targetId: id, trackId: b.trackId });
    return id;
  } else {
    const ref = await addDoc(
      collection(db, 'beneficiaries'),
      clean({
        ...rest,
        kind: rest.kind || 'beneficiary',
        active: rest.active ?? true,
        createdAt: nowISO(),
        createdBy: me.name,
      })
    );
    markDirty();
    await logAudit(me, 'create', 'المستفيدون', `إضافة مستفيد/منتسب: ${b.name} (${b.trackName})`, {
      targetId: ref.id,
      trackId: b.trackId,
    });
    return ref.id;
  }
}

export async function deleteBeneficiary(me: Actor, b: Beneficiary) {
  await deleteDoc(doc(db, 'beneficiaries', b.id));
  markDirty();
  await logAudit(me, 'delete', 'المستفيدون', `حذف مستفيد: ${b.name} (${b.trackName})`, { targetId: b.id, trackId: b.trackId });
}

/* ======================= الحضور والتحضير اليومي ======================= */

export async function saveAttendanceMarks(
  me: Actor,
  trackId: TrackKey,
  programId: string,
  date: string,
  marks: Record<string, Mark>,
  note?: string
) {
  const id = `${programId}_${date}`;
  const data: Omit<AttendanceDay, 'id'> = {
    trackId,
    programId,
    date,
    marks,
    ...(note ? { note } : {}),
    updatedAt: nowISO(),
    updatedBy: me.name,
  };
  await setDoc(doc(db, 'attendance', id), clean(data));
  markDirty();
}

/* ======================= عمليات المسار ("الجانب على الجانب") ======================= */

/**
 * إنشاء عملية في المسار (شراء، طلب صرف، دعم داعم، أو دعم عيني)
 * وتنعكس تلقائيا ("الجانب على الجانب") في:
 * 1) سجل عمليات المسار track_ops
 * 2) المالية fin_entries (سند قبض للدعم أو سند صرف/قيد للشراء؛ معتمد إن نفذه المسؤول المالي/القيادة ومعلق إن نفذه مسؤول المسار/السكرتير)
 * 3) الديون والموردين debts (إن كان الشراء بالأجل على مورد أو طلب صرف بانتظار المحاسب)
 * 4) الإشعارات وسجل التدقيق
 */
export async function createTrackOperation(
  me: UserProfile,
  op: Omit<TrackOperation, 'id' | 'status' | 'createdBy' | 'createdById' | 'createdAt' | 'entryId' | 'debtId'>,
  track: TrackDef,
  settings: Settings
) {
  const opRef = doc(collection(db, 'track_ops'));
  const canPostDirect = can.postEntries(me);
  const linkedFinance = settings.financeEnabled !== false && op.date > cutoffOf(settings);
  let entryId: string | undefined;
  let debtId: string | undefined;
  let status: TrackOperation['status'] = 'pending';

  if (op.type === 'in_kind') {
    // الدعم العيني: إن كان له قيمة تقديرية يُنشأ له قيد مزدوج (إيراد دعم عيني ↔ مصروف توزيع عيني) للتوثيق المحاسبي
    status = canPostDirect ? 'completed' : 'pending';
    if (linkedFinance && op.amount > 0) {
      entryId = `op_${opRef.id}`;
      const posted = canPostDirect;
      const lines = [
        {
          account: ACC.inKindExpense,
          accountName: 'توزيعات الدعم العيني والحقائب والمستلزمات',
          currency: op.currency,
          debit: op.amount,
          credit: 0,
          trackId: op.trackId,
        },
        {
          account: ACC.inKindRevenue,
          accountName: 'دعم عيني مستلم (مقوّم)',
          currency: op.currency,
          debit: 0,
          credit: op.amount,
          trackId: op.trackId,
        },
      ];
      await setDoc(
        doc(db, 'fin_entries', entryId),
        makeEntry({
          type: 'journal',
          date: op.date,
          lines,
          trackId: op.trackId,
          donorId: op.donorId,
          restricted: true,
          person: op.party,
          notes: `دعم عيني (${op.trackName}): ${op.title}${op.quantity ? ` — ${op.quantity} ${op.unit || 'وحدة'}` : ''}`,
          ref: op.invoiceRef,
          source: 'track_op',
          status: posted ? 'posted' : 'draft',
          by: me.name,
          links: { trackOpId: opRef.id, donorId: op.donorId, programId: op.programId },
        })
      );
    }
  } else if (op.type === 'donation') {
    // دعم مالي وارد للمسار → يصب في الصندوق الرئيسي للمؤسسة ويُسجل لصالح المسار والمانح
    const method = op.method || 'الصندوق الرئيسي';
    const cash = cashAccountFor(method, settings);
    const posted = canPostDirect && !isPendingCash(cash);
    status = posted ? 'completed' : 'pending';
    if (linkedFinance && op.amount > 0) {
      entryId = `op_${opRef.id}`;
      const revAcc = track.revenueAccount || ACC.grantsRestricted;
      await runTransaction(db, async (tx) => {
        const cRef = doc(db, 'counters', 'fin');
        const cSnap = posted ? await tx.get(cRef) : null;
        const no = posted && cSnap?.exists() ? (cSnap.data().receipt as number) : undefined;
        if (posted && cSnap?.exists()) tx.update(cRef, { receipt: no! + 1 });
        tx.set(
          doc(db, 'fin_entries', entryId!),
          makeEntry({
            type: 'receipt',
            number: no,
            date: op.date,
            lines: simpleLines('in', cash, revAcc, op.amount, op.currency, {}, op.date, op.trackId),
            cashAccount: cash,
            trackId: op.trackId,
            donorId: op.donorId,
            restricted: true,
            person: op.party,
            notes: `دعم لمسار ${op.trackName}: ${op.title}${op.programName ? ' (' + op.programName + ')' : ''}`,
            ref: op.invoiceRef,
            source: op.donorId ? 'donor' : 'track_op',
            status: posted ? 'posted' : 'draft',
            by: me.name,
            links: { trackOpId: opRef.id, donorId: op.donorId, programId: op.programId },
          })
        );
      });
    }
  } else {
    // شراء أو طلب صرف لمسار
    const expAcc = track.expenseAccount || track.accountNumber || ACC.generalExpense;
    if (op.paymentMode === 'credit') {
      // شراء بالآجل على مورد ← يُنشئ التزاما في الديون (علينا للمورد) + قيد إثبات مصروف المسار مقابل المورد!
      const dRef = doc(collection(db, 'debts'));
      debtId = dRef.id;
      status = canPostDirect ? 'approved' : 'pending';
      await setDoc(
        dRef,
        clean({
          direction: 'out',
          party: op.party,
          trackId: op.trackId,
          amount: op.amount,
          currency: op.currency,
          reason: `${op.trackName} — ${op.title}${op.invoiceRef ? ' (فاتورة ' + op.invoiceRef + ')' : ''}`,
          account: ACC.debtsOut,
          date: op.date,
          status: 'open',
          payments: [],
          notes: op.notes || '',
          createdBy: me.name,
          createdAt: nowISO(),
        } satisfies Omit<Debt, 'id'>)
      );
      if (linkedFinance && op.amount > 0) {
        entryId = `op_${opRef.id}`;
        await setDoc(
          doc(db, 'fin_entries', entryId),
          makeEntry({
            type: 'journal',
            date: op.date,
            lines: [
              { account: expAcc, accountName: '', currency: op.currency, debit: op.amount, credit: 0, trackId: op.trackId },
              { account: ACC.debtsOut, accountName: 'موردون وذمم دائنة عامة', currency: op.currency, debit: 0, credit: op.amount },
            ],
            trackId: op.trackId,
            person: op.party,
            notes: `شراء آجل (${op.trackName}): ${op.title}`,
            ref: op.invoiceRef,
            source: 'track_op',
            status: canPostDirect ? 'posted' : 'draft',
            by: me.name,
            links: { trackOpId: opRef.id, debtId, programId: op.programId },
          })
        );
      }
    } else {
      // طلب صرف من الصندوق الرئيسي أو صرف مباشر
      const method = op.paymentMode === 'cash' ? 'نقدا' : op.method || 'الصندوق الرئيسي';
      const cash = op.paymentMode === 'request' ? ACC.mainBox : cashAccountFor(method, settings);
      const posted = canPostDirect && op.paymentMode !== 'request' && !isPendingCash(cash);
      status = posted ? 'completed' : 'pending';
      if (linkedFinance && op.amount > 0) {
        entryId = `op_${opRef.id}`;
        await runTransaction(db, async (tx) => {
          const cRef = doc(db, 'counters', 'fin');
          const cSnap = posted ? await tx.get(cRef) : null;
          const no = posted && cSnap?.exists() ? (cSnap.data().payment as number) : undefined;
          if (posted && cSnap?.exists()) tx.update(cRef, { payment: no! + 1 });
          tx.set(
            doc(db, 'fin_entries', entryId!),
            makeEntry({
              type: 'payment',
              number: no,
              date: op.date,
              lines: simpleLines('out', cash, expAcc, op.amount, op.currency, {}, op.date, op.trackId),
              cashAccount: cash,
              trackId: op.trackId,
              person: op.party,
              notes: `${TRACK_OP_LABEL[op.type]} (${op.trackName}): ${op.title}`,
              ref: op.invoiceRef,
              source: 'track_op',
              status: posted ? 'posted' : 'draft',
              by: me.name,
              links: { trackOpId: opRef.id, programId: op.programId },
            })
          );
        });
      }
    }
  }

  const record: Omit<TrackOperation, 'id'> = clean({
    ...op,
    ...(entryId ? { entryId } : {}),
    ...(debtId ? { debtId } : {}),
    status,
    createdBy: me.name,
    createdById: me.id,
    createdAt: nowISO(),
  });
  await setDoc(opRef, record);
  markDirty();

  const amtTxt = op.amount > 0 ? `${num(op.amount)} ${CURRENCY_LABEL[op.currency]}` : `${op.quantity || ''} ${op.unit || ''}`;
  await notify(
    { id: me.id, name: me.name },
    'operations',
    `${TRACK_OP_LABEL[op.type]} — ${op.trackName}`,
    `${op.title} (${op.party}) · ${amtTxt}${status === 'pending' ? ' · بانتظار التثبيت المالي' : ''}`,
    { link: status === 'pending' ? 'finance' : `tracks/${op.trackId}` }
  );
  await logAudit(
    me,
    'create',
    'عمليات المسارات',
    `${TRACK_OP_LABEL[op.type]} في ${op.trackName}: ${op.title} (${amtTxt})`,
    { targetId: opRef.id, trackId: op.trackId }
  );
  return opRef.id;
}

export async function updateInKindDistribution(me: Actor, op: TrackOperation, distributedQty: number) {
  const status: TrackOperation['status'] =
    op.quantity && distributedQty >= op.quantity ? 'completed' : op.status;
  await updateDoc(doc(db, 'track_ops', op.id), { distributedQty, status, updatedAt: nowISO() });
  markDirty();
  await logAudit(
    me,
    'update',
    'الدعم العيني',
    `تحديث الكمية الموزعة لـ (${op.title}): ${distributedQty} من ${op.quantity || 0}`,
    { targetId: op.id, trackId: op.trackId }
  );
}

export async function deleteTrackOperation(me: Actor, op: TrackOperation) {
  const b = writeBatch(db);
  if (op.entryId) {
    const eSnap = await getDoc(doc(db, 'fin_entries', op.entryId));
    if (eSnap.exists()) b.delete(doc(db, 'fin_entries', op.entryId));
  }
  if (op.debtId) {
    const dSnap = await getDoc(doc(db, 'debts', op.debtId));
    if (dSnap.exists()) b.delete(doc(db, 'debts', op.debtId));
  }
  b.delete(doc(db, 'track_ops', op.id));
  await b.commit();
  markDirty();
  await logAudit(me, 'delete', 'عمليات المسارات', `حذف عملية: ${op.title} (${op.trackName})`, {
    targetId: op.id,
    trackId: op.trackId,
  });
}

/* ======================= المانحون والداعمون والتقارير الدورية ======================= */

export async function saveDonor(me: Actor, d: Partial<Donor> & { name: string }) {
  const { id, ...rest } = d;
  const freq = rest.reportFrequency || 'monthly';
  const nextReportDate =
    freq === 'none'
      ? ''
      : rest.nextReportDate || nextReportDateFrom(rest.lastReportDate || today(), freq);

  if (id) {
    await updateDoc(doc(db, 'donors', id), clean({ ...rest, reportFrequency: freq, nextReportDate, updatedAt: nowISO() }));
    markDirty();
    await logAudit(me, 'update', 'المانحون والشركاء', `تحديث بيانات الداعم: ${d.name}`, { targetId: id });
    return id;
  } else {
    const ref = await addDoc(
      collection(db, 'donors'),
      clean({
        ...rest,
        kind: rest.kind || 'foundation',
        tier: rest.tier || 'major',
        reportFrequency: freq,
        nextReportDate,
        reportLogs: [],
        active: rest.active ?? true,
        createdAt: nowISO(),
        createdBy: me.name,
      })
    );
    markDirty();
    await logAudit(me, 'create', 'المانحون والشركاء', `إضافة داعم جديد: ${d.name}`, { targetId: ref.id });
    return ref.id;
  }
}

/** توثيق إرسال التقرير الدوري للداعم وترحيل موعد التذكير القادم تلقائيا (شهري / 3 أشهر / 6 أشهر / سنوي) */
export async function logDonorReportSent(
  me: Actor,
  donor: Donor,
  input: { date: string; periodLabel: string; channel: string; notes?: string; nextDateOverride?: string }
) {
  const entry: DonorReportLog = clean({
    id: 'rep_' + Date.now().toString(36),
    date: input.date,
    periodLabel: input.periodLabel,
    channel: input.channel,
    by: me.name,
    ...(input.notes ? { notes: input.notes } : {}),
  });
  const nextReportDate =
    input.nextDateOverride ||
    (donor.reportFrequency === 'none' ? '' : nextReportDateFrom(input.date, donor.reportFrequency));
  const reportLogs = [entry, ...(donor.reportLogs || [])];
  await updateDoc(doc(db, 'donors', donor.id), {
    lastReportDate: input.date,
    nextReportDate,
    reportLogs,
    updatedAt: nowISO(),
  });
  markDirty();
  await notify(
    { id: me.id, name: me.name },
    'donors',
    `تم إرسال التقرير الدوري إلى ${donor.name}`,
    `${input.periodLabel} (${input.channel})${nextReportDate ? ' · الموعد القادم: ' + nextReportDate : ''}`,
    { link: `donors/${donor.id}` }
  );
  await logAudit(
    me,
    'report_sent',
    'تقارير المانحين',
    `إرسال تقرير (${input.periodLabel}) إلى الداعم: ${donor.name} عبر ${input.channel}`,
    { targetId: donor.id }
  );
}

export async function deleteDonor(me: Actor, donor: Donor) {
  await deleteDoc(doc(db, 'donors', donor.id));
  markDirty();
  await logAudit(me, 'delete', 'المانحون والشركاء', `حذف داعم: ${donor.name}`, { targetId: donor.id });
}

/* ======================= الموردون والديون والعهد ======================= */

export const debtRemaining = (d: Pick<Debt, 'amount' | 'payments'>) =>
  Math.round((d.amount - (d.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0)) * 100) / 100;

export async function createDebt(
  me: Actor,
  d: Omit<Debt, 'id' | 'status' | 'payments' | 'createdBy' | 'createdAt' | 'disbursedEntryId'>,
  disburse: { now: boolean; cashAccount?: string; request?: boolean }
) {
  const ref = doc(collection(db, 'debts'));
  const data: Omit<Debt, 'id'> = {
    ...d,
    status: disburse.request ? 'requested' : 'open',
    payments: [],
    createdBy: me.name,
    createdAt: nowISO(),
  };
  await setDoc(ref, clean(data));
  if (disburse.now && disburse.cashAccount) {
    await disburseDebt(me, { id: ref.id, ...data }, disburse.cashAccount, d.date);
  }
  markDirty();
  const amount = `${num(d.amount)} ${CURRENCY_LABEL[d.currency]}`;
  await notify(
    { id: me.id, name: me.name },
    'debts',
    disburse.request
      ? `طلب صرف عهدة/مبلغ ${amount}`
      : d.direction === 'in'
        ? `عهدة/دين جديد لنا: ${amount}`
        : `مستحق مورد/دين علينا: ${amount}`,
    `${d.party} - ${d.reason}`,
    { link: 'finance' }
  );
  await logAudit(me, 'create', 'الديون والعهد', `تسجيل ${d.direction === 'in' ? 'عهدة/دين لنا' : 'مستحق علينا'}: ${d.party} (${amount})`, {
    targetId: ref.id,
    trackId: d.trackId,
  });
  return ref.id;
}

export async function disburseDebt(me: Actor, d: Debt, cashAccount: string, date: string) {
  const entryId = `debt_${d.id}_out`;
  await runTransaction(db, async (tx) => {
    const cRef = doc(db, 'counters', 'fin');
    const c = await tx.get(cRef);
    const number = c.exists() ? (c.data().payment as number) : undefined;
    if (c.exists()) tx.update(cRef, { payment: number! + 1 });
    tx.set(
      doc(db, 'fin_entries', entryId),
      makeEntry({
        type: 'payment',
        number,
        date,
        lines: simpleLines('out', cashAccount, d.account, d.amount, d.currency, {}, date, d.trackId),
        cashAccount,
        trackId: d.trackId,
        person: d.party,
        notes: `صرف عهدة/طلب: ${d.reason}`,
        source: 'debt',
        status: 'posted',
        by: me.name,
        links: { debtId: d.id },
      })
    );
    tx.update(doc(db, 'debts', d.id), { status: 'open', disbursedEntryId: entryId });
  });
  markDirty();
  await logAudit(me, 'approve', 'الديون والعهد', `صرف مبلغ ${num(d.amount)} ${CURRENCY_LABEL[d.currency]} إلى ${d.party}`, {
    targetId: d.id,
  });
}

export async function payDebt(me: Actor, d: Debt, p: Omit<DebtPayment, 'entryId' | 'by'>) {
  const n = (d.payments || []).length + 1;
  const entryId = `debt_${d.id}_${n}`;
  const payment: DebtPayment = { ...p, by: me.name, entryId };
  const remaining = debtRemaining({ amount: d.amount, payments: [...(d.payments || []), payment] });
  await runTransaction(db, async (tx) => {
    const cRef = doc(db, 'counters', 'fin');
    const c = await tx.get(cRef);
    const field = d.direction === 'in' ? 'receipt' : 'payment';
    const number = c.exists() ? (c.data()[field] as number) : undefined;
    if (c.exists()) tx.update(cRef, { [field]: number! + 1 });
    tx.set(
      doc(db, 'fin_entries', entryId),
      makeEntry({
        type: d.direction === 'in' ? 'receipt' : 'payment',
        number,
        date: p.date,
        lines: simpleLines(d.direction === 'in' ? 'in' : 'out', p.cashAccount, d.account, p.amount, d.currency, {}, p.date, d.trackId),
        cashAccount: p.cashAccount,
        trackId: d.trackId,
        person: d.party,
        notes: `${d.direction === 'in' ? 'تسوية/تحصيل عهدة' : 'سداد مستحق مورد'}: ${d.reason}${p.note ? ' - ' + p.note : ''}`,
        source: 'debt',
        status: 'posted',
        by: me.name,
        links: { debtId: d.id },
      })
    );
    tx.update(doc(db, 'debts', d.id), {
      payments: [...(d.payments || []), clean(payment)],
      status: remaining <= 0 ? 'closed' : 'open',
    });
  });
  markDirty();
  await logAudit(
    me,
    'update',
    'الديون والعهد',
    `${d.direction === 'in' ? 'تحصيل' : 'سداد'} ${num(p.amount)} ${CURRENCY_LABEL[d.currency]} — ${d.party}`,
    { targetId: d.id }
  );
}

export async function deleteDebt(me: Actor, d: Debt) {
  await deleteDoc(doc(db, 'debts', d.id));
  markDirty();
  await logAudit(me, 'delete', 'الديون والعهد', `حذف سجل دين/مورد: ${d.party}`, { targetId: d.id });
}

/* ======================= المهام ======================= */

export async function createTask(
  me: Actor,
  t: { title: string; details?: string; trackId?: TrackKey; assignee: UserProfile; dueDate?: string }
) {
  const ref = await addDoc(
    collection(db, 'tasks'),
    clean({
      title: t.title,
      details: t.details || '',
      ...(t.trackId ? { trackId: t.trackId } : {}),
      assignee: t.assignee.id,
      assigneeName: t.assignee.name,
      createdBy: me.id,
      createdByName: me.name,
      dueDate: t.dueDate || '',
      status: 'open',
      history: [{ at: nowISO(), by: me.name, action: 'إنشاء' }],
      createdAt: nowISO(),
    })
  );
  await notify({ id: me.id, name: me.name }, 'tasks', 'مهمة جديدة مسندة إليك', t.title, {
    users: [t.assignee.id],
    roles: [],
    link: '',
  });
  await logAudit(me, 'create', 'المهام', `إسناد مهمة (${t.title}) إلى ${t.assignee.name}`, { targetId: ref.id });
  return ref.id;
}

export async function submitTask(me: Actor, task: Task, note: string) {
  await updateDoc(doc(db, 'tasks', task.id), {
    status: 'submitted',
    doneNote: note,
    updatedAt: nowISO(),
    history: [...task.history, { at: nowISO(), by: me.name, action: 'تم الإنجاز', ...(note ? { note } : {}) }],
  });
  await notify({ id: me.id, name: me.name }, 'tasks', `أنجز ${me.name} مهمة بانتظار مراجعتك`, task.title, {
    users: [task.createdBy],
    roles: [],
  });
  await logAudit(me, 'update', 'المهام', `إعلان إنجاز مهمة: ${task.title}`, { targetId: task.id });
}

export async function reviewTask(me: Actor, task: Task, accept: boolean, note: string) {
  await updateDoc(doc(db, 'tasks', task.id), {
    status: accept ? 'done' : 'returned',
    reviewNote: note,
    updatedAt: nowISO(),
    history: [...task.history, { at: nowISO(), by: me.name, action: accept ? 'قبول' : 'إعادة للتعديل', ...(note ? { note } : {}) }],
  });
  await notify(
    { id: me.id, name: me.name },
    'tasks',
    accept ? 'قُبلت مهمتك' : 'أُعيدت مهمتك لتعديل إضافي',
    `${task.title}${note ? ' - ' + note : ''}`,
    { users: [task.assignee], roles: [] }
  );
  await logAudit(me, 'update', 'المهام', `${accept ? 'قبول' : 'إعادة'} مهمة: ${task.title}`, { targetId: task.id });
}

export async function deleteTask(me: Actor, task: Task) {
  await deleteDoc(doc(db, 'tasks', task.id));
  await logAudit(me, 'delete', 'المهام', `حذف مهمة: ${task.title}`, { targetId: task.id });
}
