import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { Cairo } from 'next/font/google';
import ThemeProvider from '@/components/ThemeProvider';
import I18nProvider from '@/components/I18nProvider';
import { type Locale, DEFAULT_LOCALE, COOKIE_NAME } from '@/lib/i18n';
import './globals.css';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-cairo',
});

export const metadata: Metadata = {
  title: {
    default: 'Luma - AI Chat',
    template: '%s | Luma',
  },
  description: 'Your personal AI assistant powered by OpenClaw. Sign in with Google, get your own dedicated AI container, and chat instantly.',
  metadataBase: new URL('https://luma.om'),
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'Luma - AI Chat',
    description: 'Your personal AI assistant powered by OpenClaw. Sign in with Google, get your own dedicated AI container, and chat instantly.',
    url: 'https://luma.om',
    siteName: 'Luma',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'Luma - AI Chat',
    description: 'Your personal AI assistant powered by OpenClaw.',
  },
  icons: {
    icon: '/logo.png',
    apple: '/logo.png',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
    },
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const locale = (cookieStore.get(COOKIE_NAME)?.value as Locale) || DEFAULT_LOCALE;
  const dir = locale === 'ar' ? 'rtl' : 'ltr';

  return (
    <html lang={locale} dir={dir} className={cairo.variable} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('luma-theme')||'system';var d=t==='system'?window.matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light':t;if(d==='dark')document.documentElement.setAttribute('data-theme','dark');var c=document.cookie.match(/(?:^|;)\\s*${COOKIE_NAME}=([^;]*)/);var l=c?c[1]:'en';document.documentElement.lang=l;document.documentElement.dir=l==='ar'?'rtl':'ltr'}catch(e){}})()`,
          }}
        />
      </head>
      <body className="bg-bg text-text min-h-dvh font-sans antialiased">
        <ThemeProvider>
          <I18nProvider locale={locale}>
            {children}
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
