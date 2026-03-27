'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { auth, skills, type User, type Skill, type CommunitySkill, type MySkill } from '@/lib/api';
import { useT } from '@/components/I18nProvider';

type Tab = 'catalog' | 'community' | 'my-skills';

const CATEGORIES = ['All', 'Installed', 'Luma', 'Productivity', 'Development', 'Automation', 'Search', 'Writing', 'Utilities'];

const ICONS: Record<string, React.ReactNode> = {
  globe: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  ),
  'file-text': (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <polyline points="10 9 9 9 8 9" />
    </svg>
  ),
  code: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  ),
  cloud: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
    </svg>
  ),
  pen: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  ),
  compass: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  ),
  scan: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <line x1="7" y1="12" x2="17" y2="12" />
    </svg>
  ),
  terminal: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </svg>
  ),
  bell: (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  ),
};

function formatDownloads(n?: number): string {
  if (!n) return '';
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

const SKILL_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;

interface FormData {
  skillId: string;
  name: string;
  description: string;
  content: string;
}

const emptyForm: FormData = { skillId: '', name: '', description: '', content: '' };

export default function SkillsPage() {
  const router = useRouter();
  const t = useT();
  const [user, setUser] = useState<User | null>(null);
  const [catalog, setCatalog] = useState<Skill[]>([]);
  const [containerReady, setContainerReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('All');
  const [busySkill, setBusySkill] = useState<string | null>(null);
  const [customSkill, setCustomSkill] = useState('');
  const [customBusy, setCustomBusy] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [errorSkill, setErrorSkill] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<Tab>('catalog');

  // Community tab
  const [communitySkills, setCommunitySkills] = useState<CommunitySkill[]>([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityLoaded, setCommunityLoaded] = useState(false);

  // My Skills tab
  const [mySkills, setMySkills] = useState<MySkill[]>([]);
  const [mySkillsLoading, setMySkillsLoading] = useState(false);
  const [mySkillsLoaded, setMySkillsLoaded] = useState(false);

  // Create/edit form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingSkill, setEditingSkill] = useState<MySkill | null>(null);
  const [formData, setFormData] = useState<FormData>(emptyForm);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof FormData, string>>>({});
  const [formBusy, setFormBusy] = useState(false);

  useEffect(() => {
    auth.me()
      .then(u => setUser(u))
      .catch(() => router.replace('/login'));
  }, [router]);

  useEffect(() => {
    if (!user) return;
    skills.getCatalog()
      .then(data => {
        setCatalog(data.catalog);
        setContainerReady(data.containerReady);
      })
      .catch(() => { })
      .finally(() => setLoading(false));
  }, [user]);

  const loadCommunity = useCallback(() => {
    if (communityLoaded) return;
    setCommunityLoading(true);
    skills.getCommunity()
      .then(data => {
        setCommunitySkills(data.skills);
        setContainerReady(data.containerReady);
        setCommunityLoaded(true);
      })
      .catch(() => { })
      .finally(() => setCommunityLoading(false));
  }, [communityLoaded]);

  const loadMySkills = useCallback(() => {
    if (mySkillsLoaded) return;
    setMySkillsLoading(true);
    skills.getMySkills()
      .then(data => {
        setMySkills(data.skills);
        setMySkillsLoaded(true);
      })
      .catch(() => { })
      .finally(() => setMySkillsLoading(false));
  }, [mySkillsLoaded]);

  useEffect(() => {
    if (!user) return;
    if (activeTab === 'community') loadCommunity();
    if (activeTab === 'my-skills') loadMySkills();
  }, [activeTab, user, loadCommunity, loadMySkills]);

  const handleInstall = async (skillId: string) => {
    setBusySkill(skillId);
    setErrorSkill(null);
    try {
      await skills.install(skillId);
      setCatalog(prev => prev.map(s => s.id === skillId ? { ...s, installed: true } : s));
    } catch {
      setErrorSkill(skillId);
      setTimeout(() => setErrorSkill(prev => prev === skillId ? null : prev), 3000);
    } finally {
      setBusySkill(null);
    }
  };

  const handleUninstall = async (skillId: string) => {
    setBusySkill(skillId);
    setErrorSkill(null);
    try {
      await skills.uninstall(skillId);
      setCatalog(prev => prev.map(s => s.id === skillId ? { ...s, installed: false } : s));
    } catch {
      setErrorSkill(skillId);
      setTimeout(() => setErrorSkill(prev => prev === skillId ? null : prev), 3000);
    } finally {
      setBusySkill(null);
    }
  };

  const handleCustomInstall = async () => {
    const name = customSkill.trim().toLowerCase();
    if (!name) return;
    if (!SKILL_NAME_RE.test(name)) {
      setCustomError(t('skills.invalidName'));
      return;
    }
    setCustomError(null);
    setCustomBusy(true);
    try {
      const result = await skills.install(name);
      if (result.ok) {
        setCustomSkill('');
        const data = await skills.getCatalog();
        setCatalog(data.catalog);
        setContainerReady(data.containerReady);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Install failed';
      setCustomError(message);
    } finally {
      setCustomBusy(false);
    }
  };

  const handleCommunityInstall = async (cs: CommunitySkill) => {
    setBusySkill(cs.id);
    setErrorSkill(null);
    try {
      await skills.installCommunity(cs.id);
      setCommunitySkills(prev => prev.map(s => s.id === cs.id ? { ...s, installed: true, installCount: s.installCount + 1 } : s));
    } catch {
      setErrorSkill(cs.id);
      setTimeout(() => setErrorSkill(prev => prev === cs.id ? null : prev), 3000);
    } finally {
      setBusySkill(null);
    }
  };

  // Form helpers
  const validateForm = (data: FormData, isEdit: boolean): Partial<Record<keyof FormData, string>> => {
    const errors: Partial<Record<keyof FormData, string>> = {};
    if (!isEdit) {
      if (!data.skillId) errors.skillId = t('skills.required');
      else if (!SKILL_NAME_RE.test(data.skillId)) errors.skillId = t('skills.invalidName');
      else if (data.skillId.startsWith('luma-')) errors.skillId = t('skills.reservedPrefix');
    }
    if (!data.name) errors.name = t('skills.required');
    return errors;
  };

  const openCreateForm = () => {
    setEditingSkill(null);
    setFormData(emptyForm);
    setFormErrors({});
    setShowCreateForm(true);
  };

  const openEditForm = (skill: MySkill) => {
    setEditingSkill(skill);
    setFormData({
      skillId: skill.skill_id,
      name: skill.name,
      description: skill.description,
      content: skill.content,
    });
    setFormErrors({});
    setShowCreateForm(true);
  };

  const closeForm = () => {
    setShowCreateForm(false);
    setEditingSkill(null);
    setFormData(emptyForm);
    setFormErrors({});
  };

  const handleFormSubmit = async (publish: boolean) => {
    const isEdit = editingSkill !== null;
    const errors = validateForm(formData, isEdit);
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }
    setFormBusy(true);
    try {
      if (isEdit) {
        await skills.update(editingSkill.id, {
          name: formData.name,
          description: formData.description,
          content: formData.content,
          is_published: publish,
        });
      } else {
        await skills.create({
          skillId: formData.skillId,
          name: formData.name,
          description: formData.description,
          content: formData.content,
          publish,
        });
      }
      closeForm();
      setMySkillsLoaded(false);
      setCommunityLoaded(false);
      // Reload my skills
      setMySkillsLoading(true);
      skills.getMySkills()
        .then(data => {
          setMySkills(data.skills);
          setMySkillsLoaded(true);
        })
        .catch(() => { })
        .finally(() => setMySkillsLoading(false));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save';
      setFormErrors({ name: message });
    } finally {
      setFormBusy(false);
    }
  };

  const handleDeleteSkill = async (skill: MySkill) => {
    if (!confirm(t('skills.deleteConfirm'))) return;
    try {
      await skills.deleteCommunity(skill.id);
      setMySkills(prev => prev.filter(s => s.id !== skill.id));
      setCommunityLoaded(false);
    } catch { /* ignore */ }
  };

  const handleTogglePublish = async (skill: MySkill) => {
    try {
      await skills.update(skill.id, { is_published: !skill.is_published });
      setMySkills(prev => prev.map(s => s.id === skill.id ? { ...s, is_published: !s.is_published } : s));
      setCommunityLoaded(false);
    } catch { /* ignore */ }
  };

  const filtered = activeCategory === 'All'
    ? catalog
    : activeCategory === 'Installed'
      ? catalog.filter(s => s.installed)
      : catalog.filter(s => s.category.toLowerCase() === activeCategory.toLowerCase());

  const installedCount = catalog.filter(s => s.installed).length;

  if (!user || loading) {
    return (
      <div className="flex flex-col items-center justify-center h-dvh bg-bg gap-3">
        <div className="w-8 h-8 border-2 border-border border-t-accent rounded-full animate-spin" />
        <p className="text-muted text-sm">{t('skills.loading')}</p>
      </div>
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'catalog', label: t('skills.tabCatalog') },
    { key: 'community', label: t('skills.tabCommunity') },
    { key: 'my-skills', label: t('skills.tabMySkills') },
  ];

  return (
    <div className="min-h-dvh bg-bg">
      {/* Top bar */}
      <header className="relative flex items-center gap-3 px-4 bg-surface/95 backdrop-blur-xl border-b border-border sticky top-0 z-10"
        style={{ height: '52px' }}
      >
        {/* Bottom accent line */}
        <div className="absolute bottom-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-accent/40 to-transparent pointer-events-none" />

        <button
          onClick={() => router.push('/chat')}
          className="h-8 w-8 inline-flex items-center justify-center rounded-sm bg-user-bg text-muted hover:text-text hover:bg-divider active:scale-95 transition-all border border-border/60 hover:border-border shrink-0"
          aria-label={t('skills.backToChat')}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 rtl:scale-x-[-1]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <div className="flex items-center gap-2 flex-1 min-w-0">
          {/* Skills icon */}
          <div className="h-6 w-6 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="7" width="20" height="5" rx="1" />
              <rect x="4" y="2" width="16" height="5" rx="1" />
              <rect x="6" y="12" width="12" height="5" rx="1" />
            </svg>
          </div>
          <h1 className="text-[15px] font-bold text-text tracking-[-0.01em]">{t('skills.title')}</h1>
        </div>

        {/* Installed count badge */}
        {installedCount > 0 && (
          <div
            className="h-7 inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold rounded-sm border border-border/60 shrink-0"
            style={{ background: 'linear-gradient(135deg, var(--color-user-bg) 0%, color-mix(in srgb, var(--color-accent) 8%, var(--color-user-bg)) 100%)' }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />
            <span className="text-text tabular-nums">{installedCount} active</span>
          </div>
        )}
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {/* Tab bar */}
        <div className="flex border-b border-border/60">
          {tabs.map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2.5 text-sm font-semibold transition-all relative ${
                activeTab === tab.key
                  ? 'text-accent'
                  : 'text-muted hover:text-text'
              }`}
            >
              {tab.label}
              {activeTab === tab.key && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-t" />
              )}
            </button>
          ))}
        </div>

        {/* ── Catalog Tab ── */}
        {activeTab === 'catalog' && (
          <>
            {/* Container not ready banner */}
            {!containerReady && (
              <div className="rounded-sm p-4 flex items-start gap-3 border border-accent/30"
                style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 8%, var(--color-bg)), color-mix(in srgb, var(--color-accent) 4%, var(--color-bg)))' }}
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 text-accent shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <div>
                  <p className="text-sm font-semibold text-text">{t('skills.containerNotRunning')}</p>
                  <p className="text-xs text-muted mt-0.5">{t('skills.containerHint')}</p>
                </div>
              </div>
            )}

            {/* Custom install card */}
            <div className="bg-surface rounded-sm p-5 border border-border/60"
              style={{ boxShadow: 'var(--shadow-card)' }}
            >
              <div className="flex items-center gap-2 mb-4">
                <div className="h-5 w-5 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center">
                  <svg viewBox="0 0 24 24" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </div>
                <h2 className="text-xs font-bold text-text uppercase tracking-wider">{t('skills.installCustom')}</h2>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customSkill}
                  onChange={e => {
                    setCustomSkill(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                    setCustomError(null);
                  }}
                  placeholder={t('skills.skillNamePlaceholder')}
                  className="flex-1 px-3 py-2 rounded-sm bg-bg text-sm text-text outline-none border border-border/60 focus:border-accent/50 transition-colors placeholder:text-muted/60"
                  disabled={!containerReady || customBusy}
                  onKeyDown={e => { if (e.key === 'Enter') handleCustomInstall(); }}
                />
                <button
                  onClick={handleCustomInstall}
                  disabled={!containerReady || customBusy || !customSkill.trim()}
                  className="px-4 py-2 text-sm font-semibold rounded-sm active:scale-[0.98] disabled:opacity-50 transition-all border border-accent/60 hover:border-accent"
                  style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)', color: 'var(--color-text)' }}
                >
                  {customBusy ? t('skills.installing') : t('skills.install')}
                </button>
              </div>
              {customError && (
                <p className="text-xs text-pink-muted mt-2 flex items-center gap-1.5">
                  <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                  {customError}
                </p>
              )}
            </div>

            {/* Category filter */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 scrollbar-hide">
              {CATEGORIES.map(cat => {
                const isActive = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    onClick={() => setActiveCategory(cat)}
                    className={`h-8 px-3.5 text-xs font-semibold rounded-sm whitespace-nowrap transition-all shrink-0 border ${isActive
                        ? 'text-text border-accent/60'
                        : 'bg-surface text-muted border-border/60 hover:border-border hover:text-text'
                      }`}
                    style={isActive ? {
                      background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 18%, var(--color-surface)), color-mix(in srgb, var(--color-accent) 10%, var(--color-surface)))',
                    } : undefined}
                  >
                    {cat === 'Installed' ? t('skills.categoryInstalled') : cat === 'Luma' ? t('skills.categoryLuma') : cat}
                  </button>
                );
              })}
            </div>

            {/* Skill cards */}
            <div className="space-y-2">
              {filtered.map(skill => (
                <div
                  key={skill.id}
                  className={`bg-surface rounded-sm p-4 flex items-start gap-4 border transition-all ${skill.installed ? 'border-border' : 'border-border/60'
                    }`}
                  style={{ boxShadow: skill.installed ? 'var(--shadow-sm)' : 'none' }}
                >
                  {/* Icon */}
                  <div
                    className="w-10 h-10 rounded-sm flex items-center justify-center shrink-0 border transition-colors"
                    style={skill.installed ? {
                      background: 'linear-gradient(135deg, color-mix(in srgb, #10b981 15%, var(--color-user-bg)), color-mix(in srgb, #10b981 5%, var(--color-user-bg)))',
                      borderColor: 'rgba(16,185,129,0.25)',
                      color: '#10b981',
                    } : {
                      background: 'var(--color-user-bg)',
                      borderColor: 'var(--color-border)',
                      color: 'var(--color-muted)',
                    }}
                  >
                    {ICONS[skill.icon] || ICONS.code}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-text truncate">{skill.name}</h3>
                      {skill.installed && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-sm border shrink-0"
                          style={{
                            color: '#10b981',
                            background: 'color-mix(in srgb, #10b981 12%, var(--color-surface))',
                            borderColor: 'rgba(16,185,129,0.3)',
                          }}
                        >
                          <span className="w-1 h-1 rounded-full bg-emerald-500" />
                          {t('skills.installed')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted mt-0.5 line-clamp-2 leading-relaxed">{skill.description}</p>
                    <div className="flex items-center gap-3 mt-1.5">
                      {skill.downloads && (
                        <span className="text-[11px] text-muted flex items-center gap-1">
                          <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                          {formatDownloads(skill.downloads)} {t('skills.installs')}
                        </span>
                      )}
                      {skill.note && (
                        <span className="text-[11px] text-accent font-semibold">{skill.note}</span>
                      )}
                    </div>
                  </div>

                  {/* Action */}
                  <div className="shrink-0 self-center">
                    {errorSkill === skill.id ? (
                      <span className="px-3 py-1.5 text-xs font-semibold text-pink-muted flex items-center gap-1">
                        <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                        </svg>
                        {t('skills.failed')}
                      </span>
                    ) : skill.installed ? (
                      <button
                        onClick={() => handleUninstall(skill.id)}
                        disabled={!containerReady || busySkill !== null}
                        className="h-8 px-3.5 text-xs font-semibold rounded-sm text-muted bg-user-bg hover:text-text hover:bg-divider active:scale-[0.97] disabled:opacity-50 transition-all border border-border/60 hover:border-border"
                      >
                        {busySkill === skill.id ? t('skills.removing') : t('skills.uninstall')}
                      </button>
                    ) : (
                      <button
                        onClick={() => handleInstall(skill.id)}
                        disabled={!containerReady || busySkill !== null}
                        className="h-8 px-3.5 text-xs font-semibold rounded-sm text-text active:scale-[0.97] disabled:opacity-50 transition-all border border-accent/50 hover:border-accent"
                        style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)' }}
                      >
                        {busySkill === skill.id ? t('skills.installing') : t('skills.install')}
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {filtered.length === 0 && (
                <div className="text-center py-16">
                  <div className="w-12 h-12 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center mx-auto mb-3">
                    <svg viewBox="0 0 24 24" className="w-6 h-6 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="7" width="20" height="5" rx="1" />
                      <rect x="4" y="2" width="16" height="5" rx="1" />
                      <rect x="6" y="12" width="12" height="5" rx="1" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium text-muted">
                    {activeCategory === 'Installed' ? t('skills.noInstalled') : t('skills.noSkills')}
                  </p>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Community Tab ── */}
        {activeTab === 'community' && (
          <>
            {!containerReady && (
              <div className="rounded-sm p-4 flex items-start gap-3 border border-accent/30"
                style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 8%, var(--color-bg)), color-mix(in srgb, var(--color-accent) 4%, var(--color-bg)))' }}
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 text-accent shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <div>
                  <p className="text-sm font-semibold text-text">{t('skills.containerNotRunning')}</p>
                  <p className="text-xs text-muted mt-0.5">{t('skills.containerHint')}</p>
                </div>
              </div>
            )}

            {communityLoading ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <div className="w-6 h-6 border-2 border-border border-t-accent rounded-full animate-spin" />
                <p className="text-muted text-sm">{t('skills.loading')}</p>
              </div>
            ) : communitySkills.length === 0 ? (
              <div className="text-center py-16">
                <div className="w-12 h-12 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center mx-auto mb-3">
                  <svg viewBox="0 0 24 24" className="w-6 h-6 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <p className="text-sm font-medium text-muted">{t('skills.noCommunitySkills')}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {communitySkills.map(cs => (
                  <div
                    key={cs.id}
                    className={`bg-surface rounded-sm p-4 flex items-start gap-4 border transition-all ${cs.installed ? 'border-border' : 'border-border/60'}`}
                    style={{ boxShadow: cs.installed ? 'var(--shadow-sm)' : 'none' }}
                  >
                    {/* Creator avatar */}
                    <div className="w-10 h-10 rounded-sm flex items-center justify-center shrink-0 border border-border/60 bg-user-bg overflow-hidden">
                      {cs.creator.avatar ? (
                        <img src={cs.creator.avatar} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-sm font-bold text-muted">
                          {(cs.creator.name || '?')[0].toUpperCase()}
                        </span>
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-text truncate">{cs.name}</h3>
                        {cs.installed && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-sm border shrink-0"
                            style={{
                              color: '#10b981',
                              background: 'color-mix(in srgb, #10b981 12%, var(--color-surface))',
                              borderColor: 'rgba(16,185,129,0.3)',
                            }}
                          >
                            <span className="w-1 h-1 rounded-full bg-emerald-500" />
                            {t('skills.installed')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted mt-0.5 line-clamp-2 leading-relaxed">{cs.description}</p>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="text-[11px] text-muted">
                          {t('skills.byCreator', { name: cs.creator.name || 'Unknown' })}
                        </span>
                        {cs.installCount > 0 && (
                          <span className="text-[11px] text-muted flex items-center gap-1">
                            <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                              <polyline points="7 10 12 15 17 10" />
                              <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                            {formatDownloads(cs.installCount)} {t('skills.installs')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Action */}
                    <div className="shrink-0 self-center">
                      {errorSkill === cs.id ? (
                        <span className="px-3 py-1.5 text-xs font-semibold text-pink-muted flex items-center gap-1">
                          <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                          </svg>
                          {t('skills.failed')}
                        </span>
                      ) : cs.installed ? (
                        <span className="h-8 px-3.5 text-xs font-semibold rounded-sm text-muted inline-flex items-center border border-border/60 bg-user-bg">
                          {t('skills.installed')}
                        </span>
                      ) : (
                        <button
                          onClick={() => handleCommunityInstall(cs)}
                          disabled={!containerReady || busySkill !== null}
                          className="h-8 px-3.5 text-xs font-semibold rounded-sm text-text active:scale-[0.97] disabled:opacity-50 transition-all border border-accent/50 hover:border-accent"
                          style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)' }}
                        >
                          {busySkill === cs.id ? t('skills.installing') : t('skills.install')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ── My Skills Tab ── */}
        {activeTab === 'my-skills' && (
          <>
            {/* Create button */}
            {!showCreateForm && (
              <button
                onClick={openCreateForm}
                className="w-full bg-surface rounded-sm p-4 flex items-center gap-3 border border-dashed border-border/60 hover:border-accent/50 transition-all group"
              >
                <div className="w-10 h-10 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center shrink-0 group-hover:border-accent/30 transition-colors">
                  <svg viewBox="0 0 24 24" className="w-5 h-5 text-muted group-hover:text-accent transition-colors" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-muted group-hover:text-text transition-colors">{t('skills.createSkill')}</span>
              </button>
            )}

            {/* Create/edit form */}
            {showCreateForm && (
              <div className="bg-surface rounded-sm p-5 border border-accent/30 space-y-4"
                style={{ boxShadow: 'var(--shadow-card)' }}
              >
                <h2 className="text-sm font-bold text-text">
                  {editingSkill ? t('skills.editSkill') : t('skills.createSkill')}
                </h2>

                {/* Skill ID (create only) */}
                {!editingSkill && (
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">{t('skills.skillIdLabel')}</label>
                    <input
                      type="text"
                      value={formData.skillId}
                      onChange={e => {
                        setFormData(prev => ({ ...prev, skillId: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }));
                        setFormErrors(prev => ({ ...prev, skillId: undefined }));
                      }}
                      placeholder="my-awesome-skill"
                      className="w-full px-3 py-2 rounded-sm bg-bg text-sm text-text outline-none border border-border/60 focus:border-accent/50 transition-colors placeholder:text-muted/60 font-mono"
                    />
                    {formErrors.skillId && <p className="text-xs text-pink-muted mt-1">{formErrors.skillId}</p>}
                  </div>
                )}

                {/* Name */}
                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">{t('skills.nameLabel')}</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={e => {
                      setFormData(prev => ({ ...prev, name: e.target.value }));
                      setFormErrors(prev => ({ ...prev, name: undefined }));
                    }}
                    placeholder="My Awesome Skill"
                    className="w-full px-3 py-2 rounded-sm bg-bg text-sm text-text outline-none border border-border/60 focus:border-accent/50 transition-colors placeholder:text-muted/60"
                  />
                  {formErrors.name && <p className="text-xs text-pink-muted mt-1">{formErrors.name}</p>}
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">{t('skills.descriptionLabel')}</label>
                  <input
                    type="text"
                    value={formData.description}
                    onChange={e => setFormData(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="What this skill does..."
                    className="w-full px-3 py-2 rounded-sm bg-bg text-sm text-text outline-none border border-border/60 focus:border-accent/50 transition-colors placeholder:text-muted/60"
                  />
                </div>

                {/* Content */}
                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">{t('skills.contentLabel')}</label>
                  <textarea
                    value={formData.content}
                    onChange={e => setFormData(prev => ({ ...prev, content: e.target.value }))}
                    placeholder="# My Skill&#10;&#10;Instructions for the AI..."
                    rows={10}
                    className="w-full px-3 py-2 rounded-sm bg-bg text-sm text-text outline-none border border-border/60 focus:border-accent/50 transition-colors placeholder:text-muted/60 font-mono resize-y"
                  />
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-1">
                  {editingSkill ? (
                    <button
                      onClick={() => handleFormSubmit(editingSkill.is_published)}
                      disabled={formBusy}
                      className="px-4 py-2 text-sm font-semibold rounded-sm text-text active:scale-[0.98] disabled:opacity-50 transition-all border border-accent/60 hover:border-accent"
                      style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)' }}
                    >
                      {formBusy ? t('skills.saving') : t('skills.saveChanges')}
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => handleFormSubmit(false)}
                        disabled={formBusy}
                        className="px-4 py-2 text-sm font-semibold rounded-sm text-muted bg-user-bg hover:text-text hover:bg-divider active:scale-[0.98] disabled:opacity-50 transition-all border border-border/60 hover:border-border"
                      >
                        {formBusy ? t('skills.saving') : t('skills.saveDraft')}
                      </button>
                      <button
                        onClick={() => handleFormSubmit(true)}
                        disabled={formBusy}
                        className="px-4 py-2 text-sm font-semibold rounded-sm text-text active:scale-[0.98] disabled:opacity-50 transition-all border border-accent/60 hover:border-accent"
                        style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-pressed) 100%)' }}
                      >
                        {formBusy ? t('skills.saving') : t('skills.saveAndPublish')}
                      </button>
                    </>
                  )}
                  <button
                    onClick={closeForm}
                    disabled={formBusy}
                    className="px-4 py-2 text-sm font-semibold rounded-sm text-muted hover:text-text transition-all"
                  >
                    {t('skills.cancel')}
                  </button>
                </div>
              </div>
            )}

            {/* My skills list */}
            {mySkillsLoading ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <div className="w-6 h-6 border-2 border-border border-t-accent rounded-full animate-spin" />
                <p className="text-muted text-sm">{t('skills.loading')}</p>
              </div>
            ) : mySkills.length === 0 && !showCreateForm ? (
              <div className="text-center py-16">
                <div className="w-12 h-12 rounded-sm bg-user-bg border border-border/60 flex items-center justify-center mx-auto mb-3">
                  <svg viewBox="0 0 24 24" className="w-6 h-6 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="5" rx="1" />
                    <rect x="4" y="2" width="16" height="5" rx="1" />
                    <rect x="6" y="12" width="12" height="5" rx="1" />
                  </svg>
                </div>
                <p className="text-sm font-medium text-muted">{t('skills.noMySkills')}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {mySkills.map(skill => (
                  <div
                    key={skill.id}
                    className="bg-surface rounded-sm p-4 flex items-start gap-4 border border-border/60"
                  >
                    {/* Icon */}
                    <div className="w-10 h-10 rounded-sm flex items-center justify-center shrink-0 border border-border/60 bg-user-bg">
                      <svg viewBox="0 0 24 24" className="w-5 h-5 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="7" width="20" height="5" rx="1" />
                        <rect x="4" y="2" width="16" height="5" rx="1" />
                        <rect x="6" y="12" width="12" height="5" rx="1" />
                      </svg>
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-text truncate">{skill.name}</h3>
                        <span
                          className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-sm border shrink-0"
                          style={skill.is_published ? {
                            color: '#10b981',
                            background: 'color-mix(in srgb, #10b981 12%, var(--color-surface))',
                            borderColor: 'rgba(16,185,129,0.3)',
                          } : {
                            color: 'var(--color-muted)',
                            background: 'var(--color-user-bg)',
                            borderColor: 'var(--color-border)',
                          }}
                        >
                          {skill.is_published ? t('skills.published') : t('skills.draft')}
                        </span>
                      </div>
                      {skill.description && (
                        <p className="text-xs text-muted mt-0.5 line-clamp-2 leading-relaxed">{skill.description}</p>
                      )}
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="text-[11px] text-muted font-mono">{skill.skill_id}</span>
                        {skill.install_count > 0 && (
                          <span className="text-[11px] text-muted flex items-center gap-1">
                            <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                              <polyline points="7 10 12 15 17 10" />
                              <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                            {formatDownloads(skill.install_count)} {t('skills.installs')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="shrink-0 self-center flex items-center gap-1.5">
                      <button
                        onClick={() => openEditForm(skill)}
                        className="h-8 px-3 text-xs font-semibold rounded-sm text-muted bg-user-bg hover:text-text hover:bg-divider active:scale-[0.97] transition-all border border-border/60 hover:border-border"
                      >
                        {t('skills.edit')}
                      </button>
                      <button
                        onClick={() => handleTogglePublish(skill)}
                        className="h-8 px-3 text-xs font-semibold rounded-sm text-muted bg-user-bg hover:text-text hover:bg-divider active:scale-[0.97] transition-all border border-border/60 hover:border-border"
                      >
                        {skill.is_published ? t('skills.unpublish') : t('skills.publish')}
                      </button>
                      <button
                        onClick={() => handleDeleteSkill(skill)}
                        className="h-8 px-3 text-xs font-semibold rounded-sm text-pink-muted bg-user-bg hover:bg-divider active:scale-[0.97] transition-all border border-border/60 hover:border-pink-muted/30"
                      >
                        {t('skills.delete')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
