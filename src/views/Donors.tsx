import { useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection } from '../lib/store';
import { useTracks } from '../lib/tracks';
import { can } from '../lib/roles';
import { go, useSettings } from '../lib/hooks';
import { deleteDonor, logDonorReportSent, saveDonor } from '../lib/api';
import { toBase } from '../lib/currency';
import {
  DONOR_KIND_LABEL,
  DONOR_TIER_LABEL,
  DONOR_TIER_TONE,
  REPORT_FREQ_LABEL,
  daysUntil,
  donorReportMessage,
  fmtDate,
  intlPhone,
  money,
  nextReportDateFrom,
  normalize,
  num,
  today,
  waLink,
} from '../lib/format';
import { exportExcel, exportPdf, type Report } from '../lib/exporter';
import type { Donor, DonorKind, DonorTier, FinEntry, Program, ReportFreq, TrackOperation } from '../lib/types';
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

const TIER_ORDER: Record<DonorTier, number> = { strategic: 0, major: 1, regular: 2, seasonal: 3 };

export default function Donors({ id }: { id?: string }) {
  const { profile } = useAuth();
  const settings = useSettings();
  const { all: tracks } = useTracks(profile);
  const donorsQ = useCollection<Donor>('donors', [], !!profile);
  const opsQ = useCollection<TrackOperation>('track_ops', [], !!profile);
  const progsQ = useCollection<Program>('programs', [], !!profile);
  const entriesQ = useCollection<FinEntry>('fin_entries', [], !!profile && can.accounting(profile));

  const [tab, setTab] = useState<'list' | 'reminders'>('list');
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState('');
  const [form, setForm] = useState<Donor | 'new' | null>(null);
  const [reportModal, setReportModal] = useState<Donor | null>(null);

  const canEdit = can.editDonors(profile) || can.postEntries(profile);
  const canDel = can.deleteRecords(profile);

  // إحصاءات قوة ومساهمات كل داعم (من عمليات المسارات + القيود المالية المباشرة بدون تكرار)
  const statsByDonor = useMemo(() => {
    const map = new Map<string, { financialSAR: number; inKindSAR: number; count: number; trackSet: Set<string> }>();
    const ensure = (dId: string) => {
      let s = map.get(dId);
      if (!s) map.set(dId, (s = { financialSAR: 0, inKindSAR: 0, count: 0, trackSet: new Set() }));
      return s;
    };
    const countedEntries = new Set<string>();
    opsQ.data.forEach((o) => {
      if (!o.donorId) return;
      const s = ensure(o.donorId);
      const base = toBase(o.amount, o.currency, o.date);
      if (o.type === 'in_kind') s.inKindSAR += base;
      else if (o.type === 'donation') s.financialSAR += base;
      s.count++;
      if (o.trackId) s.trackSet.add(o.trackId);
      if (o.entryId) countedEntries.add(o.entryId);
    });
    entriesQ.data.forEach((e) => {
      const dId = e.donorId || e.links?.donorId;
      if (!dId || e.status !== 'posted' || countedEntries.has(e.id)) return;
      const s = ensure(dId);
      s.financialSAR += e.baseAmount || toBase(e.amount, e.currency, e.date);
      s.count++;
      if (e.trackId) s.trackSet.add(e.trackId);
    });
    return map;
  }, [opsQ.data, entriesQ.data]);

  if (id) {
    const donor = donorsQ.data.find((d) => d.id === id);
    if (!donor) {
      return (
        <Card className="p-6 text-center">
          <p className="font-bold">لم يُعثر على ملف الداعم.</p>
          <Button variant="outline" className="mt-3" onClick={() => go('donors')}>العودة لقائمة المانحين</Button>
        </Card>
      );
    }
    return (
      <DonorProfile
        donor={donor}
        stats={statsByDonor.get(donor.id)}
        ops={opsQ.data.filter((o) => o.donorId === donor.id)}
        programs={progsQ.data.filter((p) => p.donorId === donor.id)}
        entries={entriesQ.data.filter((e) => (e.donorId === donor.id || e.links?.donorId === donor.id) && e.status === 'posted')}
        tracks={tracks}
        canEdit={canEdit}
        canDel={canDel}
        onEdit={() => setForm(donor)}
        onLogReport={() => setReportModal(donor)}
      />
    );
  }

  const q = normalize(search);
  const donors = [...donorsQ.data]
    .filter(
      (d) =>
        (!tierFilter || d.tier === tierFilter) &&
        (!q ||
          normalize(d.name).includes(q) ||
          normalize(d.contactPerson || '').includes(q) ||
          (d.phone || '').includes(q))
    )
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.name.localeCompare(b.name, 'ar'));

  // المانحون المستحق إرسال تقاريرهم (متأخر أو خلال 14 يوما)
  const dueDonors = useMemo(
    () =>
      donorsQ.data
        .filter((d) => d.active && d.reportFrequency !== 'none' && d.nextReportDate)
        .map((d) => ({ donor: d, left: daysUntil(d.nextReportDate)! }))
        .sort((a, b) => a.left - b.left),
    [donorsQ.data]
  );

  const urgentCount = dueDonors.filter((x) => x.left <= 7).length;

  const expList = (fn: typeof exportPdf) => {
    const r: Report = {
      title: 'سجل المانحين والشركاء وتصنيف قوة الداعمين وجدول التقارير',
      headers: ['م', 'اسم الجهة / الداعم', 'النوع', 'تصنيف قوة الداعم', 'إجمالي الدعم ر.س', 'دورية التقرير', 'التقرير القادم', 'الجوال'],
      rows: donors.map((d, i) => {
        const st = statsByDonor.get(d.id);
        return [
          i + 1,
          d.name,
          DONOR_KIND_LABEL[d.kind],
          DONOR_TIER_LABEL[d.tier],
          Math.round(((st?.financialSAR || 0) + (st?.inKindSAR || 0)) * 100) / 100,
          REPORT_FREQ_LABEL[d.reportFrequency],
          fmtDate(d.nextReportDate) || '—',
          d.phone || d.whatsapp || '',
        ];
      }),
      orientation: 'landscape',
      filename: 'سجل_المانحين_وتصنيف_الداعمين',
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  return (
    <>
      <PageHeader
        title="المانحون والشركاء والتقارير الدورية"
        subtitle="تصنيف قوة الداعمين، توثيق المنح المقيدة وغير المقيدة، وتذكيرات إرسال التقارير الدورية (شهري / 3 أشهر / 6 أشهر / سنوي)."
        actions={
          <>
            <Button variant="outline" onClick={() => expList(exportPdf)}>PDF</Button>
            <Button variant="outline" onClick={() => expList(exportExcel)}>Excel</Button>
            {canEdit && <Button onClick={() => setForm('new')}>إضافة داعم / شريك</Button>}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="إجمالي المانحين والشركاء" value={donorsQ.data.length} sub={`${donorsQ.data.filter((d) => d.tier === 'strategic').length} شريك استراتيجي (فئة أ)`} />
        <Stat label="فئة أ + ب (كبار الداعمين)" value={donorsQ.data.filter((d) => d.tier === 'strategic' || d.tier === 'major').length} sub="شركاء استراتيجيون ورئيسيون" />
        <Stat label="تقارير مستحقة خلال 7 أيام" value={urgentCount} sub={urgentCount ? 'تحتاج إرسال تقرير دوري' : 'كل التقارير محدثة'} />
        <Stat
          label="إجمالي الدعم الموثق للداعمين"
          value={`${num([...statsByDonor.values()].reduce((s, x) => s + x.financialSAR + x.inKindSAR, 0))} ر.س`}
          sub="مالي وعيني بالمعادل"
        />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'list', label: `سجل المانحين وتصنيفهم (${donors.length})` },
          { key: 'reminders', label: `جدول وتذكيرات التقارير الدورية${urgentCount ? ` (${urgentCount} مستحق)` : ''}` },
        ]}
      />

      {tab === 'list' && (
        <Card>
          <div className="grid gap-2 border-b border-line p-4 sm:grid-cols-2">
            <Input placeholder="ابحث باسم الداعم أو الشخص المسؤول أو الجوال…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
              <option value="">جميع تصنيفات قوة الداعمين</option>
              {Object.entries(DONOR_TIER_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </div>

          {donors.length === 0 ? (
            <Empty>لا يوجد مانحون أو شركاء مطابقون للبحث.</Empty>
          ) : (
            <Table head={['الجهة / الداعم', 'تصنيف قوة الداعم', 'إجمالي المساهمات', 'دورية التقارير', 'موعد التقرير القادم', '']}>
              {donors.map((d) => {
                const st = statsByDonor.get(d.id);
                const totalSAR = (st?.financialSAR || 0) + (st?.inKindSAR || 0);
                const left = daysUntil(d.nextReportDate);
                return (
                  <tr key={d.id}>
                    <Td>
                      <button onClick={() => go(`donors/${d.id}`)} className="text-right font-extrabold text-ink hover:text-brand cursor-pointer">
                        {d.name}
                      </button>
                      <div className="text-xs text-muted">
                        {DONOR_KIND_LABEL[d.kind]}
                        {d.contactPerson ? ` · ${d.contactPerson}` : ''}
                      </div>
                    </Td>
                    <Td>
                      <Badge tone={DONOR_TIER_TONE[d.tier]}>{DONOR_TIER_LABEL[d.tier]}</Badge>
                    </Td>
                    <Td className="whitespace-nowrap text-sm">
                      <b>{num(totalSAR)} ر.س</b>
                      {st && st.trackSet.size > 0 && (
                        <div className="text-xs text-muted">{st.count} مساهمة · {st.trackSet.size} مسارات</div>
                      )}
                    </Td>
                    <Td className="text-sm">{REPORT_FREQ_LABEL[d.reportFrequency]}</Td>
                    <Td className="whitespace-nowrap text-sm">
                      {d.reportFrequency === 'none' || !d.nextReportDate ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <div>
                          <div>{fmtDate(d.nextReportDate)}</div>
                          {left !== null && left < 0 && <Badge tone="red">متأخر {Math.abs(left)} يوم</Badge>}
                          {left !== null && left >= 0 && left <= 7 && <Badge tone="amber">يستحق خلال {left} يوم</Badge>}
                        </div>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-left">
                      <Button size="sm" variant="ghost" onClick={() => go(`donors/${d.id}`)}>ملف الداعم</Button>
                      {canEdit && <Button size="sm" variant="outline" onClick={() => setReportModal(d)}>إرسال تقرير</Button>}
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      )}

      {tab === 'reminders' && (
        <Card>
          <div className="border-b border-line p-4">
            <div className="font-extrabold">جدول استحقاق التقارير الدورية للمانحين</div>
            <div className="text-xs text-muted">
              الافتراضي شهري، ويمكن ضبط كل داعم على (شهري / كل 3 أشهر / كل 6 أشهر / سنوي). عند توثيق الإرسال ينتقل الموعد القادم تلقائيا.
            </div>
          </div>
          {dueDonors.length === 0 ? (
            <Empty>لا توجد مواعيد تقارير مجدولة حاليا.</Empty>
          ) : (
            <Table head={['الداعم', 'القوة', 'الدورية', 'آخر تقرير أُرسل', 'موعد الاستحقاق', 'الحالة', 'إجراءات']}>
              {dueDonors.map(({ donor: d, left }) => {
                const phone = d.whatsapp || d.phone;
                const periodTxt = `${REPORT_FREQ_LABEL[d.reportFrequency]} — حتى ${fmtDate(today())}`;
                return (
                  <tr key={d.id} className={cx(left < 0 && 'bg-red-50/40', left >= 0 && left <= 7 && 'bg-amber-50/40')}>
                    <Td>
                      <button onClick={() => go(`donors/${d.id}`)} className="font-bold hover:text-brand cursor-pointer">
                        {d.name}
                      </button>
                      {d.contactPerson && <div className="text-xs text-muted">{d.contactPerson}</div>}
                    </Td>
                    <Td><Badge tone={DONOR_TIER_TONE[d.tier]}>{DONOR_TIER_LABEL[d.tier]}</Badge></Td>
                    <Td className="text-sm">{REPORT_FREQ_LABEL[d.reportFrequency]}</Td>
                    <Td className="text-sm">{fmtDate(d.lastReportDate) || 'لم يُرسل بعد'}</Td>
                    <Td className="whitespace-nowrap font-bold">{fmtDate(d.nextReportDate)}</Td>
                    <Td>
                      {left < 0 ? (
                        <Badge tone="red">متأخر {Math.abs(left)} يوم</Badge>
                      ) : left === 0 ? (
                        <Badge tone="red">يستحق اليوم</Badge>
                      ) : left <= 7 ? (
                        <Badge tone="amber">خلال {left} أيام</Badge>
                      ) : (
                        <Badge tone="green">بعد {left} يوم</Badge>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-left">
                      <Button size="sm" variant="ghost" onClick={() => go(`donors/${d.id}`)}>تصدير التقرير</Button>
                      {intlPhone(phone) && (
                        <a
                          href={waLink(phone, donorReportMessage(settings.donorReportTemplate, d.contactPerson || d.name, periodTxt))}
                          target="_blank"
                          rel="noreferrer"
                          className="mx-1 inline-flex h-8 items-center rounded-lg border border-brand px-2.5 text-xs font-bold text-brand hover:bg-brand-soft"
                        >
                          واتساب
                        </a>
                      )}
                      {canEdit && <Button size="sm" onClick={() => setReportModal(d)}>تأكيد الإرسال</Button>}
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      )}

      {form && (
        <DonorFormModal
          donor={form === 'new' ? null : form}
          tracks={tracks}
          onClose={() => setForm(null)}
        />
      )}

      {reportModal && (
        <LogReportModal
          donor={reportModal}
          onClose={() => setReportModal(null)}
        />
      )}
    </>
  );
}

/* ==================== ملف الداعم التفصيلي وتقرير الحوكمة الخاص به ==================== */

function DonorProfile({
  donor,
  stats,
  ops,
  programs,
  entries,
  tracks,
  canEdit,
  canDel,
  onEdit,
  onLogReport,
}: {
  donor: Donor;
  stats?: { financialSAR: number; inKindSAR: number; count: number; trackSet: Set<string> };
  ops: TrackOperation[];
  programs: Program[];
  entries: FinEntry[];
  tracks: { id: string; name: string }[];
  canEdit: boolean;
  canDel: boolean;
  onEdit: () => void;
  onLogReport: () => void;
}) {
  const { profile } = useAuth();
  const settings = useSettings();
  const [form, setForm] = useState(false);
  const [logModal, setLogModal] = useState(false);

  const trackName = (id?: string) => tracks.find((t) => t.id === id)?.name || 'عام للمؤسسة';
  const phone = donor.whatsapp || donor.phone;

  const exportDonorGovernanceReport = (fn: typeof exportPdf) => {
    const rows: (string | number)[][] = [];
    ops.forEach((o, i) => {
      rows.push([
        i + 1,
        fmtDate(o.date),
        o.trackName,
        o.programName || o.title,
        o.type === 'in_kind' ? `دعم عيني (${o.quantity || 0} ${o.unit || ''})` : money(o.amount, o.currency),
        o.status === 'completed' ? 'منفذ وموثق' : 'قيد الاعتماد',
      ]);
    });
    const counted = new Set(ops.map((o) => o.entryId).filter(Boolean));
    entries
      .filter((e) => !counted.has(e.id))
      .forEach((e) => {
        rows.push([
          rows.length + 1,
          fmtDate(e.date),
          trackName(e.trackId),
          e.notes || 'مساهمة مالية مباشرة',
          money(e.amount, e.currency),
          'معتمد في الصندوق الرئيسي',
        ]);
      });

    const r: Report = {
      title: `التقرير الدوري للحوكمة والأثر — ${donor.name}`,
      info: [
        ['تصنيف الشراكة', DONOR_TIER_LABEL[donor.tier]],
        ['دورية التقارير', REPORT_FREQ_LABEL[donor.reportFrequency]],
        ['إجمالي الدعم المالي (معادل)', `${num(stats?.financialSAR || 0)} ر.س`],
        ['قيمة الدعم العيني (معادل)', `${num(stats?.inKindSAR || 0)} ر.س`],
        ['عدد البرامج الممولة', String(programs.length)],
      ],
      headers: ['م', 'التاريخ', 'المسار المستفيد', 'البرنامج / البيان', 'المساهمة', 'حالة التنفيذ'],
      rows,
      filename: `تقرير_الداعم_${donor.name}_${today()}`,
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  void onEdit;
  void onLogReport;

  return (
    <>
      <div className="mb-3">
        <button onClick={() => go('donors')} className="text-sm font-bold text-brand hover:underline cursor-pointer">
          ← العودة لسجل المانحين والشركاء
        </button>
      </div>

      <PageHeader
        title={donor.name}
        subtitle={`${DONOR_KIND_LABEL[donor.kind]} · ${DONOR_TIER_LABEL[donor.tier]} · التذكير بالتقارير: ${REPORT_FREQ_LABEL[donor.reportFrequency]}`}
        actions={
          <>
            <Button variant="outline" onClick={() => exportDonorGovernanceReport(exportPdf)}>تقرير الداعم PDF</Button>
            <Button variant="outline" onClick={() => exportDonorGovernanceReport(exportExcel)}>Excel</Button>
            {intlPhone(phone) && (
              <a
                href={waLink(phone, donorReportMessage(settings.donorReportTemplate, donor.contactPerson || donor.name, REPORT_FREQ_LABEL[donor.reportFrequency]))}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center rounded-lg border border-brand px-4 text-sm font-bold text-brand hover:bg-brand-soft"
              >
                مراسلة واتساب
              </a>
            )}
            {canEdit && <Button onClick={() => setLogModal(true)}>توثيق إرسال تقرير</Button>}
            {canEdit && <Button variant="ghost" onClick={() => setForm(true)}>تعديل</Button>}
            {canDel && (
              <Button
                variant="danger"
                onClick={() =>
                  window.confirm(`حذف ملف الداعم "${donor.name}"؟`) &&
                  deleteDonor(profile!, donor).then(() => go('donors')).catch((e) => toast(errorText(e), true))
                }
              >
                حذف
              </Button>
            )}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="الدعم المالي الموثق" value={`${num(stats?.financialSAR || 0)} ر.س`} sub="بالمعادل السعودي" />
        <Stat label="الدعم العيني الموثق" value={`${num(stats?.inKindSAR || 0)} ر.س`} sub="حقائب ومستلزمات وتجهيزات" />
        <Stat label="البرامج الممولة" value={programs.length} sub={`${stats?.trackSet.size || 0} مسارات مستفيدة`} />
        <Stat
          label="موعد التقرير القادم"
          value={fmtDate(donor.nextReportDate) || 'غير مجدول'}
          sub={donor.lastReportDate ? `آخر إرسال: ${fmtDate(donor.lastReportDate)}` : 'لم يُرسل تقرير بعد'}
        />
      </div>

      <div className="space-y-6">
        <Card>
          <div className="border-b border-line p-4 font-extrabold">المساهمات والمنح المالية والعينية ({ops.length})</div>
          {ops.length === 0 ? (
            <Empty>لا توجد مساهمات مسجلة من شاشات المسارات لهذا الداعم بعد.</Empty>
          ) : (
            <Table head={['التاريخ', 'المسار', 'البيان / البرنامج', 'القيمة / الكمية', 'الحالة']}>
              {ops.map((o) => (
                <tr key={o.id}>
                  <Td className="whitespace-nowrap text-sm">{fmtDate(o.date)}</Td>
                  <Td className="font-bold text-brand-dark">{o.trackName}</Td>
                  <Td>
                    <div className="font-bold">{o.title}</div>
                    {o.programName && <div className="text-xs text-muted">{o.programName}</div>}
                  </Td>
                  <Td className="whitespace-nowrap font-bold">
                    {o.type === 'in_kind' && o.quantity
                      ? `${num(o.quantity)} ${o.unit || ''} (وُزّع ${num(o.distributedQty || 0)})`
                      : money(o.amount, o.currency)}
                  </Td>
                  <Td>
                    <Badge tone={o.status === 'pending' ? 'amber' : 'green'}>
                      {o.status === 'pending' ? 'بانتظار التثبيت' : 'مثبت ومعتمد'}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card>
          <div className="border-b border-line p-4 font-extrabold">سجل الحوكمة للتقارير الدورية المرسلة للداعم ({donor.reportLogs?.length || 0})</div>
          {!donor.reportLogs?.length ? (
            <Empty>لم يُوثّق إرسال تقارير دورية لهذا الداعم بعد.</Empty>
          ) : (
            <Table head={['تاريخ الإرسال', 'الفترة المشمولة', 'قناة الإرسال', 'أُرسل بواسطة', 'ملاحظات']}>
              {donor.reportLogs.map((l) => (
                <tr key={l.id}>
                  <Td className="whitespace-nowrap font-bold">{fmtDate(l.date)}</Td>
                  <Td>{l.periodLabel}</Td>
                  <Td><Badge tone="blue">{l.channel}</Badge></Td>
                  <Td className="text-sm">{l.by}</Td>
                  <Td className="text-sm text-muted">{l.notes || '—'}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {form && <DonorFormModal donor={donor} tracks={tracks as any} onClose={() => setForm(false)} />}
      {logModal && <LogReportModal donor={donor} onClose={() => setLogModal(false)} />}
    </>
  );
}

/* ==================== نافذة إضافة/تعديل داعم ==================== */

function DonorFormModal({
  donor,
  tracks,
  onClose,
}: {
  donor: Donor | null;
  tracks: { id: string; name: string }[];
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const [f, setF] = useState({
    name: donor?.name || '',
    kind: (donor?.kind || 'foundation') as DonorKind,
    tier: (donor?.tier || 'major') as DonorTier,
    contactPerson: donor?.contactPerson || '',
    phone: donor?.phone || '',
    whatsapp: donor?.whatsapp || '',
    email: donor?.email || '',
    city: donor?.city || '',
    reportFrequency: (donor?.reportFrequency || 'monthly') as ReportFreq,
    nextReportDate: donor?.nextReportDate || nextReportDateFrom(today(), 'monthly'),
    restriction: (donor?.restriction || 'both') as 'unrestricted' | 'restricted' | 'both',
    preferredTracks: donor?.preferredTracks || ([] as string[]),
    active: donor?.active ?? true,
    notes: donor?.notes || '',
  });
  const [busy, setBusy] = useState(false);

  const changeFreq = (freq: ReportFreq) => {
    setF({
      ...f,
      reportFrequency: freq,
      nextReportDate: freq === 'none' ? '' : nextReportDateFrom(donor?.lastReportDate || today(), freq),
    });
  };

  const toggleTrack = (tId: string) => {
    const s = new Set(f.preferredTracks);
    s.has(tId) ? s.delete(tId) : s.add(tId);
    setF({ ...f, preferredTracks: [...s] });
  };

  const submit = async () => {
    if (!f.name.trim()) return toast('اكتب اسم الداعم أو الجهة المانحة', true);
    setBusy(true);
    try {
      await saveDonor(profile!, {
        ...(donor ? { id: donor.id, lastReportDate: donor.lastReportDate, reportLogs: donor.reportLogs } : {}),
        ...f,
        name: f.name.trim(),
      });
      toast('تم حفظ بيانات الداعم');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={donor ? `تعديل بيانات الداعم: ${donor.name}` : 'إضافة داعم / شريك جديد'}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>حفظ الداعم</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="اسم الجهة المانحة / الداعم">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label="نوع الجهة">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as DonorKind })}>
            {Object.entries(DONOR_KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="تصنيف قوة الداعم (لأولوية المتابعة والشراكة)">
          <Select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value as DonorTier })}>
            {Object.entries(DONOR_TIER_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="دورية التذكير بإرسال التقارير للداعم">
          <Select value={f.reportFrequency} onChange={(e) => changeFreq(e.target.value as ReportFreq)}>
            {Object.entries(REPORT_FREQ_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        {f.reportFrequency !== 'none' && (
          <Field label="موعد التقرير القادم (يمكن تعديله يدويا)">
            <Input type="date" value={f.nextReportDate} onChange={(e) => setF({ ...f, nextReportDate: e.target.value })} />
          </Field>
        )}
        <Field label="طبيعة التمويل المعتادة">
          <Select value={f.restriction} onChange={(e) => setF({ ...f, restriction: e.target.value as any })}>
            <option value="both">عام ومقيد للمسارات</option>
            <option value="restricted">مقيد لمسار / مشروع محدد</option>
            <option value="unrestricted">دعم عام غير مقيد للمؤسسة</option>
          </Select>
        </Field>
        <Field label="الشخص المسؤول للتواصل">
          <Input value={f.contactPerson} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} />
        </Field>
        <Field label="رقم الجوال / الواتساب">
          <Input className="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value, whatsapp: e.target.value })} />
        </Field>
        <Field label="البريد الإلكتروني الرسمي">
          <Input className="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="المدينة / الدولة">
          <Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
        </Field>

        <div className="sm:col-span-2">
          <div className="mb-1.5 text-sm font-bold text-ink-2">المسارات التي يهتم بدعمها</div>
          <div className="flex flex-wrap gap-2">
            {tracks.map((t) => {
              const on = f.preferredTracks.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTrack(t.id)}
                  className={cx(
                    'rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer',
                    on ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-white text-muted'
                  )}
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>

        <Field label="ملاحظات وتفضيلات الداعم في التقارير" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/* ==================== نافذة توثيق إرسال التقرير الدوري ==================== */

function LogReportModal({ donor, onClose }: { donor: Donor; onClose: () => void }) {
  const { profile } = useAuth();
  const [date, setDate] = useState(today());
  const [periodLabel, setPeriodLabel] = useState(`تقرير ${REPORT_FREQ_LABEL[donor.reportFrequency]} — ${today().slice(0, 7)}`);
  const [channel, setChannel] = useState('واتساب + ملف PDF');
  const [nextDate, setNextDate] = useState(
    donor.reportFrequency === 'none' ? '' : nextReportDateFrom(today(), donor.reportFrequency)
  );
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!periodLabel.trim()) return toast('اكتب عنوان أو فترة التقرير', true);
    setBusy(true);
    try {
      await logDonorReportSent(profile!, donor, {
        date,
        periodLabel: periodLabel.trim(),
        channel,
        notes: notes.trim() || undefined,
        nextDateOverride: nextDate || undefined,
      });
      toast('تم توثيق إرسال التقرير وتحديث الموعد القادم تلقائيا');
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`توثيق إرسال تقرير دوري — ${donor.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} busy={busy}>تأكيد الإرسال وجدولة القادم</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="تاريخ الإرسال">
          <Input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (donor.reportFrequency !== 'none') setNextDate(nextReportDateFrom(e.target.value, donor.reportFrequency));
            }}
          />
        </Field>
        <Field label="عنوان / فترة التقرير المرسل">
          <Input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} />
        </Field>
        <Field label="طريقة / قناة الإرسال">
          <Select value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="واتساب + ملف PDF">واتساب + ملف PDF</option>
            <option value="بريد إلكتروني رسمي">بريد إلكتروني رسمي</option>
            <option value="تسليم ورقي / اجتماع رسمي">تسليم ورقي / اجتماع رسمي</option>
          </Select>
        </Field>
        {donor.reportFrequency !== 'none' && (
          <Field
            label="موعد التذكير القادم (مُرحّل تلقائيا حسب دورية الداعم)"
            hint={`الدورية الحالية: ${REPORT_FREQ_LABEL[donor.reportFrequency]}`}
          >
            <Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </Field>
        )}
        <Field label="ملاحظات / رد الداعم (اختياري)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
