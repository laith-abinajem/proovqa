// The kinds of app Proov tells apart: as a lesson names them, and as an owner reads them.
export const APP_KINDS = [
  { key: 'crm', en: 'Customers and sales', ar: 'العملاء والمبيعات' },
  { key: 'booking', en: 'Bookings', ar: 'الحجوزات' },
  { key: 'shop', en: 'Shop', ar: 'متجر' },
  { key: 'payments', en: 'Payments', ar: 'المدفوعات' },
  { key: 'messaging', en: 'Messaging', ar: 'المراسلة' },
  { key: 'marketing', en: 'Marketing', ar: 'التسويق' },
  { key: 'admin', en: 'Admin', ar: 'الإدارة' },
  { key: 'mobile-app', en: 'Mobile app', ar: 'تطبيق جوال' },
  { key: 'api', en: 'API', ar: 'واجهة برمجية' },
] as const;

export type AppKind = (typeof APP_KINDS)[number]['key'];
