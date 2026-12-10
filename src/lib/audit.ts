import { addDoc, collection } from 'firebase/firestore';
import { db } from './firebase';
import { nowISO } from './format';
import type { AuditAction, Role, UserProfile } from './types';

export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  login: 'تسجيل دخول',
  logout: 'تسجيل خروج',
  idle_logout: 'خروج تلقائي (خمول 5 دقائق)',
  create: 'إضافة',
  update: 'تعديل',
  delete: 'حذف',
  approve: 'اعتماد وتثبيت',
  report_sent: 'إرسال تقرير لداعم',
  lock_month: 'إقفال شهر مالي',
  unlock_month: 'فتح شهر مقفل',
  backup: 'تنزيل نسخة احتياطية',
  migrate: 'ترحيل أرشيف',
};

/**
 * توثيق أي عملية في سجل التدقيق والرقابة (غير قابل للتعديل أو الحذف في firestore.rules).
 * يعمل دون تعطيل العملية الأصلية في حال انقطاع مؤقت.
 */
export async function logAudit(
  user: Pick<UserProfile, 'id' | 'name' | 'role'> | { id: string; name: string; role: Role },
  action: AuditAction,
  section: string,
  summary: string,
  opts?: { targetId?: string; trackId?: string }
) {
  try {
    await addDoc(collection(db, 'audit_logs'), {
      action,
      section,
      summary,
      ...(opts?.targetId ? { targetId: opts.targetId } : {}),
      ...(opts?.trackId ? { trackId: opts.trackId } : {}),
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      createdAt: nowISO(),
    });
  } catch (e) {
    console.warn('audit log failed', e);
  }
}
