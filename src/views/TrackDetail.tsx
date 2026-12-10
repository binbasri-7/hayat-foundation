import { useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection } from '../lib/store';
import { useTracks } from '../lib/tracks';
import { can, canAccessTrack } from '../lib/roles';
import { go, useSettings } from '../lib/hooks';
import {
  createTrackOperation,
  deleteBeneficiary,
  deleteProgram,
  deleteTrackOperation,
  saveAttendanceMarks,
  saveBeneficiary,
  saveProgram,
  updateInKindDistribution,
} from '../lib/api';
import { toBase } from '../lib/currency';
import { finCurrencies } from '../lib/finance';
import {
  CURRENCY_LABEL,
  MARKS,
  MARK_SHORT,
  PROGRAM_KIND_LABEL,
  PROGRAM_STATUS_LABEL,
  TRACK_OP_LABEL,
  fmtDate,
  money,
  normalize,
  num,
  today,
} from '../lib/format';
import { exportExcel, exportPdf, type Report } from '../lib/exporter';
import type {
  AttendanceDay,
  Beneficiary,
  BeneficiaryRole,
  Donor,
  FinCurrency,
  Mark,
  Program,
  ProgramKind,
  ProgramStatus,
  TrackDef,
  TrackOpType,
  TrackOperation,
} from '../lib/types';
import {
  Badge,
  Button,
  Card,
  Empty,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Stat,
  Table,
  Tabs,
  Td,
  Textarea,
  cx,
  errorText,
  toast,
} from '../ui';

type Tab = 'programs' | 'beneficiaries' | 'attendance' | 'operations';

const BEN_ROLE_LABEL: Record<BeneficiaryRole, string> = {
  beneficiary: 'مستفيد',
  student: 'طالب / متدرب',
  player: 'لاعب / منتسب',
  volunteer: 'متطوع',
  teacher: 'معلم / مشرف حلقة',
};

