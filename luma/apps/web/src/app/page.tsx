import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { type Locale, DEFAULT_LOCALE, COOKIE_NAME, getT } from '@/lib/i18n';
import LangToggle from '@/components/LangToggle';

export const metadata: Metadata = {
  title: 'Luma - Your Personal AI Chat Assistant | Dedicated AI Containers',
  description:
    'Chat with your own dedicated AI assistant powered by OpenClaw. Sign in with Google, get an isolated AI container, and enjoy real-time streaming responses. Free to start, credit-based pricing.',
  openGraph: {
    title: 'Luma - Your Personal AI Chat Assistant',
    description:
      'Get your own dedicated AI container. Real-time streaming chat powered by OpenClaw. Sign in with Google and start chatting instantly.',
    url: 'https://luma.om',
    siteName: 'Luma',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Luma - Your Personal AI Chat Assistant',
    description:
      'Get your own dedicated AI container. Real-time streaming chat powered by OpenClaw.',
  },
  alternates: {
    canonical: 'https://luma.om',
  },
};

export default async function HomePage() {
  const cookieStore = await cookies();
  const locale = (cookieStore.get(COOKIE_NAME)?.value as Locale) || DEFAULT_LOCALE;
  const t = getT(locale);

  return (
    <div className="min-h-dvh bg-bg relative overflow-hidden">
      {/* Background blobs */}
      <div className="fixed inset-0 pointer-events-none" aria-hidden="true">
        <div className="absolute top-[-120px] left-[-100px] w-96 h-96 bg-accent/10 rounded-full blur-3xl" />
        <div className="absolute bottom-[-150px] right-[-120px] w-[28rem] h-[28rem] bg-blue/10 rounded-full blur-3xl" />
        <div className="absolute top-1/3 right-1/4 w-64 h-64 bg-accent/5 rounded-full blur-2xl" />
        <div className="absolute bottom-1/3 left-1/5 w-48 h-48 bg-purple/5 rounded-full blur-2xl" />
      </div>

      {/* Nav */}
      <nav className="sticky top-0 z-50 flex items-center justify-between px-4 sm:px-6 py-3 bg-surface/90 backdrop-blur-md border-b border-border">
        <div className="flex items-center gap-2">
          <Image
            src="/logo.png"
            alt="Luma logo"
            width={32}
            height={32}
            className="rounded-xl border border-border"
          />
          <span className="text-lg font-semibold text-text tracking-tight">Luma</span>
        </div>
        <div className="flex items-center gap-2">
          <LangToggle locale={locale} />
          <Link
            href="/login"
            className="px-4 py-2 text-sm font-medium text-text bg-surface rounded-xl border border-border-strong hover:bg-user-bg active:scale-[0.97] transition-all shadow-sm"
          >
            {t('landing.signIn')}
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative z-10 flex flex-col items-center text-center px-4 pt-16 sm:pt-24 pb-12">
        <Image
          src="/sleepingCapy.png"
          alt="Luma capybara mascot sleeping peacefully"
          width={160}
          height={160}
          className="mb-8 rounded-3xl"
          priority
        />
        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-text tracking-tight leading-tight max-w-2xl">
          {t('landing.heroTitle')}{' '}
          <span className="text-accent">{t('landing.heroTitleAccent')}</span>
        </h1>
        <p className="mt-5 text-muted text-base sm:text-lg leading-relaxed max-w-xl">
          {t('landing.heroDesc')}
        </p>
        <div className="mt-8 flex flex-col sm:flex-row items-center gap-3">
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-6 py-3 text-sm font-semibold text-white bg-accent hover:bg-accent-pressed active:scale-[0.97] rounded-xl shadow-sm transition-all"
          >
            {t('landing.getStarted')}
          </Link>
          <a
            href="#features"
            className="inline-flex items-center justify-center px-6 py-3 text-sm font-medium text-text bg-surface hover:bg-user-bg rounded-xl border border-border-strong shadow-sm active:scale-[0.97] transition-all"
          >
            {t('landing.learnMore')}
          </a>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="relative z-10 px-4 sm:px-6 py-16 sm:py-20 max-w-5xl mx-auto">
        <h2 className="text-2xl sm:text-3xl font-bold text-text text-center tracking-tight mb-12">
          {t('landing.featuresTitle')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {/* Dedicated AI Container */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-card">
            <div className="w-11 h-11 rounded-xl bg-accent/10 flex items-center justify-center mb-4">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="2" width="20" height="8" rx="2" ry="2" />
                <rect x="2" y="14" width="20" height="8" rx="2" ry="2" />
                <line x1="6" y1="6" x2="6.01" y2="6" />
                <line x1="6" y1="18" x2="6.01" y2="18" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-text mb-1.5">{t('landing.featureDedicatedTitle')}</h3>
            <p className="text-sm text-muted leading-relaxed">
              {t('landing.featureDedicatedDesc')}
            </p>
          </div>

          {/* Real-Time Streaming */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-card">
            <div className="w-11 h-11 rounded-xl bg-accent/10 flex items-center justify-center mb-4">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-text mb-1.5">{t('landing.featureStreamingTitle')}</h3>
            <p className="text-sm text-muted leading-relaxed">
              {t('landing.featureStreamingDesc')}
            </p>
          </div>

          {/* Credit-Based Pricing */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-card">
            <div className="w-11 h-11 rounded-xl bg-accent/10 flex items-center justify-center mb-4">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
                <path d="M12 18V6" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-text mb-1.5">{t('landing.featurePricingTitle')}</h3>
            <p className="text-sm text-muted leading-relaxed">
              {t('landing.featurePricingDesc')}
            </p>
          </div>

          {/* Subscriber Perks */}
          <div className="bg-surface rounded-2xl border border-border p-6 shadow-card sm:col-span-2 lg:col-span-1">
            <div className="w-11 h-11 rounded-xl bg-accent/10 flex items-center justify-center mb-4">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-text mb-1.5">{t('landing.featureSubTitle')}</h3>
            <p className="text-sm text-muted leading-relaxed">
              {t('landing.featureSubDesc')}
            </p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="relative z-10 px-4 sm:px-6 py-16 sm:py-20">
        <div className="max-w-3xl mx-auto bg-surface rounded-2xl border border-border p-8 sm:p-12 shadow-card">
          <h2 className="text-2xl sm:text-3xl font-bold text-text text-center tracking-tight mb-10">
            {t('landing.stepsTitle')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 sm:gap-6 text-center">
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center text-sm font-bold mb-3">
                1
              </div>
              <h3 className="text-sm font-semibold text-text mb-1">{t('landing.step1Title')}</h3>
              <p className="text-sm text-muted leading-relaxed">
                {t('landing.step1Desc')}
              </p>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center text-sm font-bold mb-3">
                2
              </div>
              <h3 className="text-sm font-semibold text-text mb-1">{t('landing.step2Title')}</h3>
              <p className="text-sm text-muted leading-relaxed">
                {t('landing.step2Desc')}
              </p>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center text-sm font-bold mb-3">
                3
              </div>
              <h3 className="text-sm font-semibold text-text mb-1">{t('landing.step3Title')}</h3>
              <p className="text-sm text-muted leading-relaxed">
                {t('landing.step3Desc')}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="relative z-10 px-4 sm:px-6 pb-16 sm:pb-20">
        <div className="max-w-xl mx-auto bg-surface rounded-2xl border border-border p-8 sm:p-10 shadow-card text-center">
          <h2 className="text-xl sm:text-2xl font-bold text-text tracking-tight mb-3">
            {t('landing.ctaTitle')}
          </h2>
          <p className="text-sm text-muted mb-6">
            {t('landing.ctaDesc')}
          </p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-6 py-3 text-sm font-semibold text-white bg-accent hover:bg-accent-pressed active:scale-[0.97] rounded-xl shadow-sm transition-all"
          >
            {t('landing.getStarted')}
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border px-4 sm:px-6 py-8">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Image
              src="/logo.png"
              alt="Luma logo"
              width={24}
              height={24}
              className="rounded-lg border border-border"
            />
            <span className="text-sm text-muted">&copy; {new Date().getFullYear()} Luma</span>
          </div>
          <div className="flex items-center gap-4 text-sm text-muted">
            <Link href="/privacy" className="hover:text-text transition-colors">{t('landing.privacyPolicy')}</Link>
            <Link href="/terms" className="hover:text-text transition-colors">{t('landing.termsOfService')}</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
