'use client';

import { auth } from '@/lib/api';
import { useT } from '@/components/I18nProvider';

export default function LoginPage() {
  const t = useT();

  return (
    <div className="flex items-center justify-center h-dvh px-4 relative overflow-hidden bg-bg">
      {/* Background blobs */}
      <div className="absolute top-[-80px] left-[-60px] w-64 h-64 bg-accent/10 rounded-full blur-3xl" />
      <div className="absolute bottom-[-100px] right-[-80px] w-80 h-80 bg-blue/10 rounded-full blur-3xl" />
      <div className="absolute top-1/3 right-1/4 w-40 h-40 bg-accent/5 rounded-full blur-2xl" />

      {/* Login card */}
      <div className="bg-surface rounded-2xl border border-border shadow-lg p-8 sm:p-10 w-full max-w-sm relative z-10">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-accent mb-4 border border-accent-pressed/20">
            <svg viewBox="0 0 24 24" className="w-7 h-7 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <h1 className="text-2xl font-semibold text-text tracking-tight">{t('login.welcome')}</h1>
          <p className="text-muted mt-2 text-sm leading-relaxed">
            {t('login.subtitle')}<br />{t('login.subtitleCta')}
          </p>
        </div>

        {/* Divider */}
        <div className="border-t border-divider mb-6" />

        {/* Google sign-in */}
        <a
          href={auth.loginUrl()}
          className="flex items-center justify-center gap-3 w-full px-5 py-3.5 bg-surface text-text font-medium rounded-xl hover:bg-bg active:scale-[0.98] transition-all border border-border-strong shadow-sm"
        >
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          {t('login.google')}
        </a>

        <p className="text-muted text-xs mt-6 text-center leading-relaxed">
          {t('login.agree')}{' '}
          <a href="/terms" className="underline hover:text-text transition-colors">{t('login.terms')}</a>
          {' '}{t('login.and')}{' '}
          <a href="/privacy" className="underline hover:text-text transition-colors">{t('login.privacy')}</a>.
        </p>
      </div>
    </div>
  );
}
