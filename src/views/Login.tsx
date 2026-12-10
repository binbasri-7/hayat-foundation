import { useEffect, useState, type FormEvent } from 'react';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { auth, db, usernameToEmail, validUsername } from '../lib/firebase';
import { DEFAULT_TRACKS } from '../lib/tracks';
import { nowISO } from '../lib/format';
import { Button, Field, Input, Select, errorText } from '../ui';

export default function Login() {
  const [setupNeeded, setSetupNeeded] = useState<boolean | null>(null);
  const [name, setName] = useState('');
  const [initRole, setInitRole] = useState<'president' | 'executive_director'>('president');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getDoc(doc(db, 'meta', 'setup'))
      .then((s) => setSetupNeeded(!s.exists()))
      .catch(() => setSetupNeeded(false));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validUsername(username)) return setError('اسم المستخدم بالأحرف الإنجليزية الصغيرة والأرقام فقط (3 أحرف على الأقل).');
    setBusy(true);
    try {
      if (setupNeeded) {
        if (name.trim().length < 2) throw new Error('اكتب الاسم الكامل.');
        if (password.length < 6) throw new Error('كلمة المرور 6 أحرف على الأقل.');
        const fullName = name.trim();
        const roleTitle = initRole === 'executive_director' ? 'المدير التنفيذي' : 'رئيس المؤسسة';
        try {
          localStorage.setItem('hayat:pendingSetupName', fullName);
          localStorage.setItem('hayat:pendingSetupTitle', roleTitle);
        } catch {
          /* تجاهل */
        }
        const cred = await createUserWithEmailAndPassword(auth, usernameToEmail(username), password);
        const b = writeBatch(db);
        b.set(doc(db, 'users', cred.user.uid), {
          name: fullName,
          username: username.trim().toLowerCase(),
          role: 'president',
          title: roleTitle,
          active: true,
          allowedTracks: ['*'],
          createdAt: nowISO(),
        });
        b.set(doc(db, 'meta', 'setup'), { done: true, at: nowISO() });
        await b.commit();
        // تثبيت المسارات السبعة في عملية منفصلة بعد اعتماد مستند المستخدم القيادي
        const tb = writeBatch(db);
        DEFAULT_TRACKS.forEach((t) => tb.set(doc(db, 'tracks', t.id), JSON.parse(JSON.stringify(t))));
        await tb.commit().catch(() => {});
      } else {
        await signInWithEmailAndPassword(auth, usernameToEmail(username), password);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/logo.png" alt="مؤسسة حياة" className="h-24 w-24 object-contain" />
          <h1 className="mt-3 text-xl font-extrabold text-brand-dark">مؤسسة حياة للتنمية والتعليم</h1>
          <p className="mt-1 text-xs font-bold text-brand">«نصنع الأثر… ببناء الإنسان والمجتمع»</p>
          <p className="mt-0.5 text-xs text-muted">النظام المؤسسي والمالي ونظام الحوكمة · ترخيص 2024/659</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-sm">
          {setupNeeded && (
            <div className="rounded-lg bg-brand-soft p-3 text-sm font-bold text-brand-dark">
              الإعداد الأول للمؤسسة: أنشئ حساب القيادة الأول (رئيس المؤسسة / المدير التنفيذي). بعدها يمكنك إضافة بقية الكادر والمستشارين ومسؤولي المسارات.
            </div>
          )}
          {setupNeeded && (
            <>
              <Field label="الاسم الكامل">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: أ. علي جديد الحبشي" />
              </Field>
              <Field label="الصفة القيادية">
                <Select value={initRole} onChange={(e) => setInitRole(e.target.value as any)}>
                  <option value="president">رئيس المؤسسة</option>
                  <option value="executive_director">المدير التنفيذي</option>
                </Select>
              </Field>
            </>
          )}
          <Field label="اسم المستخدم">
            <Input
              className="ltr"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
          <Field label="كلمة المرور">
            <Input
              type="password"
              className="ltr"
              autoComplete={setupNeeded ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && <div className="text-sm font-bold text-red-600">{error}</div>}
          <Button type="submit" className="w-full" busy={busy} disabled={setupNeeded === null}>
            {setupNeeded ? 'إنشاء حساب القيادة وتفعيل النظام' : 'تسجيل الدخول'}
          </Button>
          <p className="text-center text-[11px] text-muted">
            حماية أمنية: يتم تسجيل الخروج تلقائيا بعد 5 دقائق من عدم الاستخدام، وتُوثّق جميع العمليات في سجل التدقيق.
          </p>
        </form>
      </div>
    </div>
  );
}