export default function TrackDetail({ id }: { id: string }) {
  const { profile } = useAuth();
  const settings = useSettings();
  const { byId } = useTracks(profile);
  const track = byId.get(id);

  const programsQ = useCollection<Program>('programs', [['trackId', '==', id]], !!track && canAccessTrack(profile, id));
  const benQ = useCollection<Beneficiary>('beneficiaries', [['trackId', '==', id]], !!track && canAccessTrack(profile, id));
  const opsQ = useCollection<TrackOperation>('track_ops', [['trackId', '==', id]], !!track && canAccessTrack(profile, id));
  const attQ = useCollection<AttendanceDay>('attendance', [['trackId', '==', id]], !!track && track.hasAttendance && canAccessTrack(profile, id));
  const donorsQ = useCollection<Donor>('donors', [], !!profile && (can.viewDonors(profile) || can.accounting(profile)));

  const [tab, setTab] = useState<Tab>('programs');
  const [progModal, setProgModal] = useState<Program | 'new' | null>(null);
  const [benModal, setBenModal] = useState<Beneficiary | 'new' | null>(null);
  const [opModal, setOpModal] = useState<TrackOpType | null>(null);
  const [search, setSearch] = useState('');
  const [progFilter, setProgFilter] = useState('');

  if (!track || !canAccessTrack(profile, id)) {
    return (
      <Card className="p-6 text-center">
        <p className="font-bold">المسار غير موجود أو ليست لديك صلاحية الوصول إليه.</p>
        <Button variant="outline" className="mt-3" onClick={() => go('tracks')}>العودة للمسارات</Button>
      </Card>
    );
  }

  const canEdit = can.editTracks(profile, id);
  const canOps = can.requestOps(profile, id) || can.postEntries(profile);
  const canDel = can.deleteRecords(profile);

  const programs = [...programsQ.data].sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  const beneficiaries = [...benQ.data].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const ops = [...opsQ.data].sort((a, b) => b.date.localeCompare(a.date));

  const supportSAR = ops
    .filter((o) => o.type === 'donation')
    .reduce((s, o) => s + toBase(o.amount, o.currency, o.date), 0);
  const spentSAR = ops
    .filter((o) => o.type === 'purchase' || o.type === 'expense_req')
    .reduce((s, o) => s + toBase(o.amount, o.currency, o.date), 0);
  const volunteersCount = beneficiaries.filter((b) => b.kind === 'volunteer').length;
  const mainBenCount = beneficiaries.filter((b) => b.kind !== 'volunteer').length;

  const tabs: { key: Tab; label: string }[] = [
    { key: 'programs', label: `البرامج والأنشطة (${programs.length})` },
    { key: 'beneficiaries', label: `المستفيدون والمتطوعون (${beneficiaries.length})` },
    ...(track.hasAttendance ? [{ key: 'attendance' as Tab, label: 'التحضير وكشف الحضور' }] : []),
    { key: 'operations', label: `المشتريات والدعم والصرف (${ops.length})` },
  ];

  const q = normalize(search);
  const filteredBens = beneficiaries.filter(
    (b) =>
      (!progFilter || b.programId === progFilter) &&
      (!q || normalize(b.name).includes(q) || (b.phone || '').includes(q) || normalize(b.levelOrProgress || '').includes(q))
  );

  const exportBensReport = (fn: typeof exportPdf) => {
    const r: Report = {
      title: `كشف المستفيدين والمنتسبين — ${track.name}`,
      info: [
        ['المسار', track.name],
        ['العدد', String(filteredBens.length)],
      ],
      headers: ['م', 'الاسم', 'الصفة', 'البرنامج / الحلقة', 'الجوال', 'المدينة', 'المستوى / التقدم'],
      rows: filteredBens.map((b, i) => [
        i + 1,
        b.name,
        BEN_ROLE_LABEL[b.kind],
        b.programName || 'عام للمسار',
        b.phone || b.guardianPhone || '',
        b.city || '',
        b.levelOrProgress || '',
      ]),
      filename: `مستفيدو_${track.name}`,
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  const exportOpsReport = (fn: typeof exportPdf) => {
    const r: Report = {
      title: `سجل عمليات ومشتريات ودعم المسار — ${track.name}`,
      info: [
        ['إجمالي الدعم المسجل (معادل)', `${num(supportSAR)} ر.س`],
        ['إجمالي المشتريات والصرف (معادل)', `${num(spentSAR)} ر.س`],
      ],
      headers: ['م', 'التاريخ', 'نوع العملية', 'البيان', 'المورد / الداعم', 'المبلغ / الكمية', 'الحالة'],
      rows: ops.map((o, i) => [
        i + 1,
        fmtDate(o.date),
        TRACK_OP_LABEL[o.type],
        o.title,
        o.party,
        o.type === 'in_kind' && o.quantity
          ? `${o.quantity} ${o.unit || ''} (وُزّع ${o.distributedQty || 0})`
          : money(o.amount, o.currency),
        o.status === 'pending' ? 'بانتظار التثبيت' : 'معتمد / مكتمل',
      ]),
      filename: `عمليات_${track.name}`,
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  return (
    <>
      <div className="mb-3">
        <button onClick={() => go('tracks')} className="text-sm font-bold text-brand hover:underline cursor-pointer">
          ← جميع مسارات المؤسسة
        </button>
      </div>

      <PageHeader
        title={track.name}
        subtitle={`${track.category} · حساب المسار في المالية: ${track.accountNumber} (يصب في الصندوق الرئيسي للمؤسسة)`}
        actions={
          <>
            {canEdit && <Button variant="outline" onClick={() => setProgModal('new')}>+ {track.programLabel}</Button>}
            {canEdit && <Button variant="outline" onClick={() => setBenModal('new')}>+ {track.beneficiaryLabel}</Button>}
            {canOps && <Button onClick={() => setOpModal('purchase')}>+ شراء / صرف / دعم</Button>}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          label="البرامج والأنشطة"
          value={programs.length}
          sub={`${programs.filter((p) => p.status === 'running').length} جارية حاليا`}
        />
        <Stat
          label={track.beneficiaryLabel}
          value={mainBenCount}
          sub={volunteersCount ? `+ ${volunteersCount} متطوع/كادر` : 'مسجلون في المسار'}
        />
        <Stat
          label="الدعم الوارد للمسار"
          value={`${num(supportSAR)} ر.س`}
          sub="بالمعادل في الصندوق الرئيسي"
        />
        <Stat
          label="المشتريات والمصروفات"
          value={`${num(spentSAR)} ر.س`}
          sub={`${ops.filter((o) => o.status === 'pending').length} عملية بانتظار التثبيت`}
        />
      </div>

      <Tabs value={tab} onChange={setTab} items={tabs} />

      {/* ==================== 1) البرامج والأنشطة ==================== */}
      {tab === 'programs' && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
            <div className="font-extrabold">قائمة البرامج والأنشطة والحلقات</div>
            {canEdit && <Button size="sm" onClick={() => setProgModal('new')}>إضافة {track.programLabel}</Button>}
          </div>
          {programs.length === 0 ? (
            <Empty>لا توجد برامج أو حلقات مسجلة في هذا المسار بعد.</Empty>
          ) : (
            <Table head={['الاسم', 'النوع', 'المشرف / المكان', 'الفترة', 'المستفيدون', 'الداعم / الميزانية', 'الحالة', '']}>
              {programs.map((p) => {
                const enrolledCount = beneficiaries.filter((b) => b.programId === p.id).length;
                const countDisplay = p.actualBeneficiaries || enrolledCount;
                return (
                  <tr key={p.id}>
                    <Td>
                      <div className="font-bold">{p.name}</div>
                      {p.outcomes && <div className="max-w-xs truncate text-xs text-muted">{p.outcomes}</div>}
                    </Td>
                    <Td className="text-sm">{PROGRAM_KIND_LABEL[p.kind]}</Td>
                    <Td className="text-sm">
                      <div>{p.supervisorName || '—'}</div>
                      {p.location && <div className="text-xs text-muted">{p.location}</div>}
                    </Td>
                    <Td className="whitespace-nowrap text-sm">
                      {fmtDate(p.startDate)}
                      {p.endDate && <div className="text-xs text-muted">إلى {fmtDate(p.endDate)}</div>}
                    </Td>
                    <Td className="whitespace-nowrap text-sm">
                      <b>{countDisplay}</b>
                      {p.targetBeneficiaries > 0 && <span className="text-xs text-muted"> / {p.targetBeneficiaries} مستهدف</span>}
                    </Td>
                    <Td className="text-sm">
                      {p.donorName && <div className="font-bold text-brand-dark">{p.donorName}</div>}
                      {p.budgetSAR ? <div className="text-xs text-muted">ميزانية: {num(p.budgetSAR)} ر.س</div> : !p.donorName ? '—' : null}
                    </Td>
                    <Td>
                      <Badge tone={p.status === 'running' ? 'green' : p.status === 'done' ? 'blue' : p.status === 'planned' ? 'amber' : 'gray'}>
                        {PROGRAM_STATUS_LABEL[p.status]}
                      </Badge>
                    </Td>
                    <Td className="whitespace-nowrap text-left">
                      {canEdit && <Button size="sm" variant="ghost" onClick={() => setProgModal(p)}>تعديل</Button>}
                      {canDel && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="!text-red-600"
                          onClick={() => window.confirm(`حذف البرنامج "${p.name}"؟`) && deleteProgram(profile!, p).catch((e) => toast(errorText(e), true))}
                        >
                          حذف
                        </Button>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      )}

      {/* ==================== 2) المستفيدون والمتطوعون ==================== */}
      {tab === 'beneficiaries' && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
            <div className="flex flex-1 flex-wrap gap-2">
              <Input
                placeholder="ابحث بالاسم أو الجوال أو المستوى…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="sm:max-w-xs"
              />
              <Select value={progFilter} onChange={(e) => setProgFilter(e.target.value)} className="sm:max-w-xs">
                <option value="">كل البرامج والحلقات</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => exportBensReport(exportPdf)}>PDF</Button>
              <Button size="sm" variant="outline" onClick={() => exportBensReport(exportExcel)}>Excel</Button>
              {canEdit && <Button size="sm" onClick={() => setBenModal('new')}>إضافة</Button>}
            </div>
          </div>
          {filteredBens.length === 0 ? (
            <Empty>لا توجد سجلات مطابقة.</Empty>
          ) : (
            <Table head={['الاسم', 'الصفة', 'البرنامج / الحلقة', 'الجوال', 'المستوى / الإنجاز', 'الحالة', '']}>
              {filteredBens.map((b) => (
                <tr key={b.id}>
                  <Td>
                    <div className="font-bold">{b.name}</div>
                    {b.city && <div className="text-xs text-muted">{b.city}{b.ageGroup ? ` · ${b.ageGroup}` : ''}</div>}
                  </Td>
                  <Td><Badge tone={b.kind === 'volunteer' ? 'purple' : b.kind === 'teacher' ? 'blue' : 'green'}>{BEN_ROLE_LABEL[b.kind]}</Badge></Td>
                  <Td className="text-sm">{b.programName || 'عام للمسار'}</Td>
                  <Td className="ltr text-right text-sm">{b.phone || b.guardianPhone || '—'}</Td>
                  <Td className="text-sm">{b.levelOrProgress || '—'}</Td>
                  <Td>{b.active ? <Badge tone="green">منتظم</Badge> : <Badge>متوقف</Badge>}</Td>
                  <Td className="whitespace-nowrap text-left">
                    {canEdit && <Button size="sm" variant="ghost" onClick={() => setBenModal(b)}>تعديل</Button>}
                    {canDel && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="!text-red-600"
                        onClick={() => window.confirm(`حذف "${b.name}"؟`) && deleteBeneficiary(profile!, b).catch((e) => toast(errorText(e), true))}
                      >
                        حذف
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {/* ==================== 3) التحضير وكشف الحضور ==================== */}
      {tab === 'attendance' && track.hasAttendance && (
        <AttendanceSection
          track={track}
          programs={programs}
          beneficiaries={beneficiaries}
          attendance={attQ.data}
          canEdit={canEdit}
        />
      )}

      {/* ==================== 4) المشتريات وطلبات الصرف والدعم ==================== */}
      {tab === 'operations' && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
            <div>
              <div className="font-extrabold">المشتريات وطلبات الصرف والدعم (الجانب على الجانب)</div>
              <div className="text-xs text-muted">
                كل عملية هنا تنعكس تلقائيا في الصندوق الرئيسي للمؤسسة والموردين وملف المانح وسجل الرقابة.
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => exportOpsReport(exportPdf)}>PDF</Button>
              <Button size="sm" variant="outline" onClick={() => exportOpsReport(exportExcel)}>Excel</Button>
              {canOps && (
                <>
                  <Button size="sm" onClick={() => setOpModal('purchase')}>شراء / صرف</Button>
                  <Button size="sm" variant="outline" onClick={() => setOpModal('donation')}>تسجيل دعم مالي</Button>
                  <Button size="sm" variant="outline" onClick={() => setOpModal('in_kind')}>دعم عيني / توزيع</Button>
                </>
              )}
            </div>
          </div>
          {ops.length === 0 ? (
            <Empty>لا توجد عمليات مسجلة في هذا المسار بعد.</Empty>
          ) : (
            <Table head={['التاريخ', 'النوع', 'البيان', 'المورد / الداعم', 'المبلغ / الكمية', 'الحالة المالية', '']}>
              {ops.map((o) => (
                <tr key={o.id}>
                  <Td className="whitespace-nowrap text-sm">{fmtDate(o.date)}</Td>
                  <Td>
                    <Badge tone={o.type === 'donation' ? 'green' : o.type === 'in_kind' ? 'purple' : 'amber'}>
                      {TRACK_OP_LABEL[o.type]}
                    </Badge>
                  </Td>
                  <Td className="max-w-xs">
                    <div className="font-bold">{o.title}</div>
                    <div className="text-xs text-muted">
                      {o.programName ? `${o.programName} · ` : ''}بواسطة {o.createdBy}
                      {o.invoiceRef ? ` · مرجع ${o.invoiceRef}` : ''}
                    </div>
                  </Td>
                  <Td className="text-sm font-bold">{o.party}</Td>
                  <Td className="whitespace-nowrap text-sm">
                    {o.type === 'in_kind' && o.quantity ? (
                      <div>
                        <b>{num(o.quantity)}</b> {o.unit || 'وحدة'}
                        <div className="text-xs text-brand-dark">وُزّع منها: {num(o.distributedQty || 0)}</div>
                        {o.amount > 0 && <div className="text-xs text-muted">قيمة تقديرية: {money(o.amount, o.currency)}</div>}
                      </div>
                    ) : (
                      <b>{money(o.amount, o.currency)}</b>
                    )}
                  </Td>
                  <Td>
                    {o.status === 'pending' ? (
                      <Badge tone="amber">بانتظار التثبيت المالي</Badge>
                    ) : (
                      <Badge tone="green">مثبت ومعتمد</Badge>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-left">
                    {o.type === 'in_kind' && o.quantity && canOps && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const v = window.prompt(`الكمية الموزعة فعليا من أصل (${o.quantity} ${o.unit || ''}):`, String(o.distributedQty || 0));
                          if (v !== null && !isNaN(Number(v))) {
                            updateInKindDistribution(profile!, o, Number(v))
                              .then(() => toast('تم تحديث التوزيع'))
                              .catch((e) => toast(errorText(e), true));
                          }
                        }}
                      >
                        تحديث التوزيع
                      </Button>
                    )}
                    {canDel && !o.id.startsWith('arch_') && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="!text-red-600"
                        onClick={() =>
                          window.confirm('حذف هذه العملية والقيد المرتبط بها؟') &&
                          deleteTrackOperation(profile!, o).catch((e) => toast(errorText(e), true))
                        }
                      >
                        حذف
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {progModal && (
        <ProgramFormModal
          track={track}
          program={progModal === 'new' ? null : progModal}
          donors={donorsQ.data}
          onClose={() => setProgModal(null)}
        />
      )}

      {benModal && (
        <BeneficiaryFormModal
          track={track}
          programs={programs}
          beneficiary={benModal === 'new' ? null : benModal}
          onClose={() => setBenModal(null)}
        />
      )}

      {opModal && (
        <OperationFormModal
          track={track}
          initialType={opModal}
          programs={programs}
          donors={donorsQ.data}
          onClose={() => setOpModal(null)}
        />
      )}
    </>
  );
}

/* ==================== مكون التحضير اليومي السهل من الجوال ==================== */

function AttendanceSection({
  track,
  programs,
  beneficiaries,
  attendance,
  canEdit,
}: {
  track: TrackDef;
  programs: Program[];
  beneficiaries: Beneficiary[];
  attendance: AttendanceDay[];
  canEdit: boolean;
}) {
  const { profile } = useAuth();
  const settings = useSettings();
  const [progId, setProgId] = useState(programs[0]?.id || '');
  const [date, setDate] = useState(today());

  const activeProgId = progId || programs[0]?.id || '';
  const prog = programs.find((p) => p.id === activeProgId);
  const members = useMemo(
    () =>
      beneficiaries.filter(
        (b) => b.active && b.kind !== 'volunteer' && b.kind !== 'teacher' && (!activeProgId || b.programId === activeProgId)
      ),
    [beneficiaries, activeProgId]
  );

  const dayDoc = attendance.find((a) => a.programId === activeProgId && a.date === date);
  const marks = dayDoc?.marks || {};
  const progDays = useMemo(
    () => attendance.filter((a) => a.programId === activeProgId).sort((a, b) => a.date.localeCompare(b.date)),
    [attendance, activeProgId]
  );

  const setMark = async (benId: string, m: Mark) => {
    if (!canEdit || !activeProgId) return;
    const next = { ...marks };
    if (next[benId] === m) delete next[benId];
    else next[benId] = m;
    try {
      await saveAttendanceMarks(profile!, track.id, activeProgId, date, next);
    } catch (e) {
      toast(errorText(e), true);
    }
  };

  const markRestPresent = async () => {
    if (!canEdit || !activeProgId) return;
    const next = { ...marks };
    members.forEach((b) => {
      if (!next[b.id]) next[b.id] = 'P';
    });
    try {
      await saveAttendanceMarks(profile!, track.id, activeProgId, date, next);
      toast('تم تحضير الباقين كحاضرين');
    } catch (e) {
      toast(errorText(e), true);
    }
  };

  const exportAtt = (fn: typeof exportPdf) => {
    if (!prog) return;
    const dates = progDays.map((d) => d.date);
    const r: Report = {
      title: `كشف الحضور والغياب — ${prog.name}`,
      info: [
        ['المسار', track.name],
        ['عدد الأيام المسجلة', String(dates.length)],
      ],
      headers: ['م', 'الاسم', ...dates.map((d) => d.slice(5)), 'حضور', 'غياب', 'النسبة'],
      rows: members.map((m, idx) => {
        let p = 0;
        let a = 0;
        let total = 0;
        const cells = progDays.map((d) => {
          const mk = d.marks[m.id];
          if (mk) {
            total++;
            if (mk === 'P' || mk === 'L') p++;
            if (mk === 'A') a++;
          }
          return mk ? MARK_SHORT[mk] : '—';
        });
        const pct = total ? `${Math.round((p / total) * 100)}%` : '—';
        return [idx + 1, m.name, ...cells, p, a, pct];
      }),
      orientation: dates.length > 6 ? 'landscape' : 'portrait',
      compactFrom: 2,
      filename: `حضور_${prog.name}`,
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  if (programs.length === 0) {
    return <Card><Empty>أضف برنامجا أو حلقة أولا لتفعيل التحضير اليومي.</Empty></Card>;
  }

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
        <div className="flex flex-wrap gap-3">
          <Field label="البرنامج / الحلقة">
            <Select value={activeProgId} onChange={(e) => setProgId(e.target.value)} className="sm:w-64">
              {programs.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="تاريخ التحضير">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && members.length > 0 && (
            <Button size="sm" variant="outline" onClick={markRestPresent}>تحضير الباقين حاضرين</Button>
          )}
          <Button size="sm" variant="outline" onClick={() => exportAtt(exportPdf)}>كشف PDF</Button>
          <Button size="sm" variant="outline" onClick={() => exportAtt(exportExcel)}>كشف Excel</Button>
        </div>
      </div>

      {members.length === 0 ? (
        <Empty>لا يوجد منتسبون مرتبطون بهذا البرنامج حاليا. أضف منتسبين واختر البرنامج لهم.</Empty>
      ) : (
        <div className="divide-y divide-line">
          {members.map((m, idx) => {
            const cur = marks[m.id];
            return (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <span className="ml-2 text-xs text-muted">{idx + 1}.</span>
                  <span className="font-bold">{m.name}</span>
                  {m.levelOrProgress && <span className="mr-2 text-xs text-muted">({m.levelOrProgress})</span>}
                </div>
                <div className="flex gap-1.5">
                  {MARKS.map((mk) => {
                    const active = cur === mk.key;
                    const tone =
                      mk.key === 'P'
                        ? active ? 'bg-emerald-600 text-white border-emerald-600' : ''
                        : mk.key === 'A'
                          ? active ? 'bg-red-600 text-white border-red-600' : ''
                          : mk.key === 'L'
                            ? active ? 'bg-amber-500 text-white border-amber-500' : ''
                            : active ? 'bg-sky-600 text-white border-sky-600' : '';
                    return (
                      <button
                        key={mk.key}
                        disabled={!canEdit}
                        onClick={() => setMark(m.id, mk.key)}
                        className={cx(
                          'h-9 rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60',
                          active ? tone : 'border-line bg-white text-ink-2 hover:border-ink'
                        )}
                      >
                        {mk.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* ==================== نوافذ الإضافة والتعديل ==================== */

function ProgramFormModal({
  track,
  program,
  donors,
  onClose,
}: {
  track: TrackDef;
  program: Program | null;
  donors: Donor[];
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const defaultKind: ProgramKind =
    track.id === 'rahma' || track.id === 'kitab'
      ? 'circle'
      : track.id === 'fityah_academy'
        ? 'sports'
        : track.id === 'initiatives'
          ? 'campaign'
          : 'forum';

  const [f, setF] = useState({
    name: program?.name || '',
    kind: (program?.kind || defaultKind) as ProgramKind,
    supervisorName: program?.supervisorName || '',
    location: program?.location || '',
    scheduleText: program?.scheduleText || '',
    startDate: program?.startDate || today(),
    endDate: program?.endDate || '',
    targetBeneficiaries: program?.targetBeneficiaries ?? 30,
    actualBeneficiaries: program?.actualBeneficiaries ?? 0,
    budgetSAR: program?.budgetSAR ?? 0,
    donorId: program?.donorId || '',
    status: (program?.status || 'running') as ProgramStatus,
    outcomes: program?.outcomes || '',
    notes: program?.notes || '',
  });
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!f.name.trim()) return toast('اكتب اسم البرنامج أو الحلقة', true);
    setBusy(true);
    try {
      const donor = donors.find((d) => d.id === f.donorId);
      await saveProgram(profile!, {
        ...(program ? { id: program.id } : {}),
        trackId: track.id,
        trackName: track.name,
        ...f,
        name: f.name.trim(),
        donorId: donor?.id || '',
        donorName: donor?.name || '',
        targetBeneficiaries: Number(f.targetBeneficiaries) || 0,
        actualBeneficiaries: Number(f.actualBeneficiaries) || 0,
        budgetSAR: Number(f.budgetSAR) || 0,
      });
      toast('تم الحفظ');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={program ? `تعديل: ${program.name}` : `إضافة ${track.programLabel} — ${track.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الاسم">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label="نوع النشاط">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ProgramKind })}>
            {Object.entries(PROGRAM_KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="المشرف / المعلم / المدرب">
          <Input value={f.supervisorName} onChange={(e) => setF({ ...f, supervisorName: e.target.value })} />
        </Field>
        <Field label="المكان / الحي / القاعة">
          <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
        </Field>
        <Field label="تاريخ البداية">
          <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="تاريخ الانتهاء (اختياري)">
          <Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
        <Field label="العدد المستهدف للمستفيدين">
          <Input type="number" min={0} value={f.targetBeneficiaries} onChange={(e) => setF({ ...f, targetBeneficiaries: Number(e.target.value) })} />
        </Field>
        <Field label="العدد الفعلي للمستفيدين (للملتقيات والحملات العامة)">
          <Input type="number" min={0} value={f.actualBeneficiaries} onChange={(e) => setF({ ...f, actualBeneficiaries: Number(e.target.value) })} />
        </Field>
        <Field label="الجهة الداعمة / الشريك الممول (اختياري)">
          <Select value={f.donorId} onChange={(e) => setF({ ...f, donorId: e.target.value })}>
            <option value="">— تمويل عام للمؤسسة —</option>
            {donors.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="الميزانية التقديرية (ر.س)">
          <Input type="number" min={0} value={f.budgetSAR} onChange={(e) => setF({ ...f, budgetSAR: Number(e.target.value) })} />
        </Field>
        <Field label="أوقات الانعقاد">
          <Input value={f.scheduleText} onChange={(e) => setF({ ...f, scheduleText: e.target.value })} placeholder="مثال: السبت - الأربعاء عصرا" />
        </Field>
        <Field label="الحالة">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ProgramStatus })}>
            {Object.entries(PROGRAM_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="مؤشرات الأثر والمخرجات المحققة" className="sm:col-span-2">
          <Textarea value={f.outcomes} onChange={(e) => setF({ ...f, outcomes: e.target.value })} placeholder="وصف مختصر للأثر المتحقق ومؤشرات القياس…" />
        </Field>
      </div>
    </Modal>
  );
}

function BeneficiaryFormModal({
  track,
  programs,
  beneficiary,
  onClose,
}: {
  track: TrackDef;
  programs: Program[];
  beneficiary: Beneficiary | null;
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const defaultRole: BeneficiaryRole =
    track.id === 'fityah_academy' ? 'player' : track.id === 'rahma' || track.id === 'kitab' ? 'student' : 'beneficiary';

  const [f, setF] = useState({
    name: beneficiary?.name || '',
    kind: (beneficiary?.kind || defaultRole) as BeneficiaryRole,
    programId: beneficiary?.programId || programs[0]?.id || '',
    gender: (beneficiary?.gender || (track.id === 'khuwaisa' ? 'أنثى' : 'ذكر')) as 'ذكر' | 'أنثى',
    phone: beneficiary?.phone || '',
    guardianPhone: beneficiary?.guardianPhone || '',
    city: beneficiary?.city || 'سيئون',
    ageGroup: beneficiary?.ageGroup || '',
    levelOrProgress: beneficiary?.levelOrProgress || '',
    active: beneficiary?.active ?? true,
    notes: beneficiary?.notes || '',
  });
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!f.name.trim()) return toast('اكتب الاسم الكامل', true);
    setBusy(true);
    try {
      const prog = programs.find((p) => p.id === f.programId);
      await saveBeneficiary(profile!, {
        ...(beneficiary ? { id: beneficiary.id } : {}),
        trackId: track.id,
        trackName: track.name,
        ...f,
        name: f.name.trim(),
        programId: prog?.id || '',
        programName: prog?.name || '',
      });
      toast('تم الحفظ');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={beneficiary ? `تعديل بيانات: ${beneficiary.name}` : `إضافة ${track.beneficiaryLabel} — ${track.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الاسم الكامل">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label="الصفة">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as BeneficiaryRole })}>
            {Object.entries(BEN_ROLE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="البرنامج / الحلقة المرتبط بها">
          <Select value={f.programId} onChange={(e) => setF({ ...f, programId: e.target.value })}>
            <option value="">— عام للمسار —</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="الجنس">
          <Select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as 'ذكر' | 'أنثى' })}>
            <option value="ذكر">ذكر</option>
            <option value="أنثى">أنثى</option>
          </Select>
        </Field>
        <Field label="رقم الجوال">
          <Input className="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="جوال ولي الأمر (للناشئة)">
          <Input className="ltr" value={f.guardianPhone} onChange={(e) => setF({ ...f, guardianPhone: e.target.value })} />
        </Field>
        <Field label="المدينة / الحي">
          <Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
        </Field>
        <Field label="الفئة العمرية / الصف">
          <Input value={f.ageGroup} onChange={(e) => setF({ ...f, ageGroup: e.target.value })} />
        </Field>
        <Field label="المستوى / مقدار الحفظ / التخصص" className="sm:col-span-2">
          <Input value={f.levelOrProgress} onChange={(e) => setF({ ...f, levelOrProgress: e.target.value })} placeholder="مثال: حفظ 5 أجزاء / دبلوم فقه التحولات / فريق الناشئين" />
        </Field>
        <Field label="الحالة">
          <Select value={f.active ? '1' : '0'} onChange={(e) => setF({ ...f, active: e.target.value === '1' })}>
            <option value="1">منتظم / فعال</option>
            <option value="0">متوقف</option>
          </Select>
        </Field>
        <Field label="ملاحظات">
          <Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function OperationFormModal({
  track,
  initialType,
  programs,
  donors,
  onClose,
}: {
  track: TrackDef;
  initialType: TrackOpType;
  programs: Program[];
  donors: Donor[];
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const settings = useSettings();
  const canPost = can.postEntries(profile);
  const [f, setF] = useState({
    type: initialType,
    date: today(),
    title: '',
    party: '',
    donorId: '',
    programId: '',
    amount: 0,
    currency: (settings.defaultCurrency || 'SAR') as FinCurrency,
    paymentMode: (canPost ? 'bank' : 'request') as 'cash' | 'bank' | 'credit' | 'request' | 'in_kind',
    method: settings.paymentMethods?.[0] || 'الصندوق الرئيسي',
    invoiceRef: '',
    itemName: '',
    quantity: 0,
    unit: 'حقيبة',
    distributedQty: 0,
    notes: '',
  });
  const [busy, setBusy] = useState(false);

  const selectDonor = (donorId: string) => {
    const d = donors.find((x) => x.id === donorId);
    setF({ ...f, donorId, party: d ? d.name : f.party });
  };

  const submit = async () => {
    if (!f.title.trim() || !f.party.trim()) return toast('اكتب البيان واسم المورد أو الداعم', true);
    if (f.type !== 'in_kind' && !(Number(f.amount) > 0)) return toast('اكتب المبلغ', true);
    if (f.type === 'in_kind' && !(Number(f.quantity) > 0) && !(Number(f.amount) > 0))
      return toast('اكتب الكمية العينية أو القيمة التقديرية', true);

    setBusy(true);
    try {
      const prog = programs.find((p) => p.id === f.programId);
      await createTrackOperation(
        profile!,
        {
          trackId: track.id,
          trackName: track.name,
          ...(prog ? { programId: prog.id, programName: prog.name } : {}),
          type: f.type,
          date: f.date,
          title: f.title.trim(),
          party: f.party.trim(),
          ...(f.donorId ? { donorId: f.donorId } : {}),
          amount: Number(f.amount) || 0,
          currency: f.currency,
          paymentMode: f.type === 'in_kind' ? 'in_kind' : f.paymentMode,
          method: f.method,
          ...(f.invoiceRef.trim() ? { invoiceRef: f.invoiceRef.trim() } : {}),
          ...(f.type === 'in_kind'
            ? {
                itemName: f.itemName.trim() || f.title.trim(),
                quantity: Number(f.quantity) || 0,
                unit: f.unit.trim() || 'وحدة',
                distributedQty: Number(f.distributedQty) || 0,
              }
            : {}),
          ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
        },
        track,
        settings
      );
      toast(canPost ? 'تم التسجيل والاعتماد في المالية' : 'تم التسجيل وأُرسل للتثبيت المالي');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`تسجيل عملية في مسار: ${track.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ العملية</Button>
        </>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(['purchase', 'expense_req', 'donation', 'in_kind'] as TrackOpType[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setF({ ...f, type: t })}
            className={cx(
              'h-10 rounded-lg border text-xs font-bold cursor-pointer',
              f.type === t ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink-2'
            )}
          >
            {TRACK_OP_LABEL[t]}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="التاريخ">
          <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="البرنامج / النشاط المرتبط (اختياري)">
          <Select value={f.programId} onChange={(e) => setF({ ...f, programId: e.target.value })}>
            <option value="">— عام للمسار —</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </Field>

        <Field label="بيان العملية / المشتريات / المنحة" className="sm:col-span-2">
          <Input
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            placeholder={
              f.type === 'in_kind'
                ? 'مثال: استلام وتوزيع حقائب مدرسية على الطلاب'
                : f.type === 'donation'
                  ? 'مثال: دعم تمويل حلقات الفصل الأول'
                  : 'مثال: طباعة مناهج ومطويات / شراء مستلزمات النشاط'
            }
          />
        </Field>

        {(f.type === 'donation' || f.type === 'in_kind') && donors.length > 0 && (
          <Field label="اختر من سجل المانحين (اختياري)">
            <Select value={f.donorId} onChange={(e) => selectDonor(e.target.value)}>
              <option value="">— كتابة الاسم يدويا —</option>
              {donors.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </Field>
        )}

        <Field label={f.type === 'donation' || f.type === 'in_kind' ? 'اسم الجهة المانحة / الداعم' : 'اسم المورد / الجهة المستفيدة'}>
          <Input value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} />
        </Field>

        {f.type === 'in_kind' && (
          <>
            <Field label="الكمية المستلمة">
              <Input type="number" min={0} value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} />
            </Field>
            <Field label="الوحدة (حقيبة، سلة، جهاز…)">
              <Input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
            </Field>
            <Field label="الكمية الموزعة حتى الآن">
              <Input type="number" min={0} value={f.distributedQty} onChange={(e) => setF({ ...f, distributedQty: Number(e.target.value) })} />
            </Field>
          </>
        )}

        <Field label={f.type === 'in_kind' ? 'القيمة المالية التقديرية (اختياري للتقارير)' : 'المبلغ'}>
          <Input type="number" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value) })} />
        </Field>
        <Field label="العملة">
          <Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
            {finCurrencies().map((c) => (
              <option key={c} value={c}>{c} ({CURRENCY_LABEL[c]})</option>
            ))}
          </Select>
        </Field>

        {(f.type === 'purchase' || f.type === 'expense_req') && (
          <Field label="آلية الصرف / الدفع">
            <Select value={f.paymentMode} onChange={(e) => setF({ ...f, paymentMode: e.target.value as any })}>
              <option value="request">طلب صرف من الصندوق الرئيسي (بانتظار المالية)</option>
              <option value="credit">شراء بالآجل على المورد (يُسجل في مستحقات الموردين)</option>
              {canPost && <option value="bank">صرف فوري من الصندوق الرئيسي</option>}
              {canPost && <option value="cash">صرف فوري من صندوق النثريات (نقدا)</option>}
            </Select>
          </Field>
        )}

        {f.type === 'donation' && (
          <Field label="طريقة الإيداع في المؤسسة">
            <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
              {(settings.paymentMethods || ['الصندوق الرئيسي', 'نقدا']).map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="رقم الفاتورة / الحوالة / المرجع">
          <Input value={f.invoiceRef} onChange={(e) => setF({ ...f, invoiceRef: e.target.value })} />
        </Field>

        <Field label="ملاحظات إضافية" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
