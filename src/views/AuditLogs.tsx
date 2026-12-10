import { useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection } from '../lib/store';
import { useSettings } from '../lib/hooks';
import { AUDIT_ACTION_LABEL } from '../lib/audit';
import { ROLE_LABELS } from '../lib/roles';
import { fmtDateTime, normalize } from '../lib/format';
import { exportExcel, exportPdf, type Report } from '../lib/exporter';
import type { AuditAction, AuditLog } from '../lib/types';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Table, Td, errorText, toast } from '../ui';

const ACTION_TONE: Record<AuditAction, 'green' | 'blue' | 'amber' | 'red' | 'purple' | 'gray'> = {
  login: 'blue',
  logout: 'gray',
  idle_logout: 'amber',
  create: 'green',
  update: 'blue',
  delete: 'red',
  approve: 'green',
  report_sent: 'purple',
  lock_month: 'amber',
  unlock_month: 'red',
  backup: 'gray',
  migrate: 'purple',
};

export default function AuditLogs() {
  const { profile } = useAuth();
  const settings = useSettings();
  const logsQ = useCollection<AuditLog>('audit_logs', [], !!profile);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');

  const users = useMemo(
    () => [...new Map(logsQ.data.map((l) => [l.userId, l.userName])).entries()],
    [logsQ.data]
  );

  const q = normalize(search);
  const list = useMemo(
    () =>
      [...logsQ.data]
        .filter(
          (l) =>
            (!actionFilter || l.action === actionFilter) &&
            (!userFilter || l.userId === userFilter) &&
            (!q ||
              normalize(l.summary).includes(q) ||
              normalize(l.section).includes(q) ||
              normalize(l.userName).includes(q))
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [logsQ.data, actionFilter, userFilter, q]
  );

  const exp = (fn: typeof exportPdf) => {
    const r: Report = {
      title: 'سجل التدقيق والرقابة والحوكمة (الدخول والخروج والعمليات)',
      info: [['عدد العمليات الموثقة', String(list.length)]],
      headers: ['التاريخ والوقت', 'المستخدم', 'الدور', 'نوع العملية', 'القسم', 'التفاصيل'],
      rows: list.slice(0, 500).map((l) => [
        fmtDateTime(l.createdAt),
        l.userName,
        ROLE_LABELS[l.userRole] || l.userRole,
        AUDIT_ACTION_LABEL[l.action] || l.action,
        l.section,
        l.summary,
      ]),
      orientation: 'landscape',
      filename: 'سجل_التدقيق_والرقابة_مؤسسة_حياة',
    };
    fn(r, settings).catch((e) => toast(errorText(e), true));
  };

  return (
    <>
      <PageHeader
        title="سجل التدقيق والرقابة والحوكمة"
        subtitle="سجل رقابي غير قابل للتعديل أو الحذف يوثق كل عملية تسجيل دخول وخروج (يدوي أو تلقائي بعد 5 دقائق) وكل إضافة أو تعديل أو اعتماد."
        actions={
          <>
            <Button variant="outline" onClick={() => exp(exportPdf)}>تصدير PDF</Button>
            <Button variant="outline" onClick={() => exp(exportExcel)}>تصدير Excel</Button>
          </>
        }
      />

      <Card>
        <div className="grid gap-2 border-b border-line p-4 sm:grid-cols-3">
          <Input placeholder="ابحث في تفاصيل العملية أو القسم أو المستخدم…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
            <option value="">كل أنواع العمليات</option>
            {Object.entries(AUDIT_ACTION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
          <Select value={userFilter} onChange={(e) => setUserFilter(e.target.value)}>
            <option value="">جميع المستخدمين</option>
            {users.map(([uid, uname]) => (
              <option key={uid} value={uid}>{uname}</option>
            ))}
          </Select>
        </div>

        {list.length === 0 ? (
          <Empty>لا توجد سجلات مطابقة.</Empty>
        ) : (
          <Table head={['التاريخ والوقت', 'المستخدم', 'العملية', 'القسم', 'تفاصيل العملية']}>
            {list.slice(0, 250).map((l) => (
              <tr key={l.id}>
                <Td className="ltr whitespace-nowrap text-right text-xs text-muted">{fmtDateTime(l.createdAt)}</Td>
                <Td>
                  <div className="font-bold text-sm">{l.userName}</div>
                  <div className="text-[11px] text-muted">{ROLE_LABELS[l.userRole] || l.userRole}</div>
                </Td>
                <Td>
                  <Badge tone={ACTION_TONE[l.action] || 'gray'}>{AUDIT_ACTION_LABEL[l.action] || l.action}</Badge>
                </Td>
                <Td className="whitespace-nowrap text-sm font-bold text-brand-dark">{l.section}</Td>
                <Td className="text-sm">{l.summary}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
