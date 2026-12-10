/**
 * إعدادات مشروع Firebase الخاص بمؤسسة حياة للتنمية والتعليم.
 * استبدل القيم أدناه بقيم تطبيق الويب من Firebase Console ← Project Settings.
 * للتجربة المحلية بدون إنترنت أو مشروع سحابي: شغّل بـ VITE_EMULATOR=1 npm run dev
 */
export const firebaseConfig = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'hayat-foundation.firebaseapp.com',
  projectId: 'hayat-foundation',
  storageBucket: 'hayat-foundation.firebasestorage.app',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:0000000000000000',
};

/** النطاق الداخلي لتحويل اسم المستخدم إلى بريد في Firebase Auth (لا تغيره بعد إنشاء الحسابات) */
export const USER_DOMAIN = 'users.hayat-foundation.app';
