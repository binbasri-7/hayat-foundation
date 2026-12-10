import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection } from '../lib/store';
import { useTracks } from '../lib/tracks';
import { canAccessTrack } from '../lib/roles';
import { go, useSettings } from '../lib/hooks';
import { normalize } from '../lib/format';
import { exportExcel, exportPdf, type Report } from '../lib/exporter';
import type { Beneficiary, BeneficiaryRole } from '../lib/types';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Table, Td, errorText, toast } from '../ui';

const ROLE_LABEL: Record<BeneficiaryRole, string> = {
  beneficiary: 'مستفيد',
  student: 'طالب / متدرب',
  player: 'لاعب / منتسب',
  volunteer: 'متطوع',
  teacher: 'معلم / مشرف',
};

export default function Beneficiaries() {
  const { profile } = useAuth();
  const settings = useSettings();
  const { visible } = useTracks(profile);
  const all = useCollection<Beneficiary>('beneficiaries', [], !!profile);
  const [search, setSearch] = useState('');
  const [trackFilter, setTrackFilter] = useState('');
  const [kindFilter, setKindFilter] = useState('');

  const q = normalize(search);
  const list = all.data
    .filter((b) => canAccessTrack(profile, b.trackId))
    .filter(
      (b) =>
        (!trackFilter || b.trackId === trackFilter) &&
        (!kindFilter || b.kind === kindFilter) &&
        (!q ||
          normalize(b.name).includes(q) ||
          (b.phone || '').includes(q) ||
          normalize(b.programName || '').includes(q) ||
          normalize(b.city || '').includes(q))
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  const exp = (fn: typeof exportPdf) => {
    const r: Report = {
      title: 'السجل الموحد للمستفيدين والطلاب والمتطوعين',
      info: [['إجمالي السجلات المعروضة', String(list.length)]],
      headers: ['م', 'الاسم', 'الصفة', 'المسار', 'البرنامج / الحلقة', 'الجوال', 'المدينة', 'المستوى / التقدم'],
      rows: list.map((b, i) => [
        i + 1,
        b.name,
        ROLE_LABEL[b.kind],
        b.trackName,
        b.programName || 'عام',
        b.phone || b.guardianPhone || '',
        b.city || '',
        b.levelOrProgress || '',
      ]),
      orientation: 'landscape',
      filename: 'سجل_المستفيدين_والمتطوعين_مؤسسة_حياة',
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  return (
    <>
      <PageHeader
        title="المستفيدون والمتطوعون"
        subtitle="قاعدة البيانات الموحدة للمستفيدين والطلاب واللاعبين والمتطوعين عبر مسارات المؤسسة (الإضافة تتم من داخل كل مسار)."
        actions={
          <>
            <Button variant="outline" onClick={() => exp(exportPdf)}>تصدير PDF</Button>
            <Button variant="outline" onClick={() => exp(exportExcel)}>تصدير Excel</Button>
          </>
        }
      />

      <Card>
        <div className="grid gap-2 border-b border-line p-4 sm:grid-cols-3">
          <Input placeholder="بحث بالاسم أو الجوال أو البرنامج أو المدينة…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={trackFilter} onChange={(e) => setTrackFilter(e.target.value)}>
            <option value="">جميع المسارات ({visible.length})</option>
            {visible.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
          <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="">كل الصفات (مستفيدون / طلاب / متطوعون)</option>
            {Object.entries(ROLE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </div>

        {list.length === 0 ? (
          <Empty>لا توجد سجلات مطابقة.</Empty>
        ) : (
          <Table head={['الاسم', 'الصفة', 'المسار', 'البرنامج / الحلقة', 'الجوال', 'المستوى / التقدم', '']}>
            {list.map((b) => (
              <tr key={b.id}>
                <Td>
                  <div className="font-bold">{b.name}</div>
                  {b.city && <div className="text-xs text-muted">{b.city}</div>}
                </Td>
                <Td><Badge tone={b.kind === 'volunteer' ? 'purple' : 'green'}>{ROLE_LABEL[b.kind]}</Badge></Td>
                <Td className="text-sm font-bold text-brand-dark">{b.trackName}</Td>
                <Td className="text-sm">{b.programName || 'عام'}</Td>
                <Td className="ltr text-right text-sm">{b.phone || b.guardianPhone || '—'}</Td>
                <Td className="text-sm">{b.levelOrProgress || '—'}</Td>
                <Td className="text-left">
                  <Button size="sm" variant="ghost" onClick={() => go(`tracks/${b.trackId}`)}>فتح المسار</Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
