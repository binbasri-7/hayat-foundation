import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from './lib/auth';
import { isConfigured } from './lib/firebase';
import { can, isReadOnlyRole, ROLE_LABELS } from './lib/roles';
import { go, useRoute } from './lib/hooks';
import { useCurrencySync } from './lib/finHooks';
import { downloadBackup } from './lib/backup';
import { isDirty, onDirtyChange } from './lib/session';
import type { UserProfile } from './lib/types';
import { Badge, Button, Modal, Toaster, cx, errorText, toast } from './ui';
import Login from './views/Login';
import Dashboard from './views/Dashboard';
import Tracks from './views/Tracks';
import TrackDetail from './views/TrackDetail';
import Beneficiaries from './views/Beneficiaries';
import Donors from './views/Donors';
import Finance from './views/finance/Finance';
import Currencies from './views/finance/Currencies';
import AuditLogs from './views/AuditLogs';
import Users from './views/Users';
import SettingsView from './views/Settings';
import AccountView from './views/Account';
import Manual from './views/Manual';
import { Bell, NotificationWatcher } from './views/Notifications';

interface NavItem {
  key: string;
  label: string;
  show: (u: UserProfile) => boolean;
}

const NAV: NavItem[] = [
  { key: '', label: 'الرئيسية والحوكمة', show: () => true },
  { key: 'tracks', label: 'المسارات السبعة', show: (u) => can.viewTracks(u) },
  { key: 'beneficiaries', label: 'المستفيدون والمتطوعون', show: (u) => can.viewTracks(u) },
  { key: 'donors', label: 'المانحون والتقارير', show: (u) => can.viewDonors(u) },
  { key: 'finance', label: 'المالية والصندوق الرئيسي', show: (u) => can.accounting(u) },
  { key: 'currencies', label: 'دليل العملات', show: (u) => can.accounting(u) },
  { key: 'audit', label: 'سجل التدقيق والرقابة', show: (u) => can.viewAudit(u) },
  { key: 'users', label: 'المستخدمون والصلاحيات', show: (u) => can.manageUsers(u) },
  { key: 'settings', label: 'الإعدادات', show: (u) => can.settings(u) },
  { key: 'manual', label: 'دليل الاستخدام', show: () => true },
  { key: 'account', label: 'حسابي', show: () => true },
];

function Splash({ text }: { text?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-white p-6 text-center">
      <img src="/logo.png" alt="مؤسسة حياة" className="h-20 w-20 object-contain" />
      <div className="max-w-md text-muted">{text || 'جار التحميل…'}</div>
    </div>
  );
}

