import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/hooks';
import { useFinAccounts } from '../lib/finHooks';
import { saveSettings } from '../lib/api';
import { ACC, finCurrencies } from '../lib/finance';
import { Button, Card, Field, Input, PageHeader, Select, Textarea, errorText, toast } from '../ui';
import BackupPanel from './BackupPanel';

export default function SettingsView() {
  const { profile } = useAuth();
  const cur = useSettings();
  const accounts = useFinAccounts();
  const [f, setF] = useState({
    orgName: cur.orgName,
    orgNameEn: cur.orgNameEn,
    licenseNo: cur.licenseNo,
    tagline: cur.tagline,
    phone: cur.phone,
    email: cur.email,
    website: cur.website,
    address: cur.address,
    defaultCurrency: cur.defaultCurrency || 'SAR',
    cutoffDate: cur.cutoffDate || '2026-11-16',
    methodsText: (cur.paymentMethods || []).join('\n'),
    methodAccounts: cur.methodAccounts || {},
    donorReportTemplate: cur.donorReportTemplate || '',
    reminderText: cur.reminderText || '',
  });
  const [busy, setBusy] = useState(false);

  const methods = f.methodsText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const submit = async () => {
    if (!f.orgName.trim()) return toast('اكتب اسم المؤسسة', true);
    setBusy(true);
    try {
      await saveSettings(profile!, {
        orgName: f.orgName.trim(),
        orgNameEn: f.orgNameEn.trim(),
        licenseNo: f.licenseNo.trim(),
        tagline: f.tagline.trim(),
        phone: f.phone.trim(),
        email: f.email.trim(),
        website: f.website.trim(),
        address: f.address.trim(),
        defaultCurrency: f.defaultCurrency,
        cutoffDate: f.cutoffDate,
        paymentMethods: methods.length ? methods : ['الصندوق الرئيسي', 'نقدا'],
        methodAccounts: f.methodAccounts,
        donorReportTemplate: f.donorReportTemplate,
        reminderText: f.reminderText,
      });
      toast('تم حفظ إعدادات المؤسسة');
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="إعدادات المؤسسة والحوكمة"
        subtitle="بيانات رأس التقارير الرسمية والسندات، ربط طرق الإيداع بالصندوق الرئيسي، وقوالب رسائل المانحين."
        actions={<Button onClick={submit} busy={busy}>حفظ الإعدادات</Button>}
      />

      <Card className="p-5">
        <div className="mb-4 font-extrabold">البيانات الرسمية للمؤسسة (تظهر في التقارير والسندات PDF)</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="اسم المؤسسة بالعربية">
            <Input value={f.orgName} onChange={(e) => setF({ ...f, orgName: e.target.value })} />
          </Field>
          <Field label="اسم المؤسسة بالإنجليزية">
            <Input className="ltr" value={f.orgNameEn} onChange={(e) => setF({ ...f, orgNameEn: e.target.value })} />
          </Field>
          <Field label="رقم الترخيص الرسمي">
            <Input className="ltr" value={f.licenseNo} onChange={(e) => setF({ ...f, licenseNo: e.target.value })} />
          </Field>
          <Field label="الشعار الاستراتيجي">
            <Input value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} />
          </Field>
          <Field label="هواتف التواصل">
            <Input className="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="البريد الإلكتروني">
            <Input className="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="الموقع الإلكتروني">
            <Input className="ltr" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
          </Field>
          <Field label="العنوان">
            <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </Field>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-4 font-extrabold">إعدادات الصندوق الرئيسي وطرق الإيداع والصرف</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="العملة الافتراضية في النماذج">
            <Select value={f.defaultCurrency} onChange={(e) => setF({ ...f, defaultCurrency: e.target.value })}>
              {finCurrencies().map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="تاريخ فاصل الأرشيف السابق" hint="العمليات بتاريخه أو قبله تعامل كأرشيف ولا تُكرر قيودها">
            <Input type="date" value={f.cutoffDate} onChange={(e) => setF({ ...f, cutoffDate: e.target.value })} />
          </Field>
          <Field label="طرق الدفع والإيداع (كل طريقة في سطر)" className="sm:col-span-2">
            <Textarea value={f.methodsText} onChange={(e) => setF({ ...f, methodsText: e.target.value })} />
          </Field>
        </div>
        {accounts.cash.length > 0 && methods.length > 0 && (
          <div className="mt-4 border-t border-line pt-4">
            <div className="mb-2 text-sm font-bold">ربط كل طريقة بالصندوق المقابل لها:</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {methods.map((m) => (
                <div key={m} className="flex items-center justify-between gap-2 rounded-lg bg-paper p-2.5 text-sm">
                  <span className="font-bold">{m}</span>
                  <Select
                    value={f.methodAccounts[m] || ''}
                    onChange={(e) => setF({ ...f, methodAccounts: { ...f.methodAccounts, [m]: e.target.value } })}
                    className="w-52"
                  >
                    <option value="">افتراضي (المشقاص=الرئيسي، نقدا=النثريات)</option>
                    {accounts.cash.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                    <option value={ACC.suspense}>معلق بانتظار التثبيت</option>
                  </Select>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <div className="mb-4 font-extrabold">قوالب رسائل المانحين والتذكيرات عبر واتساب</div>
        <div className="grid gap-4">
          <Field label="قالب إرسال التقرير الدوري للداعم" hint="المتغيرات المتاحة: {الاسم} و {الفترة}">
            <Textarea value={f.donorReportTemplate} onChange={(e) => setF({ ...f, donorReportTemplate: e.target.value })} />
          </Field>
          <Field label="قالب تذكير العهد / الذمم المدينة" hint="المتغيرات المتاحة: {الاسم} و {المبلغ} و {المقابل}">
            <Textarea value={f.reminderText} onChange={(e) => setF({ ...f, reminderText: e.target.value })} />
          </Field>
        </div>
      </Card>

      <BackupPanel />
    </div>
  );
}
