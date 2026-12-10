import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useUsers } from '../lib/hooks';
import { useTracks } from '../lib/tracks';
import { PERM_LABELS, ROLES, ROLE_DEFAULT_PERMS, ROLE_DESCRIPTIONS, ROLE_LABELS } from '../lib/roles';
import { createStaffUser, updateUser } from '../lib/api';
import { validUsername } from '../lib/firebase';
import type { Perm, Role, UserProfile } from '../lib/types';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Table, Td, cx, errorText, toast } from '../ui';

export default function Users() {
  const { profile } = useAuth();
  const users = useUsers();
  const { byId: trackById } = useTracks(profile);
  const [form, setForm] = useState<UserProfile | 'new' | null>(null);
  const list = [...users.data].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name, 'ar'));

  const trackAccessText = (u: UserProfile) => {
    if (!u.allowedTracks?.length || u.allowedTracks.includes('*')) {
      if (u.role === 'track_lead') return 'لم يُحدد مسار بعد';
      return 'كل المسارات';
    }
    return u.allowedTracks.map((id) => trackById.get(id)?.name || id).join('، ');
  };

  return (
    <>
      <PageHeader
        title="المستخدمون والهيكل القيادي والصلاحيات"
        subtitle="إدارة حسابات القيادة والمستشارين والمسؤول المالي والسكرتير وممثلي المسارات، مع إمكانية التخصيص المباشر للصلاحيات."
        actions={<Button onClick={() => setForm('new')}>إضافة مستخدم</Button>}
      />

      <Card className="mb-6">
        {list.length === 0 ? (
          <Empty>جار التحميل…</Empty>
        ) : (
          <Table head={['الاسم والصفة', 'اسم المستخدم', 'الدور الأساسي', 'نطاق المسارات', 'الحالة', '']}>
            {list.map((u) => (
              <tr key={u.id}>
                <Td>
                  <div className="font-bold">
                    {u.name}
                    {u.id === profile?.id && <span className="text-xs font-normal text-muted"> (أنت)</span>}
                  </div>
                  {u.title && <div className="text-xs text-muted">{u.title}</div>}
                </Td>
                <Td className="ltr text-right">{u.username}</Td>
                <Td>
                  <Badge tone={u.role === 'consultant' ? 'purple' : u.role === 'president' || u.role === 'executive_director' ? 'green' : 'blue'}>
                    {ROLE_LABELS[u.role]}
                  </Badge>
                  {u.customMode && u.role !== 'custom' && (
                    <span className="mr-1 text-xs font-bold text-amber-700">(مخصص)</span>
                  )}
                </Td>
                <Td className="text-xs text-ink-2">{trackAccessText(u)}</Td>
                <Td>{u.active ? <Badge tone="green">فعال</Badge> : <Badge tone="red">موقوف</Badge>}</Td>
                <Td className="text-left">
                  <Button size="sm" variant="ghost" onClick={() => setForm(u)}>تعديل وصلاحيات</Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <h2 className="mb-3 text-lg font-extrabold">دليل الحوكمة للأدوار القياسية</h2>
      <Card>
        <div className="divide-y divide-line">
          {ROLES.map((r) => (
            <div key={r} className="flex flex-col gap-1 p-4 sm:flex-row sm:gap-6">
              <div className="w-44 shrink-0 font-extrabold text-brand-dark">{ROLE_LABELS[r]}</div>
              <div className="text-sm text-ink-2">{ROLE_DESCRIPTIONS[r]}</div>
            </div>
          ))}
        </div>
      </Card>

      {form && <UserFormModal user={form === 'new' ? null : form} self={profile?.id} onClose={() => setForm(null)} />}
    </>
  );
}

function UserFormModal({ user, self, onClose }: { user: UserProfile | null; self?: string; onClose: () => void }) {
  const { profile } = useAuth();
  const { all: tracks } = useTracks(profile);
  const [name, setName] = useState(user?.name || '');
  const [title, setTitle] = useState(user?.title || '');
  const [username, setUsername] = useState(user?.username || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(user?.role || 'track_lead');
  const [phone, setPhone] = useState(user?.phone || '');
  const [active, setActive] = useState(user?.active ?? true);
  const [customMode, setCustomMode] = useState(user?.customMode || user?.role === 'custom' || false);
  const [perms, setPerms] = useState<Set<Perm>>(
    () => new Set(user?.permissions?.length ? user.permissions : ROLE_DEFAULT_PERMS[user?.role || 'track_lead'])
  );
  const [allTracks, setAllTracks] = useState(
    user ? !user.allowedTracks?.length || user.allowedTracks.includes('*') : false
  );
  const [selectedTracks, setSelectedTracks] = useState<Set<string>>(
    () => new Set((user?.allowedTracks || []).filter((x) => x !== '*'))
  );
  const [busy, setBusy] = useState(false);
  const isSelf = user?.id === self;

  const onRoleChange = (r: Role) => {
    setRole(r);
    if (r === 'custom') setCustomMode(true);
    else if (!customMode) setPerms(new Set(ROLE_DEFAULT_PERMS[r]));
    if (r === 'track_lead') setAllTracks(false);
    else if (r !== 'custom') setAllTracks(true);
  };

  const togglePerm = (p: Perm) => {
    const next = new Set(perms);
    next.has(p) ? next.delete(p) : next.add(p);
    setPerms(next);
  };

  const toggleTrack = (id: string) => {
    const next = new Set(selectedTracks);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelectedTracks(next);
  };

  const submit = async () => {
    if (name.trim().length < 2) return toast('اكتب الاسم الكامل', true);
    if (!allTracks && selectedTracks.size === 0) return toast('اختر مسارا واحدا على الأقل أو اختر كل المسارات', true);

    const allowedTracks = allTracks ? ['*'] : [...selectedTracks];
    const useCustom = role === 'custom' || customMode;
    const permissions = useCustom ? [...perms] : ROLE_DEFAULT_PERMS[role];

    setBusy(true);
    try {
      if (user) {
        await updateUser(profile!, user.id, {
          name: name.trim(),
          title: title.trim(),
          role,
          phone: phone.trim(),
          active,
          customMode: useCustom,
          permissions,
          allowedTracks,
        });
        toast('تم تحديث بيانات وصلاحيات المستخدم');
      } else {
        if (!validUsername(username))
          throw new Error('اسم المستخدم بالأحرف الإنجليزية الصغيرة والأرقام فقط (3 أحرف على الأقل).');
        if (password.length < 6) throw new Error('كلمة المرور 6 أحرف على الأقل.');
        await createStaffUser(profile!, {
          name: name.trim(),
          title: title.trim(),
          username,
          password,
          role,
          phone: phone.trim(),
          customMode: useCustom,
          permissions,
          allowedTracks,
        });
        toast('تم إنشاء الحساب بنجاح');
      }
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const groups = [...new Set(PERM_LABELS.map((p) => p.group))];
  const isFixedRole = role === 'president' || role === 'executive_director' || role === 'consultant';

  return (
    <Modal
      title={user ? `تعديل صلاحيات: ${user.name}` : 'إضافة مستخدم جديد وتحديد صلاحياته'}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>{user ? 'حفظ التعديلات' : 'إنشاء الحساب'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الاسم الكامل">
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="المسمى الوظيفي (اختياري)" hint="مثال: مسؤول معهد الكتاب المبين / عضو مجلس الأمناء">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="اسم المستخدم للدخول" hint={user ? 'لا يمكن تغييره بعد الإنشاء' : 'أحرف إنجليزية صغيرة وأرقام، مثل: azmi'}>
            <Input
              className="ltr"
              autoCapitalize="none"
              value={username}
              disabled={!!user}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
            />
          </Field>
          {!user ? (
            <Field label="كلمة المرور المبدئية" hint="6 أحرف على الأقل (يستطيع تغييرها من صفحة حسابي)">
              <Input className="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          ) : (
            <Field label="رقم الجوال">
              <Input className="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          )}
          {!user && (
            <Field label="رقم الجوال">
              <Input className="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          )}
          <Field label="الدور الأساسي" hint={ROLE_DESCRIPTIONS[role]}>
            <Select value={role} onChange={(e) => onRoleChange(e.target.value as Role)} disabled={isSelf}>
              {ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </Select>
          </Field>
          {user && !isSelf && (
            <Field label="حالة الحساب">
              <Select value={active ? '1' : '0'} onChange={(e) => setActive(e.target.value === '1')}>
                <option value="1">فعال (يسمح له بالدخول)</option>
                <option value="0">موقوف فورا</option>
              </Select>
            </Field>
          )}
        </div>

        {/* تحديد نطاق المسارات (مثال: شخص واحد من كل مسار له وصول لمساره) */}
        {role !== 'president' && role !== 'executive_director' && role !== 'consultant' && (
          <div className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-extrabold text-sm">المسارات المسموح له الوصول إليها</div>
              <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={allTracks}
                  onChange={(e) => setAllTracks(e.target.checked)}
                />
                <span>كل المسارات السبعة</span>
              </label>
            </div>
            {!allTracks && (
              <div className="mt-3 flex flex-wrap gap-2">
                {tracks.map((t) => {
                  const on = selectedTracks.has(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTrack(t.id)}
                      className={cx(
                        'rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer',
                        on ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink-2'
                      )}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* التخصيص المباشر للصلاحيات الفردية */}
        {!isFixedRole && role !== 'ai_agent' && (
          <div className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-extrabold">تخصيص الصلاحيات المباشرة</div>
                <div className="text-xs text-muted">اختر الصلاحيات الدقيقة المطلوبة لهذا الشخص، وستُطبَّق في الواجهة وفي خادم قاعدة البيانات.</div>
              </div>
              {role !== 'custom' && (
                <label className="flex items-center gap-2 text-sm font-bold text-brand cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customMode}
                    onChange={(e) => {
                      setCustomMode(e.target.checked);
                      if (e.target.checked && perms.size === 0) setPerms(new Set(ROLE_DEFAULT_PERMS[role]));
                    }}
                  />
                  <span>تفعيل التخصيص اليدوي</span>
                </label>
              )}
            </div>

            {(customMode || role === 'custom') && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {groups.map((g) => (
                  <div key={g} className="rounded-lg bg-paper p-3">
                    <div className="mb-2 text-xs font-extrabold text-brand-dark">{g}</div>
                    <div className="space-y-1.5">
                      {PERM_LABELS.filter((p) => p.group === g).map((p) => (
                        <label key={p.key} className="flex items-center gap-2 text-xs font-bold text-ink-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={perms.has(p.key)}
                            onChange={() => togglePerm(p.key)}
                          />
                          <span>{p.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {role === 'consultant' && (
          <div className="rounded-lg bg-purple-50 p-3 text-xs font-bold text-purple-800">
            تنبيه حوكمة: دور المستشار مقيد بقواعد الخادم للقراءة والرقابة فقط، ولا يملك أي صلاحية تعديل أو إضافة أو حذف في أي قسم.
          </div>
        )}
      </div>
    </Modal>
  );
}