export default function App() {
  const { user, profile, loading, problem, idleCountdown, keepAlive, logout } = useAuth();
  useCurrencySync(!!profile);
  const route = useRoute();
  const [menu, setMenu] = useState(false);
  const [askBackup, setAskBackup] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const dirty = useSyncExternalStore(onDirtyChange, isDirty);
  const backupRole = can.backup(profile);

  useEffect(() => {
    if (!backupRole || !dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [backupRole, dirty]);

  const requestLogout = () => (backupRole && dirty ? setAskBackup(true) : logout('manual'));

  const backupThenLogout = async () => {
    if (!profile) return;
    setBackingUp(true);
    try {
      await downloadBackup(profile);
      toast('تم تنزيل النسخة الاحتياطية');
      await logout('manual');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBackingUp(false);
      setAskBackup(false);
    }
  };

  if (!isConfigured)
    return (
      <Splash text="لم يتم ربط النظام بمشروع Firebase السحابي بعد. ضع إعدادات المشروع في src/lib/firebaseConfig.ts أو شغّله محليا بوضع المحاكي VITE_EMULATOR=1." />
    );
  if (loading) return <Splash />;
  if (!user) return (<><Login /><Toaster /></>);
  if (!profile)
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-white p-6 text-center">
        <img src="/logo.png" alt="" className="h-20 w-20 object-contain" />
        <p className="font-bold">{problem}</p>
        <Button variant="outline" onClick={() => logout('manual')}>تسجيل الخروج</Button>
      </div>
    );

  const items = NAV.filter((n) => n.show(profile));
  const section = route[0] || '';
  const allowed = items.some((i) => i.key === section);

  let page;
  if (!allowed) page = <Dashboard />;
  else if (section === 'tracks') page = route[1] ? <TrackDetail id={route[1]} /> : <Tracks />;
  else if (section === 'beneficiaries') page = <Beneficiaries />;
  else if (section === 'donors') page = <Donors id={route[1]} />;
  else if (section === 'finance') page = <Finance />;
  else if (section === 'currencies') page = <Currencies />;
  else if (section === 'audit') page = <AuditLogs />;
  else if (section === 'users') page = <Users />;
  else if (section === 'settings') page = <SettingsView />;
  else if (section === 'manual') page = <Manual />;
  else if (section === 'account') page = <AccountView />;
  else page = <Dashboard />;

  const nav = (
    <nav className="flex flex-col gap-1">
      {items.map((i) => (
        <a
          key={i.key}
          href={`#/${i.key}`}
          onClick={() => setMenu(false)}
          className={cx(
            'rounded-lg px-3.5 py-2 text-[14.5px] font-bold transition-colors',
            section === i.key || (!allowed && i.key === '')
              ? 'bg-brand-soft text-brand-dark'
              : 'text-ink-2 hover:bg-paper hover:text-ink'
          )}
        >
          {i.label}
        </a>
      ))}
    </nav>
  );

  const userBox = (
    <div className="border-t border-line pt-3">
      <div className="flex items-center justify-between gap-1 px-1">
        <div className="truncate text-sm font-bold">{profile.name}</div>
        {isReadOnlyRole(profile) && <Badge tone="purple">رقابة</Badge>}
      </div>
      <div className="px-1 text-xs text-muted">{profile.title || ROLE_LABELS[profile.role]}</div>
      <button
        onClick={requestLogout}
        className="mt-2.5 w-full rounded-lg border border-line py-2 text-sm font-bold text-ink-2 hover:border-ink cursor-pointer"
      >
        تسجيل الخروج
      </button>
    </div>
  );

  const brand = (
    <button onClick={() => go('')} className="flex items-center gap-3 text-right cursor-pointer">
      <img src="/logo.png" alt="مؤسسة حياة" className="h-11 w-11 object-contain" />
      <div className="leading-tight">
        <div className="text-[15px] font-extrabold text-brand-dark">مؤسسة حياة</div>
        <div className="text-xs font-bold text-brand">للتنمية والتعليم</div>
      </div>
    </button>
  );

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col justify-between overflow-y-auto border-l border-line bg-white p-4 lg:flex">
        <div className="flex flex-col gap-4">
          {brand}
          <Bell />
          {nav}
        </div>
        {userBox}
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-white/95 px-4 py-2.5 backdrop-blur lg:hidden">
        {brand}
        <div className="flex items-center gap-2">
          <Bell compact />
          <Button variant="outline" size="sm" onClick={() => setMenu(true)}>القائمة</Button>
        </div>
      </header>

      {menu && (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onClick={() => setMenu(false)}>
          <div
            className="absolute inset-y-0 right-0 flex w-72 flex-col justify-between overflow-y-auto bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between">
                {brand}
                <button className="text-sm font-bold text-muted" onClick={() => setMenu(false)}>إغلاق</button>
              </div>
              {nav}
            </div>
            {userBox}
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-6xl">{page}</div>
      </main>

      {/* تنبيه الخروج التلقائي عند اقتراب مرور 5 دقائق بدون استخدام */}
      {idleCountdown !== null && (
        <Modal
          title="تنبيه أمان: عدم نشاط لمدة 5 دقائق"
          onClose={keepAlive}
          footer={
            <>
              <Button variant="outline" onClick={() => logout('idle')}>تسجيل الخروج الآن</Button>
              <Button onClick={keepAlive}>البقاء متصلا ومتابعة العمل</Button>
            </>
          }
        >
          <p className="text-[15px] leading-relaxed">
            لم يتم رصد أي استخدام للنظام منذ قرابة 5 دقائق. حفاظا على أمان بيانات المؤسسة سيتم تسجيل خروجك تلقائيا خلال{' '}
            <b className="text-lg text-red-600">{idleCountdown}</b> ثانية.
          </p>
        </Modal>
      )}

      {askBackup && (
        <Modal
          title="تذكير النسخة الاحتياطية قبل الخروج"
          onClose={() => setAskBackup(false)}
          footer={
            <>
              <Button variant="outline" onClick={() => setAskBackup(false)}>إلغاء</Button>
              <Button variant="outline" onClick={() => { setAskBackup(false); logout('manual'); }}>خروج بدون نسخة</Button>
              <Button onClick={backupThenLogout} busy={backingUp}>تنزيل النسخة ثم الخروج</Button>
            </>
          }
        >
          <p className="text-[15px]">أُجريت تعديلات في هذه الجلسة ولم تُنزَّل لها نسخة احتياطية بعد.</p>
          <p className="mt-2 text-sm text-muted">تُنزل النسخة ملفين: JSON للاستعادة و Excel للقراءة والحوكمة.</p>
        </Modal>
      )}

      <NotificationWatcher />
      <Toaster />
    </div>
  );
}
