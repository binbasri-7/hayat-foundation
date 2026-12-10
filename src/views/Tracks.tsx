import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection } from '../lib/store';
import { useTracks } from '../lib/tracks';
import { can } from '../lib/roles';
import { go, useUsers } from '../lib/hooks';
import { saveTrack, seedDefaultTracks } from '../lib/api';
import { toBase } from '../lib/currency';
import { num } from '../lib/format';
import type { Beneficiary, Program, TrackDef, TrackOperation } from '../lib/types';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Textarea, errorText, toast } from '../ui';

const STATUS_BADGE: Record<TrackDef['status'], { label: string; tone: 'green' | 'amber' | 'gray' }> = {
  active: { label: 'نشط', tone: 'green' },
  study: { label: 'قيد الدراسة والتأسيس', tone: 'amber' },
  paused: { label: 'متوقف مؤقتا', tone: 'gray' },
};

export default function Tracks() {
  const { profile } = useAuth();
  const { visible, loading } = useTracks(profile);
  const programs = useCollection<Program>('programs', [], !!profile);
  const beneficiaries = useCollection<Beneficiary>('beneficiaries', [], !!profile);
  const ops = useCollection<TrackOperation>('track_ops', [], !!profile);
  const [editing, setEditing] = useState<TrackDef | 'new' | null>(null);
  const canEditSettings = can.settings(profile);

  return (
    <>
      <PageHeader
        title="مسارات المؤسسة"
        subtitle="المسارات البرامجية والتنموية السبعة لمؤسسة حياة للتنمية والتعليم (أكاديمية الذكاء الاصطناعي مستقلة بنظامها الخاص)."
        actions={
          canEditSettings && (
            <>
              <Button
                variant="outline"
                onClick={() =>
                  seedDefaultTracks().then(
                    () => toast('تمت مزامنة المسارات الأساسية'),
                    (e) => toast(errorText(e), true)
                  )
                }
              >
                تثبيت المسارات الافتراضية
              </Button>
              <Button onClick={() => setEditing('new')}>إضافة مسار</Button>
            </>
          )
        }
      />

      {loading && visible.length === 0 ? (
        <Card><Empty>جار تحميل المسارات…</Empty></Card>
      ) : visible.length === 0 ? (
        <Card><Empty>لا توجد مسارات مخصصة لحسابك حاليا. تواصل مع إدارة المؤسسة.</Empty></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visible.map((t) => {
            const tProgs = programs.data.filter((p) => p.trackId === t.id);
            const activeProgs = tProgs.filter((p) => p.status === 'running').length;
            const tBens = beneficiaries.data.filter((b) => b.trackId === t.id && b.kind !== 'volunteer');
            const tVols = beneficiaries.data.filter((b) => b.trackId === t.id && b.kind === 'volunteer');
            const tOps = ops.data.filter((o) => o.trackId === t.id);
            const supportSAR = tOps
              .filter((o) => o.type === 'donation')
              .reduce((s, o) => s + toBase(o.amount, o.currency, o.date), 0);
            const spentSAR = tOps
              .filter((o) => o.type === 'purchase' || o.type === 'expense_req')
              .reduce((s, o) => s + toBase(o.amount, o.currency, o.date), 0);
            const st = STATUS_BADGE[t.status] || STATUS_BADGE.active;

            return (
              <Card key={t.id} className="flex flex-col justify-between p-5 transition-shadow hover:shadow-sm">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-brand">{t.category}</span>
                      <h2 className="mt-0.5 text-lg font-extrabold text-ink">{t.name}</h2>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-ink-2">{t.description}</p>

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-paper p-3 text-center">
                    <div>
                      <div className="text-xs text-muted">البرامج / الأنشطة</div>
                      <div className="mt-0.5 text-base font-extrabold">{tProgs.length}</div>
                      {activeProgs > 0 && <div className="text-[11px] text-brand">{activeProgs} جارية</div>}
                    </div>
                    <div>
                      <div className="text-xs text-muted">المستفيدون</div>
                      <div className="mt-0.5 text-base font-extrabold">{tBens.length}</div>
                      {tVols.length > 0 && <div className="text-[11px] text-muted">+{tVols.length} متطوع</div>}
                    </div>
                    <div>
                      <div className="text-xs text-muted">عمليات المسار</div>
                      <div className="mt-0.5 text-base font-extrabold">{tOps.length}</div>
                      {(supportSAR > 0 || spentSAR > 0) && (
                        <div className="text-[11px] text-muted">صرف ≈ {num(spentSAR)} ر.س</div>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span>حساب المسار: <b className="ltr">{t.accountNumber}</b></span>
                    {t.leadName && <span>مسؤول المسار: <b className="text-ink-2">{t.leadName}</b></span>}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
                  <Button size="sm" onClick={() => go(`tracks/${t.id}`)}>فتح المسار وإدارته</Button>
                  {canEditSettings && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>إعدادات المسار</Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <TrackFormModal
          track={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function TrackFormModal({ track, onClose }: { track: TrackDef | null; onClose: () => void }) {
  const { profile } = useAuth();
  const users = useUsers();
  const [f, setF] = useState<TrackDef>(
    track || {
      id: '',
      name: '',
      nameEn: '',
      category: 'مسار تنموي',
      description: '',
      accountNumber: '1260011',
      revenueAccount: '4110002',
      expenseAccount: '3220007',
      programLabel: 'برنامج / نشاط',
      beneficiaryLabel: 'مستفيد',
      hasAttendance: true,
      status: 'active',
      leadUserId: '',
      leadName: '',
      order: 10,
    }
  );
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const id = track ? track.id : f.id.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    if (!id || !f.name.trim()) return toast('اكتب معرف المسار بالإنجليزية واسمه بالعربية', true);
    setBusy(true);
    try {
      const lead = users.data.find((u) => u.id === f.leadUserId);
      await saveTrack(profile!, {
        ...f,
        id,
        name: f.name.trim(),
        leadUserId: lead?.id || '',
        leadName: lead?.name || '',
      });
      toast('تم حفظ المسار');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={track ? `إعدادات مسار: ${track.name}` : 'إضافة مسار جديد'}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ المسار</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!track && (
          <Field label="معرف المسار البرمجي (إنجليزي)" hint="مثال: media_center">
            <Input className="ltr" value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} />
          </Field>
        )}
        <Field label="اسم المسار">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="الاسم الإنجليزي (للتقارير)">
          <Input className="ltr" value={f.nameEn || ''} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        </Field>
        <Field label="التصنيف">
          <Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
        </Field>
        <Field label="مسؤول المسار (ممثل المسار في النظام)">
          <Select value={f.leadUserId || ''} onChange={(e) => setF({ ...f, leadUserId: e.target.value })}>
            <option value="">— غير محدد —</option>
            {users.data.filter((u) => u.active).map((u) => (
              <option key={u.id} value={u.id}>{u.name} ({u.username})</option>
            ))}
          </Select>
        </Field>
        <Field label="حالة المسار">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as TrackDef['status'] })}>
            <option value="active">نشط</option>
            <option value="study">قيد الدراسة والتأسيس</option>
            <option value="paused">متوقف مؤقتا</option>
          </Select>
        </Field>
        <Field label="رقم حساب المسار (دليل الحسابات)">
          <Input className="ltr" value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value })} />
        </Field>
        <Field label="رقم حساب مصروفات المسار">
          <Input className="ltr" value={f.expenseAccount || ''} onChange={(e) => setF({ ...f, expenseAccount: e.target.value })} />
        </Field>
        <Field label="تسمية الوحدة البرامجية في هذا المسار" hint="مثال: حلقة / برنامج، فريق رياضي، مبادرة">
          <Input value={f.programLabel} onChange={(e) => setF({ ...f, programLabel: e.target.value })} />
        </Field>
        <Field label="تسمية المستفيد في هذا المسار" hint="مثال: طالب حلقة، لاعب، مستفيدة">
          <Input value={f.beneficiaryLabel} onChange={(e) => setF({ ...f, beneficiaryLabel: e.target.value })} />
        </Field>
        <Field label="تفعيل التحضير اليومي (الحضور والغياب)">
          <Select value={f.hasAttendance ? '1' : '0'} onChange={(e) => setF({ ...f, hasAttendance: e.target.value === '1' })}>
            <option value="1">مفعل</option>
            <option value="0">غير مطلوب لهذا المسار</option>
          </Select>
        </Field>
        <Field label="الترتيب">
          <Input type="number" value={f.order} onChange={(e) => setF({ ...f, order: Number(e.target.value) })} />
        </Field>
        <Field label="وصف المسار ومجالات عمله" className="sm:col-span-2">
          <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
