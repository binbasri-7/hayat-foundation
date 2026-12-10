import { useMemo } from 'react';
import { useCollection } from './store';
import type { TrackDef, TrackKey, UserProfile } from './types';
import { canAccessTrack } from './roles';

/**
 * المسارات الرسمية السبعة لمؤسسة حياة للتنمية والتعليم
 * (مع استثناء أكاديمية الذكاء الاصطناعي الدولية لأن لها نظامها المستقل،
 * وفصل منتدى الفتية عن أكاديمية الفتية كمسارين مستقلين، وإضافة مسار المبادرات العامة).
 */
export const DEFAULT_TRACKS: TrackDef[] = [
  {
    id: 'khuwaisa',
    name: 'ملتقى الخويصة النسوي',
    nameEn: 'Al-Khuwaisa Women’s Forum',
    category: 'تمكين نسوي',
    description: 'تمكين المرأة علميا وتربويا ومجتمعيا واقتصاديا، دبلوم فقه التحولات، الملتقيات والحوليات، والمشاريع الاستثمارية والخيرية.',
    accountNumber: '1260003',
    revenueAccount: '4110002',
    expenseAccount: '3220001',
    programLabel: 'ملتقى / برنامج / مشروع',
    beneficiaryLabel: 'مستفيدة / طالبة',
    hasAttendance: true,
    status: 'active',
    order: 1,
  },
  {
    id: 'fityah_forum',
    name: 'منتدى الفتية الشبابي الثقافي',
    nameEn: 'Al-Fityah Youth Cultural Forum',
    category: 'شباب وقيادة وثقافة',
    description: 'منبر شبابي لبناء الوعي والمهارات القيادية، الحوارات الشبابية الحرة، وورش العمل والأنشطة الثقافية.',
    accountNumber: '1260002',
    revenueAccount: '4110002',
    expenseAccount: '3220002',
    programLabel: 'فعالية / جلسة حوارية / ورشة',
    beneficiaryLabel: 'مشارك / شاب',
    hasAttendance: true,
    status: 'active',
    order: 2,
  },
  {
    id: 'fityah_academy',
    name: 'أكاديمية الفتية',
    nameEn: 'Al-Fityah Sports & Educational Academy',
    category: 'تربية ورياضة',
    description: 'مسار تربوي رياضي مستقل يبني النشء علميا وبدنيا وقيميا، الفرق الرياضية، تأهيل الكوادر، ومبادرات الكشف الطبي.',
    accountNumber: '1260009',
    revenueAccount: '4110002',
    expenseAccount: '3220003',
    programLabel: 'فريق / برنامج رياضي / مبادرة',
    beneficiaryLabel: 'لاعب / منتسب',
    hasAttendance: true,
    status: 'active',
    order: 3,
  },
  {
    id: 'kitab',
    name: 'معهد الكتاب المبين',
    nameEn: 'Al-Kitab Al-Mubeen Institute',
    category: 'تعليم قرآني وتأهيل',
    description: 'إقراء القرآن الكريم وعلوم الدين، برنامج «ليتفقهوا» للناشئة، النشاط الصيفي المهاري، ومسار تأهيل المعلمين.',
    accountNumber: '1260006',
    revenueAccount: '4110002',
    expenseAccount: '3220004',
    programLabel: 'برنامج / دورة قرآنية / دفعة',
    beneficiaryLabel: 'طالب / متدرب',
    hasAttendance: true,
    status: 'active',
    order: 4,
  },
  {
    id: 'rahma',
    name: 'مركز الرحمة للتعليم المجتمعي',
    nameEn: 'Al-Rahma Center for Community Education',
    category: 'تعليم مجتمعي وحلقات',
    description: 'حلقات أسبوعية لتحفيظ القرآن الكريم والعلوم الشرعية والتهجي تخدم الأحياء السكنية، الأسابيع الثقافية وحفلات الختم.',
    accountNumber: '1260001',
    revenueAccount: '4110002',
    expenseAccount: '3220005',
    programLabel: 'حلقة / مسار تعليمي',
    beneficiaryLabel: 'طالب حلقة',
    hasAttendance: true,
    status: 'active',
    order: 5,
  },
  {
    id: 'schools',
    name: 'مدارس حياة الأهلية',
    nameEn: 'Hayat Private Schools',
    category: 'تعليم أهلي',
    description: 'مشروع مدارس أهلية نوعية (قيد الدراسة والتأسيس) ودراسات الجدوى والتجهيز.',
    accountNumber: '1260010',
    revenueAccount: '4110002',
    expenseAccount: '3220006',
    programLabel: 'مرحلة تأسيسية / دراسة',
    beneficiaryLabel: 'مسجل / كادر',
    hasAttendance: false,
    status: 'study',
    order: 6,
  },
  {
    id: 'initiatives',
    name: 'المبادرات والمشاريع العامة',
    nameEn: 'Signature Initiatives & Campaigns',
    category: 'مبادرات مجتمعية ودعم عيني',
    description: 'الحملات والمبادرات النوعية والموسمية للمؤسسة مثل حملة «ربيع المحبين» ومشاريع الحقائب المدرسية والدعم العيني.',
    accountNumber: '1260008',
    revenueAccount: '4110002',
    expenseAccount: '3220007',
    programLabel: 'حملة / مبادرة / مشروع توزيع',
    beneficiaryLabel: 'مستفيد',
    hasAttendance: false,
    status: 'active',
    order: 7,
  },
];

/** ربط أرقام حسابات المسارات في الأرشيف القديم بمعرف المسار في النظام الجديد */
export const ARCHIVE_ACCOUNT_TO_TRACK: Record<string, TrackKey> = {
  '1260001': 'rahma',
  '1260002': 'fityah_forum',
  '1260003': 'khuwaisa',
  '1260004': 'kitab',      // برنامج ليتفقهوا يتبع معهد الكتاب المبين
  '1260006': 'kitab',
  '1260007': 'khuwaisa',   // ملتقى الخويصة الرابع يتبع ملتقى الخويصة
  '1260008': 'initiatives', // حملة ربيع المحبين تتبع مسار المبادرات
  '1260009': 'fityah_academy',
  '1260010': 'schools',
};

export function useTracks(profile?: UserProfile | null) {
  const q = useCollection<TrackDef>('tracks');
  const all = useMemo(() => {
    const map = new Map<string, TrackDef>(DEFAULT_TRACKS.map((t) => [t.id, t]));
    q.data.forEach((t) => map.set(t.id, { ...map.get(t.id), ...t }));
    return [...map.values()].sort((a, b) => (a.order || 99) - (b.order || 99));
  }, [q.data]);

  const visible = useMemo(
    () => (profile ? all.filter((t) => canAccessTrack(profile, t.id)) : all),
    [all, profile]
  );

  const byId = useMemo(() => new Map(all.map((t) => [t.id, t])), [all]);

  return { all, visible, byId, loading: q.loading };
}
