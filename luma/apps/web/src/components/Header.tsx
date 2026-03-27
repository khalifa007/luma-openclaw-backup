'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { User } from '@/lib/api';
import { auth } from '@/lib/api';
import { useT } from '@/components/I18nProvider';

interface HeaderProps {
  user: User | null;
  onNewChat?: () => void;
}

export default function Header({ user, onNewChat }: HeaderProps) {
  const router = useRouter();
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<'logout' | 'delete' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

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
    const confirmed = window.confirm(t('header.deleteConfirm'));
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
      setMenuOpen(false);
    }
  };

  return (
    <header
      className="relative z-50 flex items-center justify-between px-4 shrink-0 bg-surface/95 backdrop-blur-xl border-b border-border"
      style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(52px + env(safe-area-inset-top))' }}
    >
      {/* Bottom accent line */}
      <div className="absolute bottom-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-accent/40 to-transparent pointer-events-none" />

      {/* Logo */}
      <div className="flex items-center gap-2.5">
        <div className="relative">
          <img
            src="/logo.png"
            alt="Luma"
            className="w-7 h-7 rounded-sm border border-border/60"
          />
          <div className="absolute inset-0 rounded-sm ring-1 ring-accent/20 pointer-events-none" />
        </div>
        <h1 className="text-[15px] font-bold text-text tracking-[-0.01em]">Luma</h1>
      </div>

      {user && (
        <div className="flex items-center gap-1.5">
          {/* New Chat button */}
          {onNewChat && (
            <button
              onClick={onNewChat}
              className="h-8 w-8 inline-flex items-center justify-center rounded-sm bg-user-bg text-muted hover:text-text hover:bg-divider active:scale-95 transition-all border border-border/60 hover:border-border"
              aria-label={t('header.newChat')}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          )}

          {/* Credits badge */}
          <div
            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold rounded-sm border border-border/60"
            style={{ background: 'linear-gradient(135deg, var(--color-user-bg) 0%, color-mix(in srgb, var(--color-accent) 8%, var(--color-user-bg)) 100%)' }}
          >
            <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent shrink-0" fill="currentColor">
              <circle cx="12" cy="12" r="10" opacity="0.2" />
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-4H9l3-7 3 7h-2v4z" />
            </svg>
            <span className="text-text tabular-nums">{t('header.tokens', { count: user.credits })}</span>
          </div>

          {/* Skills button */}
          <button
            onClick={() => router.push('/skills')}
            className="h-8 w-8 inline-flex items-center justify-center rounded-sm bg-user-bg text-muted hover:text-text hover:bg-divider active:scale-95 transition-all border border-border/60 hover:border-border"
            aria-label={t('header.skills')}
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="7" width="20" height="5" rx="1" />
              <rect x="4" y="2" width="16" height="5" rx="1" />
              <rect x="6" y="12" width="12" height="5" rx="1" />
            </svg>
          </button>

          {/* Avatar */}
          {user.avatar_url && (
            <img
              src={user.avatar_url}
              alt={user.name}
              className="w-7 h-7 rounded-sm border border-border/60 hidden sm:block"
            />
          )}

          {/* Menu */}
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen(prev => !prev)}
              disabled={busyAction !== null}
              aria-label={t('header.openMenu')}
              className="h-8 w-8 inline-flex items-center justify-center rounded-sm bg-user-bg text-muted hover:text-text hover:bg-divider active:scale-90 disabled:opacity-50 transition-all border border-border/60 hover:border-border"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
                <circle cx="12" cy="5" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="12" cy="19" r="2" />
              </svg>
            </button>

            {menuOpen && (
              <div className="absolute end-0 mt-2 w-64 rounded-sm bg-surface border border-border shadow-card overflow-hidden z-30 animate-pop-in">
                {/* User info */}
                <div className="px-4 py-3 border-b border-divider"
                  style={{ background: 'linear-gradient(135deg, var(--color-user-bg) 0%, color-mix(in srgb, var(--color-accent) 6%, var(--color-user-bg)) 100%)' }}
                >
                  <div className="flex items-center gap-3">
                    {user.avatar_url ? (
                      <img
                        src={user.avatar_url}
                        alt={user.name}
                        className="w-9 h-9 rounded-sm border border-border/60"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-sm border border-border/60 bg-divider flex items-center justify-center text-sm font-bold text-muted">
                        {user.name?.[0]?.toUpperCase() ?? '?'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text truncate">{user.name}</p>
                      <p className="text-xs text-muted truncate">{user.email}</p>
                    </div>
                  </div>
                </div>

                {/* Settings */}
                <button
                  onClick={() => { setMenuOpen(false); router.push('/settings'); }}
                  className="w-full text-start px-4 py-2.5 text-sm font-medium text-text hover:bg-user-bg flex items-center gap-3 transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 text-muted shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  {t('header.settings')}
                </button>

                {/* Skills */}
                <button
                  onClick={() => { setMenuOpen(false); router.push('/skills'); }}
                  className="w-full text-start px-4 py-2.5 text-sm font-medium text-text hover:bg-user-bg flex items-center gap-3 transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 text-muted shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="5" rx="1" />
                    <rect x="4" y="2" width="16" height="5" rx="1" />
                    <rect x="6" y="12" width="12" height="5" rx="1" />
                  </svg>
                  {t('header.skills')}
                </button>

                {/* Logout */}
                <button
                  onClick={handleLogout}
                  disabled={busyAction !== null}
                  className="w-full text-start px-4 py-2.5 text-sm font-medium text-text hover:bg-user-bg flex items-center gap-3 disabled:opacity-50 transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 text-muted shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  {busyAction === 'logout' ? t('header.loggingOut') : t('header.logout')}
                </button>

                {/* Delete */}
                <button
                  onClick={handleDeletePermanent}
                  disabled={busyAction !== null}
                  className="w-full text-start px-4 py-2.5 text-sm font-medium text-pink-muted hover:bg-pink/10 flex items-center gap-3 disabled:opacity-50 transition-colors border-t border-divider"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 text-pink-muted shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                  {busyAction === 'delete' ? t('header.deleting') : t('header.deleteAll')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
