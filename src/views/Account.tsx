import { useState } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { ROLE_LABELS } from '../lib/roles';
import { TOPIC_LABEL, setMute } from '../lib/api';
import { nowISO } from '../lib/format';
import { logAudit } from '../lib/audit';
import type { NotifyTopic } from '../lib/types';
import { Badge, Button, Card, Field, Input, PageHeader, errorText, toast } from '../ui';

export default function AccountView() {
  const { profile } = useAuth();
  const [name, setName] = useState(profile?.name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [busyInfo, setBusyInfo] = useState(false);
  const [busyPass, setBusyPass] = useState(false);
  const [permState, setPermState] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  if (!profile) return null;

  const saveInfo = async () => {
    if (name.trim().length < 2) return toast('اكتب الاسم الكامل', true);
    setBusyInfo(true);
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        name: name.trim(),
        phone: phone.trim(),
        updatedAt: nowISO(),
      });
      await logAudit(profile, 'update', 'حسابي', 'تحديث البيانات الشخصية');
      toast('تم حفظ بياناتك');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusyInfo(false);
    }
  };

  const changePass = async () => {
    if (!oldPass || newPass.length < 6) return toast('كلمة المرور الجديدة 6 أحرف على الأقل', true);
    if (!auth.currentUser?.email) return;
    setBusyPass(true);
    try {
      const cred = EmailAuthProvider.credential(auth.currentUser.email, oldPass);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, newPass);
      setOldPass('');
      setNewPass('');
      await logAudit(profile, 'update', 'حسابي', 'تغيير كلمة المرور');
      toast('تم تغيير كلمة المرور بنجاح');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusyPass(false);
    }
  };

  const toggleTopic = async (topic: NotifyTopic) => {
    const muted = new Set(profile.mute || []);
    muted.has(topic) ? muted.delete(topic) : muted.add(topic);
    try {
      await setMute(profile.id, [...muted]);
    } catch (e) {
      toast(errorText(e), true);
    }
  };

  const enableBrowserNotifications = async () => {
    if (!('Notification' in window)) return toast('المتصفح لا يدعم إشعارات الجهاز', true);
    const res = await Notification.requestPermission();
    setPermState(res);
    if (res === 'granted') toast('تم تفعيل إشعارات الجهاز');
    else toast('لم يُسمح بالإشعارات من إعدادات المتصفح', true);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="حسابي وإعداداتي الشخصية" subtitle={`اسم المستخدم: ${profile.username} · الصلاحية: ${ROLE_LABELS[profile.role]}`} />

      <Card className="p-5">
        <div className="mb-4 font-extrabold">البيانات الشخصية</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الاسم">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="رقم الجوال">
            <Input className="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        <div className="mt-4">
          <Button onClick={saveInfo} busy={busyInfo}>حفظ البيانات</Button>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-4 font-extrabold">تغيير كلمة المرور</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="كلمة المرور الحالية">
            <Input type="password" className="ltr" value={oldPass} onChange={(e) => setOldPass(e.target.value)} />
          </Field>
          <Field label="كلمة المرور الجديدة (6 أحرف على الأقل)">
            <Input type="password" className="ltr" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
          </Field>
        </div>
        <div className="mt-4">
          <Button variant="outline" onClick={changePass} busy={busyPass}>تحديث كلمة المرور</Button>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold">تفضيلات الإشعارات</div>
            <div className="text-xs text-muted">اختر المواضيع التي ترغب باستلام إشعاراتها داخل النظام وعلى الجهاز.</div>
          </div>
          {permState === 'granted' ? (
            <Badge tone="green">إشعارات الجهاز مفعلة</Badge>
          ) : (
            <Button size="sm" variant="outline" onClick={enableBrowserNotifications}>تفعيل إشعارات الجهاز</Button>
          )}
        </div>
        <div className="space-y-2">
          {(Object.entries(TOPIC_LABEL) as [NotifyTopic, string][]).map(([k, label]) => {
            const enabled = !(profile.mute || []).includes(k);
            return (
              <label key={k} className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                <input type="checkbox" checked={enabled} onChange={() => toggleTopic(k)} />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
