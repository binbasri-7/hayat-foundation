import { collection, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import { clearDirty } from './session';
import { today } from './format';
import { logAudit } from './audit';
import type { Role } from './types';

export const COLLECTIONS: { name: string; label: string }[] = [
  { name: 'tracks', label: 'المسارات' },
  { name: 'programs', label: 'البرامج والأنشطة' },
  { name: 'beneficiaries', label: 'المستفيدون والمتطوعون' },
  { name: 'attendance', label: 'سجلات الحضور' },
  { name: 'track_ops', label: 'عمليات المسارات' },
  { name: 'donors', label: 'المانحون والشركاء' },
  { name: 'fin_accounts', label: 'دليل الحسابات' },
  { name: 'fin_entries', label: 'السندات والقيود' },
  { name: 'fin_months', label: 'الأشهر المقفلة' },
  { name: 'currencies', label: 'دليل العملات' },
  { name: 'debts', label: 'الموردون والديون' },
  { name: 'tasks', label: 'المهام' },
  { name: 'audit_logs', label: 'سجل التدقيق' },
  { name: 'counters', label: 'العدادات' },
  { name: 'settings', label: 'الإعدادات' },
  { name: 'users', label: 'المستخدمون' },
];

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export async function downloadBackup(
  actor: { id: string; name: string; role: Role },
  onProgress?: (t: string) => void
) {
  const data: Record<string, any[]> = {};
  const skipped: string[] = [];
  for (const c of COLLECTIONS) {
    onProgress?.(c.label);
    try {
      const s = await getDocs(collection(db, c.name));
      data[c.name] = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      skipped.push(c.label);
    }
  }
  const stamp = `${today()}_${new Date().toTimeString().slice(0, 5).replace(':', '-')}`;
  const json = { app: 'hayat-foundation', exportedAt: new Date().toISOString(), by: actor.name, collections: data };
  download(new Blob([JSON.stringify(json, null, 1)], { type: 'application/json' }), `hayat-backup_${stamp}.json`);

  onProgress?.('Excel');
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] } as any;
  const flat = (o: any) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : v]));
  for (const c of COLLECTIONS) {
    if (!data[c.name]?.length) continue;
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data[c.name].map(flat)), c.label.slice(0, 31));
  }
  if (data.fin_entries?.length) {
    const rows = data.fin_entries.flatMap((e: any) =>
      (e.lines || []).map((l: any) => ({
        القيد: e.id,
        الرقم: e.number ?? '',
        التاريخ: e.date,
        النوع: e.type,
        المسار: l.trackId || e.trackId || '',
        الحساب: l.account,
        اسم_الحساب: l.accountName,
        العملة: l.currency,
        مدين: l.debit,
        دائن: l.credit,
        المعادل_سعودي: l.base ?? '',
        الشخص: e.person || '',
        البيان: e.notes || '',
        الحالة: e.status,
        المصدر: e.source,
      }))
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'أسطر القيود');
  }
  XLSX.writeFile(wb, `hayat-backup_${stamp}.xlsx`);
  clearDirty();
  await logAudit(actor, 'backup', 'النسخ الاحتياطي', 'تنزيل نسخة احتياطية كاملة (JSON + Excel)');
  return { skipped, counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])) };
}
