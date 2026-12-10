import { useState } from 'react';
import { collection, doc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../lib/auth';
import { convertFoundationArchive, readFoundationArchiveZip, type FoundationArchiveResult } from '../../lib/archive';
import { ensureCounters, existingEntryIds, writeEntries } from '../../lib/finApi';
import { seedDefaultTracks, saveSettings } from '../../lib/api';
import { logAudit } from '../../lib/audit';
import { CURRENCY_LABEL, fmtDate, num } from '../../lib/format';
import { Badge, Button, Card, Table, Td, errorText, toast } from '../../ui';

export default function Migration() {
  const { profile } = useAuth();
  const [result, setResult] = useState<FoundationArchiveResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [doneMsg, setDoneMsg] = useState('');
  const [showInter, setShowInter] = useState(false);

  const onFile = async (file: File) => {
    setBusy(true);
    setDoneMsg('');
    try {
      const parsed = readFoundationArchiveZip(await file.arrayBuffer());
      const converted = convertFoundationArchive(parsed);
      setFileName(file.name);
      setResult(converted);
      toast('تم فحص الأرشيف وعزل بيانات المؤسسة بنجاح');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const executeMigration = async () => {
    if (!result || !profile) return;
    setBusy(true);
    try {
      setProgress('تثبيت المسارات السبعة…');
      await seedDefaultTracks();

      setProgress(`كتابة دليل الحسابات (${result.accounts.length} حساب)…`);
      for (let i = 0; i < result.accounts.length; i += 400) {
        const b = writeBatch(db);
        result.accounts.slice(i, i + 400).forEach((a) => {
          const { id, ...rest } = a;
          b.set(doc(db, 'fin_accounts', id), JSON.parse(JSON.stringify(rest)), { merge: true });
        });
        await b.commit();
      }

      setProgress('قراءة القيود الموجودة لمنع التكرار…');
      const existing = await existingEntryIds();
      const entryRes = await writeEntries(result.entries, existing, (d, t) =>
        setProgress(`ترحيل قيود المؤسسة: ${d} من ${t}…`)
      );

      setProgress('ترحيل عمليات المسارات التاريخية…');
      const existingOpsSnap = await getDocs(collection(db, 'track_ops'));
      const existingOps = new Set(existingOpsSnap.docs.map((d) => d.id));
      let opsWritten = 0;
      for (const op of result.trackOps) {
        if (existingOps.has(op.id)) continue;
        await setDoc(doc(db, 'track_ops', op.id), JSON.parse(JSON.stringify(op.data)));
        opsWritten++;
      }

      setProgress('ترحيل أرصدة الموردين المفتوحة…');
      const existingDebtsSnap = await getDocs(collection(db, 'debts'));
      const existingDebts = new Set(existingDebtsSnap.docs.map((d) => d.id));
      let debtsWritten = 0;
      for (const d of result.vendorDebts) {
        if (existingDebts.has(d.id)) continue;
        await setDoc(doc(db, 'debts', d.id), JSON.parse(JSON.stringify(d.data)));
        debtsWritten++;
      }

      setProgress('ضبط عدادات السندات وتاريخ فاصل الأرشيف…');
      await ensureCounters(result.counters);
      await saveSettings(profile, { cutoffDate: '2026-11-16', financeEnabled: true });

      await logAudit(
        profile,
        'migrate',
        'ترحيل الأرشيف',
        `ترحيل أرشيف المؤسسة (${entryRes.written} قيد جديد، استبعاد ${result.excludedAcademyCount} قيد للأكاديمية)`
      );

      setDoneMsg(
        `اكتمل الترحيل بأمان: ${result.accounts.length} حساب، ${entryRes.written} قيد مالي جديد (${entryRes.skipped} موجود مسبقا)، ${opsWritten} عملية مسار، و${debtsWritten} رصيد مورد.`
      );
      toast('تم ترحيل أرشيف المؤسسة بنجاح');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h3 className="text-base font-extrabold">ترحيل أرشيف النظام المحاسبي السابق لمؤسسة حياة (مع استثناء الأكاديمية)</h3>
        <p className="mt-1 text-sm text-muted">
          اختر الملف المضغوط <b>النظام_المحاسبي_حتى_16_نوفمبر_2026.zip</b> من جهازك. يقوم النظام محليا بعزل فروع
          <b> (المؤسسة + حلقات مسجد الرحمة + الإدارة)</b> وترحيل حساباتها وقيودها ومورديها وربطها بالمسارات تلقائيا، مع
          <b> استبعاد فرع أكاديمية الذكاء الاصطناعي الدولية (فرع 3) بالكامل</b>. المعرفات ثابتة فالعملية آمنة للتكرار دون ازدواج.
        </p>
        <div className="mt-4">
          <input
            type="file"
            accept=".zip"
            disabled={busy}
            onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            className="block w-full text-sm"
          />
        </div>
        {progress && <div className="mt-3 text-sm font-bold text-brand">{progress}</div>}
        {doneMsg && <div className="mt-3 rounded-lg bg-brand-soft p-3 text-sm font-bold text-brand-dark">{doneMsg}</div>}
      </Card>

      {result && (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
              <div>
                <div className="font-extrabold">نتيجة فحص ملف الأرشيف: {fileName}</div>
                <div className="text-xs text-muted">
                  الفترة من {fmtDate(result.dateRange.from)} إلى {fmtDate(result.dateRange.to)} · الحسابات المجهزة: {result.accounts.length} · القيود الصافية للمؤسسة: {result.entries.length}
                </div>
              </div>
              <Button onClick={executeMigration} busy={busy}>بدء ترحيل بيانات المؤسسة الآن</Button>
            </div>
            <Table head={['فحص المطابقة والحوكمة', 'المتوقع', 'الفعلي', 'الحالة']}>
              {result.checks.map((c, i) => (
                <tr key={i}>
                  <Td className="font-bold">{c.label}</Td>
                  <Td className="ltr text-right">{c.expected}</Td>
                  <Td className="ltr text-right">{c.actual}</Td>
                  <Td>{c.ok ? <Badge tone="green">مطابق</Badge> : <Badge tone="red">تنبيه</Badge>}</Td>
                </tr>
              ))}
            </Table>
            {result.skipped.length > 0 && (
              <div className="border-t border-line p-4 text-xs text-muted">
                ملاحظات: {result.skipped.join(' · ')}
              </div>
            )}
          </Card>

          {result.vendorDebts.length > 0 && (
            <Card>
              <div className="border-b border-line p-4 font-extrabold">
                صافي أرصدة الموردين والدائنين المستخرجة من أرشيف المؤسسة ({result.vendorDebts.length})
              </div>
              <Table head={['المورد / الدائن', 'رقم الحساب', 'الرصيد الدائن', 'آخر حركة']}>
                {result.vendorDebts.map((d) => (
                  <tr key={d.id}>
                    <Td className="font-bold">{d.data.party}</Td>
                    <Td className="ltr text-right text-sm text-muted">{d.data.account}</Td>
                    <Td className="font-bold">{num(d.data.amount)} {CURRENCY_LABEL[d.data.currency]}</Td>
                    <Td className="text-sm">{fmtDate(d.data.date)}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}

          {result.interEntityLines.length > 0 && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
                <div>
                  <div className="font-extrabold">
                    بيان مرجعي للمراجعة فقط: حساب (12310001 مؤسسة حياة) داخل فرع الأكاديمية المستبعد ({result.interEntityLines.length} حركة)
                  </div>
                  <div className="text-xs text-muted">
                    هذه الحركات مسجلة في أرشيف الأكاديمية المستبعد؛ لم تُرحّل تلقائيا التزاما باستثناء الأكاديمية، وتُعرض هنا فقط ليطابق المسؤول المالي الرصيد المتبادل إن لزم.
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setShowInter((v) => !v)}>
                  {showInter ? 'إخفاء البيان' : 'عرض البيان المرجعي'}
                </Button>
              </div>
              {showInter && (
                <Table head={['التاريخ', 'قيد الأكاديمية', 'المبلغ', 'المعادل ر.س', 'البيان']}>
                  {result.interEntityLines.map((l, i) => (
                    <tr key={i}>
                      <Td className="whitespace-nowrap text-sm">{fmtDate(l.date)}</Td>
                      <Td className="ltr text-right text-sm">#{l.entryNumber}</Td>
                      <Td className="ltr text-right font-bold">{num(l.amount)} {CURRENCY_LABEL[l.currency]}</Td>
                      <Td className="ltr text-right text-sm">{num(l.sar)} ر.س</Td>
                      <Td className="text-sm">{l.note}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
