import { useMemo } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection } from '../lib/store';
import { useTracks } from '../lib/tracks';
import { can, canAccessTrack, isReadOnlyRole, ROLE_LABELS } from '../lib/roles';
import { go } from '../lib/hooks';
import { useBalances, useDrafts, useFinAccounts } from '../lib/finHooks';
import { baseOf } from '../lib/finance';
import { DONOR_TIER_LABEL, DONOR_TIER_TONE, REPORT_FREQ_LABEL, daysUntil, fmtDate, num } from '../lib/format';
import type { Beneficiary, Debt, Donor, Program, TrackOperation } from '../lib/types';
import { Badge, Button, Card, Empty, PageHeader, Stat, Table, Td } from '../ui';
import TasksPanel from './Tasks';
import { Amounts } from './finance/common';

export default function Dashboard() {
  const { profile } = useAuth();
  const { visible } = useTracks(profile);

  const showTracks = can.viewTracks(profile);
  const showDonors = can.viewDonors(profile);
  const showFinance = can.accounting(profile);

  const programsQ = useCollection<Program>('programs', [], !!profile && showTracks);
  const benQ = useCollection<Beneficiary>('beneficiaries', [], !!profile && showTracks);
  const opsQ = useCollection<TrackOperation>('track_ops', [], !!profile && (showTracks || showFinance));
  const donorsQ = useCollection<Donor>('donors', [], !!profile && showDonors);
  const debtsQ = useCollection<Debt>('debts', [], !!profile && showFinance);

  const accounts = useFinAccounts();
  const { balances } = useBalances(!!profile && showFinance);
  const drafts = useDrafts(!!profile && showFinance);

  const programs = useMemo(() => programsQ.data.filter((p) => canAccessTrack(profile, p.trackId)), [programsQ.data, profile]);
  const beneficiaries = useMemo(() => benQ.data.filter((b) => canAccessTrack(profile, b.trackId)), [benQ.data, profile]);
  const ops = useMemo(() => opsQ.data.filter((o) => canAccessTrack(profile, o.trackId)), [opsQ.data, profile]);

  const totalBeneficiaries = useMemo(() => {
    const directCount = beneficiaries.filter((b) => b.kind !== 'volunteer').length;
    const generalEventsCount = programs.reduce((s, p) => s + (p.actualBeneficiaries || 0), 0);
    return Math.max(directCount, generalEventsCount) || directCount;
  }, [beneficiaries, programs]);

  const volunteersCount = beneficiaries.filter((b) => b.kind === 'volunteer').length;

  // تذكيرات تقارير المانحين المستحقة الآن أو خلال 7 أيام
  const dueDonorReports = useMemo(
    () =>
      donorsQ.data
        .filter((d) => d.active && d.reportFrequency !== 'none' && d.nextReportDate)
        .map((d) => ({ donor: d, left: daysUntil(d.nextReportDate)! }))
        .filter((x) => x.left <= 7)
        .sort((a, b) => a.left - b.left),
    [donorsQ.data]
  );

  const requestedDebts = debtsQ.data.filter((d) => d.status === 'requested');
  const cashAccs = accounts.cash.filter((a) => a.active);
  const totalCashSAR = useMemo(
    () => Math.round(cashAccs.reduce((s, a) => s + baseOf(balances[a.id]), 0) * 100) / 100,
    [cashAccs, balances]
  );

  return (
    <>
      <PageHeader
        title={`مرحبا، ${profile?.name || ''}`}
        subtitle={`${ROLE_LABELS[profile!.role]}${profile?.title ? ` · ${profile.title}` : ''} — لوحة الحوكمة والأثر والمتابعة التنفيذية`}
        actions={
          isReadOnlyRole(profile) ? (
            <Badge tone="purple">وضع الرقابة والحوكمة (قراءة فقط)</Badge>
          ) : undefined
        }
      />

      {/* تنبيهات الحوكمة والإجراءات العاجلة */}
      {(dueDonorReports.length > 0 || (showFinance && drafts.data.length > 0) || (showFinance && requestedDebts.length > 0)) && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          {dueDonorReports.length > 0 && (
            <Card className="border-amber-300 bg-amber-50/60 p-4">
              <div className="text-xs font-extrabold text-amber-800">تذكير تقارير المانحين الدورية</div>
              <div className="mt-1 text-lg font-extrabold text-ink">{dueDonorReports.length} داعم يستحق التقرير</div>
              <div className="mt-2">
                <Button size="sm" onClick={() => go('donors')}>فتح جدول التقارير</Button>
              </div>
            </Card>
          )}
          {showFinance && drafts.data.length > 0 && (
            <Card className="border-brand bg-brand-soft/60 p-4">
              <div className="text-xs font-extrabold text-brand-dark">عمليات ومسودات بانتظار التثبيت</div>
              <div className="mt-1 text-lg font-extrabold text-ink">{drafts.data.length} عملية معلقة</div>
              <div className="mt-2">
                <Button size="sm" onClick={() => go('finance')}>مراجعة وتثبيت</Button>
              </div>
            </Card>
          )}
          {showFinance && requestedDebts.length > 0 && (
            <Card className="border-red-200 bg-red-50/50 p-4">
              <div className="text-xs font-extrabold text-red-700">طلبات صرف عهد ومبالغ</div>
              <div className="mt-1 text-lg font-extrabold text-ink">{requestedDebts.length} طلب بانتظار الصرف</div>
              <div className="mt-2">
                <Button size="sm" variant="outline" onClick={() => go('finance')}>فتح المالية</Button>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* مؤشرات الأثر الرئيسية للمؤسسة */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          label="المسارات المتاحة"
          value={visible.length}
          sub={`${visible.filter((t) => t.status === 'active').length} نشطة · ${visible.filter((t) => t.status === 'study').length} قيد الدراسة`}
        />
        <Stat
          label="البرامج والحلقات"
          value={programs.length}
          sub={`${programs.filter((p) => p.status === 'running').length} جارية التنفيذ`}
        />
        <Stat
          label="إجمالي المستفيدين"
          value={num(totalBeneficiaries)}
          sub={volunteersCount ? `+ ${num(volunteersCount)} متطوع ومتطوعة` : 'مستفيد ومستفيدة'}
        />
        {showFinance ? (
          <Stat
            label="رصيد صناديق المؤسسة"
            value={`${num(totalCashSAR)} ر.س`}
            sub="الصندوق الرئيسي + النثريات"
          />
        ) : showDonors ? (
          <Stat
            label="المانحون والشركاء"
            value={donorsQ.data.length}
            sub={`${donorsQ.data.filter((d) => d.tier === 'strategic').length} شريك استراتيجي`}
          />
        ) : (
          <Stat label="عمليات المسار" value={ops.length} sub="مشتريات ودعم" />
        )}
      </div>

      {/* المهام المسندة والمراجعات */}
      <TasksPanel />

      {/* جدول تذكير تقارير المانحين المستحقة */}
      {showDonors && dueDonorReports.length > 0 && (
        <Card className="mb-6">
          <div className="flex items-center justify-between border-b border-line p-4">
            <div>
              <div className="font-extrabold">تقارير داعمين مستحقة الإرسال (حوكمة وعلاقات مانحين)</div>
              <div className="text-xs text-muted">الداعمون الذين حان موعد تقريرهم الدوري أو يتبقى له أقل من 7 أيام.</div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => go('donors')}>كل المانحين</Button>
          </div>
          <Table head={['الداعم', 'تصنيف القوة', 'الدورية', 'موعد الاستحقاق', 'الحالة', '']}>
            {dueDonorReports.slice(0, 6).map(({ donor: d, left }) => (
              <tr key={d.id}>
                <Td className="font-bold">{d.name}</Td>
                <Td><Badge tone={DONOR_TIER_TONE[d.tier]}>{DONOR_TIER_LABEL[d.tier]}</Badge></Td>
                <Td className="text-sm">{REPORT_FREQ_LABEL[d.reportFrequency]}</Td>
                <Td className="whitespace-nowrap font-bold">{fmtDate(d.nextReportDate)}</Td>
                <Td>
                  {left < 0 ? (
                    <Badge tone="red">متأخر {Math.abs(left)} يوم</Badge>
                  ) : left === 0 ? (
                    <Badge tone="red">اليوم</Badge>
                  ) : (
                    <Badge tone="amber">خلال {left} أيام</Badge>
                  )}
                </Td>
                <Td className="text-left">
                  <Button size="sm" variant="outline" onClick={() => go(`donors/${d.id}`)}>ملف التقرير</Button>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {/* ملخص الصندوق الرئيسي للقيادة والمستشارين والمالية */}
      {showFinance && cashAccs.length > 0 && (
        <Card className="mb-6">
          <div className="flex items-center justify-between border-b border-line p-4">
            <div className="font-extrabold">أرصدة الصندوق الرئيسي وصناديق المؤسسة</div>
            <Button size="sm" variant="ghost" onClick={() => go('finance')}>فتح قسم المالية</Button>
          </div>
          <Table head={['الصندوق', 'الأرصدة بالعملات الأصلية', 'المعادل بالريال السعودي']}>
            {cashAccs.map((a) => (
              <tr key={a.id}>
                <Td className="font-bold">{a.name}</Td>
                <Td><Amounts v={balances[a.id] || {}} /></Td>
                <Td className="ltr text-right font-extrabold text-brand-dark">{num(baseOf(balances[a.id]))} ر.س</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {/* وصول سريع لمسارات المؤسسة */}
      {showTracks && (
        <Card>
          <div className="flex items-center justify-between border-b border-line p-4">
            <div className="font-extrabold">مسارات المؤسسة ({visible.length})</div>
            <Button size="sm" variant="ghost" onClick={() => go('tracks')}>عرض التفصيل</Button>
          </div>
          {visible.length === 0 ? (
            <Empty>لا توجد مسارات مخصصة لحسابك.</Empty>
          ) : (
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((t) => {
                const pCount = programs.filter((p) => p.trackId === t.id).length;
                const bCount = beneficiaries.filter((b) => b.trackId === t.id && b.kind !== 'volunteer').length;
                return (
                  <button
                    key={t.id}
                    onClick={() => go(`tracks/${t.id}`)}
                    className="rounded-xl border border-line p-4 text-right transition-colors hover:border-brand hover:bg-brand-soft/30 cursor-pointer"
                  >
                    <div className="text-xs font-bold text-brand">{t.category}</div>
                    <div className="mt-0.5 font-extrabold text-ink">{t.name}</div>
                    <div className="mt-2 text-xs text-muted">
                      {pCount} برنامج/نشاط · {bCount} مستفيد
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
