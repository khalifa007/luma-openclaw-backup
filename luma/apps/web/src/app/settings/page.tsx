'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { auth, chat, settings, site, type User, type ChatStatus, type Provider } from '@/lib/api';
import { useTheme } from '@/components/ThemeProvider';
import { useT, useLocale } from '@/components/I18nProvider';

/* ─── Shared section header ─── */
function SectionHeader({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 mb-4">
      <div className="h-5 w-5 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <h2 className="text-xs font-bold text-text uppercase tracking-wider">{label}</h2>
    </div>
  );
}

/* ─── Card wrapper ─── */
function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`bg-surface rounded-sm p-5 border border-border/60 ${className}`}
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      {children}
    </div>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const t = useT();
  const { locale, setLocale } = useLocale();
  const [user, setUser] = useState<User | null>(null);
  const [instance, setInstance] = useState<ChatStatus | null>(null);
  const [busyAction, setBusyAction] = useState<'logout' | 'delete' | 'providers' | 'subdomain' | null>(null);
  const [subdomain, setSubdomain] = useState('');
  const [currentSubdomain, setCurrentSubdomain] = useState<string | null>(null);
  const [subdomainError, setSubdomainError] = useState<string | null>(null);
  const [subdomainSaved, setSubdomainSaved] = useState(false);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [providerOrder, setProviderOrder] = useState<string[]>([]);
  const [providerSaved, setProviderSaved] = useState(false);
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    auth.me()
      .then(u => setUser(u))
      .catch(() => router.replace('/login'));

    chat.status()
      .then(s => setInstance(s))
      .catch(() => { });
  }, [router]);

  useEffect(() => {
    if (!user) return;
    site.getSubdomain()
      .then(data => {
        setCurrentSubdomain(data.subdomain);
        if (data.subdomain) setSubdomain(data.subdomain);
      })
      .catch(() => { });
  }, [user]);

  useEffect(() => {
    if (!user?.is_admin) return;
    settings.getProviders()
      .then(data => {
        setProviders(data.providers);
        setProviderOrder(data.order);
      })
      .catch(() => { });
  }, [user?.is_admin]);

  const handleSaveSubdomain = async () => {
    setSubdomainError(null);
    setSubdomainSaved(false);
    if (!subdomain.trim()) {
      setSubdomainError(t('settings.subdomainRequired'));
      return;
    }
    setBusyAction('subdomain');
    try {
      const result = await site.setSubdomain(subdomain.trim().toLowerCase());
      setCurrentSubdomain(result.subdomain);
      setSubdomainSaved(true);
      setTimeout(() => setSubdomainSaved(false), 2000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save';
      setSubdomainError(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReleaseSubdomain = async () => {
    setBusyAction('subdomain');
    setSubdomainError(null);
    try {
      await site.releaseSubdomain();
      setCurrentSubdomain(null);
      setSubdomain('');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to release';
      setSubdomainError(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    setBusyAction('logout');
    try {
      await auth.logout();
      window.location.href = '/login';
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeletePermanent = async () => {
    const confirmed = window.confirm(t('settings.deleteConfirm'));
    if (!confirmed) return;

    setBusyAction('delete');
    try {
      await auth.deletePermanent();
      window.location.href = '/login';
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to delete account';
      window.alert(message);
    } finally {
      setBusyAction(null);
    }
  };

  const moveProvider = (index: number, direction: -1 | 1) => {
    const newOrder = [...providerOrder];
    const target = index + direction;
    if (target < 0 || target >= newOrder.length) return;
    [newOrder[index], newOrder[target]] = [newOrder[target], newOrder[index]];
    setProviderOrder(newOrder);
    setProviderSaved(false);
  };

  const handleSaveProviders = async () => {
    setBusyAction('providers');
    setProviderSaved(false);
    try {
      const result = await settings.updateProviders(providerOrder);
      setProviderOrder(result.order);
      setProviderSaved(true);
      setTimeout(() => setProviderSaved(false), 2000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save';
      window.alert(message);
    } finally {
      setBusyAction(null);
    }
  };

  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center h-dvh bg-bg gap-3">
        <div className="w-8 h-8 border-2 border-border border-t-accent rounded-full animate-spin" />
        <p className="text-muted text-sm">{t('common.loading')}</p>
      </div>
    );
  }

  const creditPercent = Math.min((user.credits / 1000) * 100, 100);

  return (
    <div className="min-h-dvh bg-bg">
      {/* Top bar */}
      <header
        className="relative flex items-center gap-3 px-4 bg-surface/95 backdrop-blur-xl border-b border-border sticky top-0 z-10"
        style={{ height: '52px' }}
      >
        <div className="absolute bottom-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-accent/40 to-transparent pointer-events-none" />
        <button
          onClick={() => router.push('/chat')}
          className="h-8 w-8 inline-flex items-center justify-center rounded-sm bg-user-bg text-muted hover:text-text hover:bg-divider active:scale-95 transition-all border border-border/60 hover:border-border shrink-0"
          aria-label={t('settings.backToChat')}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 rtl:scale-x-[-1]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="h-6 w-6 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </div>
          <h1 className="text-[15px] font-bold text-text tracking-[-0.01em]">{t('settings.title')}</h1>
        </div>
        {/* Admin badge */}
        {user.is_admin && (
          <div
            className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-bold rounded-sm border border-border/60 shrink-0 uppercase tracking-wide"
            style={{ background: 'linear-gradient(135deg, var(--color-user-bg) 0%, color-mix(in srgb, var(--color-accent) 8%, var(--color-user-bg)) 100%)' }}
          >
            <span className="text-accent">★</span>
            <span className="text-text">{t('settings.admin')}</span>
          </div>
        )}
      </header>

      <div className="max-w-lg mx-auto px-4 py-6 space-y-4">

        {/* ── Profile ── */}
        <Card>
          <SectionHeader
            label={t('settings.profile')}
            icon={
              <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            }
          />
          <div className="flex items-center gap-4">
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.name}
                className="w-14 h-14 rounded-sm shrink-0 border border-border/60"
              />
            ) : (
              <div
                className="w-14 h-14 rounded-sm flex items-center justify-center shrink-0 text-xl font-bold text-text border border-border/60"
                style={{ background: 'linear-gradient(135deg, var(--color-user-bg) 0%, color-mix(in srgb, var(--color-accent) 12%, var(--color-user-bg)) 100%)' }}
              >
                {(user.name || user.email).charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-base font-bold text-text truncate">{user.name || t('settings.noName')}</p>
              <p className="text-sm text-muted truncate">{user.email}</p>
            </div>
          </div>
          <div className="mt-4 space-y-0 divide-y divide-divider">
            <div className="flex items-center justify-between py-3">
              <span className="text-xs text-muted">{t('settings.userId')}</span>
              <span className="text-xs text-text font-mono bg-user-bg px-2 py-1 rounded-sm border border-border/60">{user.id.slice(0, 8)}…</span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-xs text-muted">{t('settings.role')}</span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-sm uppercase tracking-wide border ${user.is_admin
                    ? 'text-accent border-accent/30'
                    : 'text-blue-muted border-blue-muted/30'
                  }`}
                style={user.is_admin
                  ? { background: 'color-mix(in srgb, var(--color-accent) 12%, var(--color-surface))' }
                  : { background: 'color-mix(in srgb, var(--color-blue) 30%, var(--color-surface))' }
                }
              >
                {user.is_admin ? t('settings.admin') : t('settings.user')}
              </span>
            </div>
          </div>
        </Card>

        {/* ── Appearance ── */}
        <Card>
          <SectionHeader
            label={t('settings.appearance')}
            icon={
              <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
              </svg>
            }
          />
          <div className="flex rounded-sm border border-border/60 overflow-hidden">
            {([
              {
                value: 'system' as const, label: t('settings.system'), icon: (
                  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />
                  </svg>
                )
              },
              {
                value: 'light' as const, label: t('settings.light'), icon: (
                  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="5" />
                    <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
                    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                    <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
                  </svg>
                )
              },
              {
                value: 'dark' as const, label: t('settings.dark'), icon: (
                  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                )
              },
            ]).map(({ value, label, icon }) => (
              <button
                key={value}
                onClick={() => setTheme(value)}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-all border-r border-border/40 last:border-r-0 ${theme === value
                    ? 'text-text'
                    : 'bg-user-bg text-muted hover:text-text'
                  }`}
                style={theme === value ? {
                  background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 18%, var(--color-surface)), color-mix(in srgb, var(--color-accent) 10%, var(--color-surface)))',
                } : undefined}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
        </Card>

        {/* ── Language ── */}
        <Card>
          <SectionHeader
            label={t('settings.language')}
            icon={
              <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            }
          />
          <div className="flex rounded-sm border border-border/60 overflow-hidden">
            {([
              { value: 'en' as const, label: t('settings.english'), flag: '🇬🇧' },
              { value: 'ar' as const, label: t('settings.arabic'), flag: '🇴🇲' },
            ]).map(({ value, label, flag }) => (
              <button
                key={value}
                onClick={() => setLocale(value)}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-all border-r border-border/40 last:border-r-0 ${locale === value
                    ? 'text-text'
                    : 'bg-user-bg text-muted hover:text-text'
                  }`}
                style={locale === value ? {
                  background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 18%, var(--color-surface)), color-mix(in srgb, var(--color-accent) 10%, var(--color-surface)))',
                } : undefined}
              >
                <span>{flag}</span>
                {label}
              </button>
            ))}
          </div>
        </Card>

        {/* ── Tokens ── */}
        <Card>
          <SectionHeader
            label={t('settings.tokens')}
            icon={
              <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-4H9l3-7 3 7h-2v4z" />
              </svg>
            }
          />
          <div className="flex items-end gap-2 mb-3">
            <span className="text-3xl font-bold text-text tabular-nums">{user.credits.toLocaleString()}</span>
            <span className="text-sm text-muted pb-0.5">{t('settings.remaining')}</span>
          </div>
          <div className="h-2 bg-divider rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${creditPercent}%`,
                background: 'linear-gradient(90deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)',
              }}
            />
          </div>
          <p className="text-[11px] text-muted mt-1.5">{Math.round(creditPercent)}% of 1,000 base</p>
        </Card>

        {/* ── AI Instance ── */}
        <Card>
          <SectionHeader
            label={t('settings.aiInstance')}
            icon={
              <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="2" width="20" height="8" rx="2" />
                <rect x="2" y="14" width="20" height="8" rx="2" />
                <line x1="6" y1="6" x2="6.01" y2="6" />
                <line x1="6" y1="18" x2="6.01" y2="18" />
              </svg>
            }
          />
          <div className="space-y-0 divide-y divide-divider">
            <div className="flex items-center justify-between py-3">
              <span className="text-xs text-muted">{t('settings.status')}</span>
              {instance?.provisioned && instance?.ready ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {t('settings.running')}
                </span>
              ) : instance?.provisioned ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                  {instance.phase === 'ready' ? t('settings.running') : t('settings.starting')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                  <span className="w-1.5 h-1.5 rounded-full bg-divider" />
                  {t('settings.notProvisioned')}
                </span>
              )}
            </div>
            {instance?.since && (
              <div className="flex items-center justify-between py-3">
                <span className="text-xs text-muted">{t('settings.created')}</span>
                <span className="text-xs text-text">
                  {new Date(instance.since).toLocaleDateString(locale === 'ar' ? 'ar-OM' : undefined, {
                    year: 'numeric', month: 'short', day: 'numeric',
                  })}
                </span>
              </div>
            )}
          </div>
        </Card>

        {/* ── Website ── */}
        <Card>
          <SectionHeader
            label={t('settings.website')}
            icon={
              <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            }
          />
          <div className="space-y-4">
            {currentSubdomain && (
              <div className="flex items-center justify-between py-2 border-b border-divider">
                <span className="text-xs text-muted">{t('settings.liveAt')}</span>
                <a
                  href={`http://${currentSubdomain}.luma.om`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
                >
                  {currentSubdomain}.luma.om
                  <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
              </div>
            )}
            <div>
              <label className="text-xs text-muted block mb-1.5">{t('settings.subdomain')}</label>
              <div className="flex items-center rounded-sm bg-bg border border-border/60 focus-within:border-accent/50 transition-colors overflow-hidden">
                <input
                  type="text"
                  value={subdomain}
                  onChange={e => {
                    setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                    setSubdomainError(null);
                    setSubdomainSaved(false);
                  }}
                  placeholder={t('settings.subdomainPlaceholder')}
                  className="flex-1 px-3 py-2.5 bg-transparent text-sm text-text outline-none"
                  maxLength={63}
                />
                <span className="text-xs text-muted pe-3 shrink-0">.luma.om</span>
              </div>
              {subdomainError && (
                <p className="text-xs text-pink-muted mt-1.5 flex items-center gap-1">
                  <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                  {subdomainError}
                </p>
              )}
              <p className="text-[11px] text-muted mt-1.5">{t('settings.subdomainHint')}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleSaveSubdomain}
                disabled={busyAction !== null || !subdomain.trim()}
                className="flex-1 py-2.5 text-sm font-semibold rounded-sm active:scale-[0.98] disabled:opacity-50 transition-all border border-accent/50 hover:border-accent"
                style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)', color: 'var(--color-text)' }}
              >
                {busyAction === 'subdomain' ? t('settings.saving') : subdomainSaved ? '✓ ' + t('settings.saved') : t('settings.save')}
              </button>
              {currentSubdomain && (
                <button
                  onClick={handleReleaseSubdomain}
                  disabled={busyAction !== null}
                  className="py-2.5 px-4 text-sm font-medium rounded-sm text-muted bg-user-bg hover:text-text hover:bg-divider active:scale-[0.98] disabled:opacity-50 transition-all border border-border/60"
                >
                  {t('settings.release')}
                </button>
              )}
            </div>
          </div>
        </Card>

        {/* ── AI Providers (admin only) ── */}
        {user.is_admin && providers.length > 0 && (
          <Card>
            <SectionHeader
              label={t('settings.aiProviders')}
              icon={
                <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              }
            />
            <p className="text-xs text-muted mb-3">{t('settings.providerHint')}</p>
            <div className="space-y-1.5">
              {providerOrder.map((id, index) => {
                const provider = providers.find(p => p.id === id);
                if (!provider) return null;
                return (
                  <div
                    key={id}
                    className="flex items-center gap-3 py-2.5 px-3 rounded-sm bg-user-bg border border-border/60"
                  >
                    <span className="text-[11px] font-bold text-muted w-4 text-center tabular-nums">{index + 1}</span>
                    <span className="flex-1 text-sm font-medium text-text">{provider.name}</span>
                    {!provider.configured ? (
                      <span className="text-[10px] font-bold text-pink-muted border border-pink/30 px-1.5 py-0.5 rounded-sm uppercase tracking-wide"
                        style={{ background: 'color-mix(in srgb, var(--color-pink) 15%, var(--color-surface))' }}>
                        {t('settings.noKey')}
                      </span>
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    )}
                    <div className="flex gap-0.5">
                      <button
                        onClick={() => moveProvider(index, -1)}
                        disabled={index === 0}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text disabled:opacity-30 transition-all"
                        aria-label={t('settings.moveUp')}
                      >
                        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="18 15 12 9 6 15" />
                        </svg>
                      </button>
                      <button
                        onClick={() => moveProvider(index, 1)}
                        disabled={index === providerOrder.length - 1}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text disabled:opacity-30 transition-all"
                        aria-label={t('settings.moveDown')}
                      >
                        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              onClick={handleSaveProviders}
              disabled={busyAction !== null}
              className="mt-4 w-full py-2.5 text-sm font-semibold rounded-sm active:scale-[0.98] disabled:opacity-50 transition-all border border-accent/50 hover:border-accent"
              style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)', color: 'var(--color-text)' }}
            >
              {busyAction === 'providers' ? t('settings.saving') : providerSaved ? '✓ ' + t('settings.saved') : t('settings.saveOrder')}
            </button>
          </Card>
        )}

        {/* ── Actions ── */}
        <div className="space-y-2 pt-2 pb-8">
          <button
            onClick={handleLogout}
            disabled={busyAction !== null}
            className="w-full py-3 bg-surface text-text text-sm font-semibold rounded-sm hover:bg-user-bg active:scale-[0.98] disabled:opacity-50 transition-all flex items-center justify-center gap-2 border border-border/60 hover:border-border"
            style={{ boxShadow: 'var(--shadow-sm)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            {busyAction === 'logout' ? t('settings.loggingOut') : t('settings.logout')}
          </button>

          <button
            onClick={handleDeletePermanent}
            disabled={busyAction !== null}
            className="w-full py-3 text-pink-muted text-sm font-semibold rounded-sm active:scale-[0.98] disabled:opacity-50 transition-all flex items-center justify-center gap-2 border border-pink/30 hover:border-pink/60"
            style={{ background: 'color-mix(in srgb, var(--color-pink) 15%, var(--color-surface))' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
            {busyAction === 'delete' ? t('settings.deletingAll') : t('settings.deleteAll')}
          </button>
        </div>
      </div>
    </div>
  );
}
