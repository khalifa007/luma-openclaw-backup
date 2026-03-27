'use client';

import { COOKIE_NAME, type Locale } from '@/lib/i18n';

export default function LangToggle({ locale }: { locale: Locale }) {
  const toggle = () => {
    const next: Locale = locale === 'en' ? 'ar' : 'en';
    document.cookie = `${COOKIE_NAME}=${next};path=/;max-age=${60 * 60 * 24 * 365};samesite=lax`;
    window.location.reload();
  };

  return (
    <button
      onClick={toggle}
      className="px-3 py-1.5 text-sm font-medium text-muted bg-surface rounded-xl border border-border hover:bg-user-bg active:scale-[0.97] transition-all"
      aria-label={locale === 'en' ? 'Switch to Arabic' : 'Switch to English'}
    >
      {locale === 'en' ? 'العربية' : 'English'}
    </button>
  );
}
