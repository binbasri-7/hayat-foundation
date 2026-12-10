import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { UserProfile } from './types';
import { resetStore } from './store';
import { clearDirty } from './session';
import { logAudit } from './audit';
import { DEFAULT_TRACKS } from './tracks';
import { nowISO } from './format';

const IDLE_STORAGE_KEY = 'hayat:lastActivityAt';
/** مهلة عدم الاستخدام الافتراضية: 5 دقائق بالضبط */
export const DEFAULT_IDLE_MS = 5 * 60 * 1000;
export const IDLE_WARN_MS = 30 * 1000;

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  problem?: string;
  /** الثواني المتبقية قبل تسجيل الخروج التلقائي عند الاقتراب من 5 دقائق خمول */
  idleCountdown: number | null;
  keepAlive: () => void;
  logout: (reason?: 'manual' | 'idle') => Promise<void>;
}

const Ctx = createContext<AuthState>({
  user: null,
  profile: null,
  loading: true,
  idleCountdown: null,
  keepAlive: () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string>();
  const [idleCountdown, setIdleCountdown] = useState<number | null>(null);
  const profileRef = useRef<UserProfile | null>(null);
  const loggedLoginFor = useRef<string | null>(null);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const touchActivity = () => {
    const now = Date.now();
    try {
      localStorage.setItem(IDLE_STORAGE_KEY, String(now));
    } catch {
      /* تجاهل */
    }
    setIdleCountdown(null);
  };

  useEffect(() => {
    let unsubProfile: (() => void) | undefined;
    const unsub = onAuthStateChanged(auth, (u) => {
      unsubProfile?.();
      setUser(u);
      setProblem(undefined);
      if (!u) {
        setProfile(null);
        setLoading(false);
        setIdleCountdown(null);
        loggedLoginFor.current = null;
        resetStore();
        return;
      }
      touchActivity();
      setLoading(true);
      unsubProfile = onSnapshot(
        doc(db, 'users', u.uid),
        async (snap) => {
          if (!snap.exists()) {
            // إذا لم يكتمل الإعداد الأول بعد (بسبب تعارض لحظة الإنشاء الأول)، نكمل تهيئة الحساب القيادي تلقائيا
            try {
              const setupSnap = await getDoc(doc(db, 'meta', 'setup'));
              if (!setupSnap.exists()) {
                const uname = (u.email || '').split('@')[0] || 'admin';
                const savedName = localStorage.getItem('hayat:pendingSetupName') || uname;
                const savedTitle = localStorage.getItem('hayat:pendingSetupTitle') || 'رئيس المؤسسة';
                const b = writeBatch(db);
                b.set(doc(db, 'users', u.uid), {
                  name: savedName,
                  username: uname,
                  role: 'president',
                  title: savedTitle,
                  active: true,
                  allowedTracks: ['*'],
                  createdAt: nowISO(),
                });
                b.set(doc(db, 'meta', 'setup'), { done: true, at: nowISO() });
                await b.commit();
                const tb = writeBatch(db);
                DEFAULT_TRACKS.forEach((t) => tb.set(doc(db, 'tracks', t.id), JSON.parse(JSON.stringify(t))));
                await tb.commit().catch(() => {});
                return;
              }
            } catch {
              /* تجاهل */
            }
            setProfile(null);
            setProblem('هذا الحساب غير مضاف في النظام. تواصل مع إدارة المؤسسة.');
          } else {
            const p = { id: snap.id, ...snap.data() } as UserProfile;
            if (!p.active) {
              setProfile(null);
              setProblem('تم إيقاف هذا الحساب. تواصل مع إدارة المؤسسة.');
            } else {
              setProfile(p);
              // توثيق تسجيل الدخول مرة واحدة في بداية الجلسة
              const sessionKey = `hayat:loginLogged:${u.uid}`;
              if (loggedLoginFor.current !== u.uid && !sessionStorage.getItem(sessionKey)) {
                loggedLoginFor.current = u.uid;
                sessionStorage.setItem(sessionKey, '1');
                logAudit(p, 'login', 'الحسابات', `تسجيل دخول (${p.username})`);
              }
            }
          }
          setLoading(false);
        },
        () => {
          setProfile(null);
          setProblem('تعذر قراءة بيانات الحساب.');
          setLoading(false);
        }
      );
    });
    return () => {
      unsub();
      unsubProfile?.();
    };
  }, []);

  const logout = async (reason: 'manual' | 'idle' = 'manual') => {
    const p = profileRef.current;
    if (p) {
      try {
        sessionStorage.removeItem(`hayat:loginLogged:${p.id}`);
      } catch {
        /* تجاهل */
      }
      await logAudit(
        p,
        reason === 'idle' ? 'idle_logout' : 'logout',
        'الحسابات',
        reason === 'idle' ? 'تسجيل خروج تلقائي بعد 5 دقائق من عدم الاستخدام' : 'تسجيل خروج يدوي'
      );
    }
    setIdleCountdown(null);
    resetStore();
    clearDirty();
    await signOut(auth);
  };

  // مراقبة الخمول وتسجيل الخروج التلقائي بعد 5 دقائق من عدم الاستخدام
  useEffect(() => {
    if (!profile) return;
    touchActivity();
    let lastWrite = Date.now();
    const onEvent = () => {
      const now = Date.now();
      if (now - lastWrite > 2000) {
        lastWrite = now;
        try {
          localStorage.setItem(IDLE_STORAGE_KEY, String(now));
        } catch {
          /* تجاهل */
        }
      }
      setIdleCountdown((prev) => (prev !== null ? null : prev));
    };

    const events = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll', 'click'] as const;
    events.forEach((ev) => window.addEventListener(ev, onEvent, { passive: true }));

    const timer = window.setInterval(() => {
      let last = lastWrite;
      try {
        const stored = Number(localStorage.getItem(IDLE_STORAGE_KEY) || 0);
        if (stored > last) last = stored;
      } catch {
        /* تجاهل */
      }
      const elapsed = Date.now() - last;
      const remaining = DEFAULT_IDLE_MS - elapsed;
      if (remaining <= 0) {
        window.clearInterval(timer);
        logout('idle');
      } else if (remaining <= IDLE_WARN_MS) {
        setIdleCountdown(Math.ceil(remaining / 1000));
      } else {
        setIdleCountdown(null);
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, onEvent));
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  return (
    <Ctx.Provider value={{ user, profile, loading, problem, idleCountdown, keepAlive: touchActivity, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
