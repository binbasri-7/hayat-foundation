import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { downloadBackup } from '../lib/backup';
import { Button, Card, cx, errorText, toast } from '../ui';

export default function BackupPanel({ className }: { className?: string }) {
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');

  const run = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const res = await downloadBackup(profile, setStep);
      toast(
        res.skipped.length
          ? `تم التنزيل (تجاوز ${res.skipped.join('، ')} لعدم الصلاحية)`
          : 'تم تنزيل النسخة الاحتياطية الكاملة (JSON + Excel)'
      );
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
      setStep('');
    }
  };

  return (
    <Card className={cx('flex flex-wrap items-center justify-between gap-3 p-4', className)}>
      <div>
        <div className="font-extrabold">النسخة الاحتياطية الكاملة للمؤسسة</div>
        <div className="text-sm text-muted">
          تنزيل نسخة محلية فورية بصيغتي JSON (للاستعادة والنقل) و Excel متعدد الأوراق (للحفظ والرقابة).
        </div>
      </div>
      <Button variant="outline" onClick={run} busy={busy}>
        {busy ? `جار التجهيز (${step})…` : 'تنزيل نسخة احتياطية كاملة'}
      </Button>
    </Card>
  );
}
