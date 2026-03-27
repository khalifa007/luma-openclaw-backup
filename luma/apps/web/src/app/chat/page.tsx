'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { auth, chat, type User } from '@/lib/api';
import Header from '@/components/Header';
import ChatWindow from '@/components/ChatWindow';
import { useT } from '@/components/I18nProvider';

/* Mascot for loading screens */
function LoadingMascot({ size = 100 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} fill="none">
      <circle cx="50" cy="52" r="32" fill="#F3F4F6" stroke="#D1D5DB" strokeWidth="2" />
      <ellipse cx="30" cy="26" rx="8" ry="12" fill="#F3F4F6" stroke="#D1D5DB" strokeWidth="2" transform="rotate(-15 30 26)" />
      <ellipse cx="30" cy="26" rx="4" ry="7" fill="#FEF3C7" transform="rotate(-15 30 26)" />
      <ellipse cx="70" cy="26" rx="8" ry="12" fill="#F3F4F6" stroke="#D1D5DB" strokeWidth="2" transform="rotate(15 70 26)" />
      <ellipse cx="70" cy="26" rx="4" ry="7" fill="#FEF3C7" transform="rotate(15 70 26)" />
      {/* Closed happy eyes */}
      <path d="M34 48 Q39 43 44 48" stroke="#374151" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M56 48 Q61 43 66 48" stroke="#374151" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M43 58 Q50 65 57 58" stroke="#374151" strokeWidth="2" strokeLinecap="round" fill="none" />
      <ellipse cx="32" cy="54" rx="5" ry="3" fill="#FCA5A5" opacity="0.3" />
      <ellipse cx="68" cy="54" rx="5" ry="3" fill="#FCA5A5" opacity="0.3" />
    </svg>
  );
}

export default function ChatPage() {
  const router = useRouter();
  const t = useT();
  const [user, setUser] = useState<User | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [provisionPhase, setProvisionPhase] = useState('starting');
  const [provisionElapsed, setProvisionElapsed] = useState(0);

  useEffect(() => {
    const cancelledRef = { value: false };

    const startProvisioning = async () => {
      const startedAt = Date.now();
      setProvisioning(true);
      setProvisionError(null);
      setProvisionPhase('starting');

      while (!cancelledRef.value) {
        try {
          const result = await chat.provision();
          if (!cancelledRef.value) {
            setProvisionElapsed(Math.floor((Date.now() - startedAt) / 1000));
          }

          if (result.ready) {
            if (!cancelledRef.value) {
              setProvisioning(false);
              setProvisionPhase('ready');
            }
            return;
          }

          if (!cancelledRef.value) {
            setProvisionPhase(result.phase || 'starting');
          }

          const retryAfterMs = (result.retryAfter || 3) * 1000;
          await new Promise(resolve => setTimeout(resolve, retryAfterMs));
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Failed to create your AI instance';
          try {
            const status = await chat.status();
            if (!cancelledRef.value) {
              setProvisionElapsed(Math.floor((Date.now() - startedAt) / 1000));
            }

            if (status.ready) {
              if (!cancelledRef.value) {
                setProvisioning(false);
                setProvisionPhase('ready');
              }
              return;
            }

            if (!cancelledRef.value) {
              setProvisionPhase(status.phase || 'retrying');
              setProvisionError(msg);
            }
          } catch {
            if (!cancelledRef.value) {
              setProvisionError(msg);
              setProvisionPhase('retrying');
              setProvisionElapsed(Math.floor((Date.now() - startedAt) / 1000));
            }
          }

          await new Promise(resolve => setTimeout(resolve, 3000));
        }
      }
    };

    auth.me()
      .then(async (u) => {
        setUser(u);
        setLoaded(true);
        const status = await chat.status();
        if (!status.provisioned || !status.ready) {
          setProvisionPhase(status.phase || 'starting');
          await startProvisioning();
        }
      })
      .catch(() => {
        router.replace('/login');
      });

    return () => {
      cancelledRef.value = true;
    };
  }, [router]);

  const [chatKey, setChatKey] = useState(0);

  const handleCreditsUpdate = (credits: number) => {
    setUser(prev => prev ? { ...prev, credits } : prev);
  };

  const handleNewChat = () => {
    try { localStorage.removeItem('luma-chat-messages'); } catch {}
    setChatKey(prev => prev + 1);
  };

  // Provisioning screen
  if (provisioning) {
    return (
      <div className="flex items-center justify-center h-dvh px-6 relative overflow-hidden bg-bg">
        <div className="bg-surface rounded-2xl border border-border shadow-lg p-8 sm:p-10 max-w-xs w-full text-center relative z-10">
          {/* Mascot */}
          <div className="inline-block mb-4">
            <LoadingMascot size={72} />
          </div>

          <h1 className="text-lg font-semibold text-text mb-2">{t('provision.settingUp')}</h1>
          <p className="text-sm text-muted leading-relaxed">
            {t('provision.preparing', { phase: provisionPhase.replace('-', ' ') })}
          </p>
          <p className="text-xs text-muted mt-1">{provisionElapsed}s</p>

          {/* Progress bar */}
          <div className="mt-5 h-2 bg-divider rounded-full overflow-hidden">
            <div
              className="h-full rounded-full animate-pulse bg-accent"
              style={{ width: '65%' }}
            />
          </div>

          {provisionError && (
            <p className="text-xs text-accent-pressed mt-4 font-medium">
              {t('provision.retrying')}
            </p>
          )}
        </div>
      </div>
    );
  }

  // Loading screen
  if (!loaded) {
    return (
      <div className="flex items-center justify-center h-dvh bg-bg">
        <div className="text-center">
          <div className="inline-block mb-3">
            <LoadingMascot size={56} />
          </div>
          <p className="text-sm text-muted font-medium">{t('provision.loading')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-dvh bg-bg overflow-hidden">
      <Header user={user} onNewChat={handleNewChat} />
      <main className="flex-1 overflow-hidden">
        <div className="max-w-3xl mx-auto h-full">
          <ChatWindow key={chatKey} onCreditsUpdate={handleCreditsUpdate} />
        </div>
      </main>
    </div>
  );
}
