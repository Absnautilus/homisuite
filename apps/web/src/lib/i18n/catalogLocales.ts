// The translatable-locale set for guest-facing catalog content (Dining/
// Specials/Experiences categories and items) -- same codes and labels as
// apps/guest/src/lib/i18n/locales.ts, minus 'it': Italian is the base
// language already covered by the plain name/description column, not a
// translation key (confirmed against Housekeeping's own existing
// name_i18n/description_i18n data, which never has an 'it' key either).
export const CATALOG_LOCALES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: '日本語' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية' },
  { code: 'zh', label: '中文' },
  { code: 'ru', label: 'Русский' },
]
