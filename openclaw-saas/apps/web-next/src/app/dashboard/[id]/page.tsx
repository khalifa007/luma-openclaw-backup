'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/Spinner';
import { instances, auth } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

export default function InstanceDetail() {
    const params = useParams();
    const id = params.id as string;
    const { toast } = useToast();
    const [isLoading, setIsLoading] = useState(true);
    const [user, setUser] = useState<any>(null);
    const [instance, setInstance] = useState<any>(null);
    const [podStatus, setPodStatus] = useState<string>('');
    const [jobs, setJobs] = useState<any[]>([]);
    const [config, setConfig] = useState<any>(null);
    const [actionLoading, setActionLoading] = useState(false);
    const [deleteConfirm, setDeleteConfirm] = useState(false);
    const [jobsLoaded, setJobsLoaded] = useState(false);
    const [optimisticStatus, setOptimisticStatus] = useState<string | null>(null);

    // Edit states
    const [editName, setEditName] = useState('');
    const [editTelegram, setEditTelegram] = useState('');
    const [editApiKey, setEditApiKey] = useState('');
    const [editProvider, setEditProvider] = useState('anthropic');
    const [editModel, setEditModel] = useState('');
    const [editTelegramUsers, setEditTelegramUsers] = useState('');
    const [editSystemPrompt, setEditSystemPrompt] = useState('');
    const [editPairingCode, setEditPairingCode] = useState('');
    const [providerSaving, setProviderSaving] = useState(false);

    // Collapsible sections — integrations open by default
    const [showIntegrations, setShowIntegrations] = useState(true);
    const [showJobs, setShowJobs] = useState(false);

    // Lazy-load jobs only when the section is first opened
    const loadJobs = useCallback(async () => {
        try {
            const jobsData = await instances.jobs(id);
            setJobs(jobsData.jobs);
            setJobsLoaded(true);
        } catch {}
    }, [id]);

    const loadData = useCallback(async () => {
        try {
            // Auth check first — failure here means not logged in
            const userData = await auth.me();
            setUser(userData.user);

            // Instance data — failure here means not found or no access
            try {
                const [instData, configData] = await Promise.all([
                    instances.get(id),
                    instances.getConfig(id),
                ]);
                setInstance(instData.instance);
                setConfig(configData.config);
                setEditName(instData.instance.name || '');
                setEditModel(configData.config?.model || '');
                setEditTelegramUsers((configData.config?.telegramUserIds || []).join(', '));
                setEditSystemPrompt(configData.config?.systemPrompt || '');
                if (instData.instance.api_key_info?.provider) {
                    setEditProvider(instData.instance.api_key_info.provider);
                }
                if (instData.instance.status === 'running' && instData.instance.namespace) {
                    const podData = await instances.podStatus(id);
                    setPodStatus(podData.podStatus);
                }
            } catch {
                setInstance(null);
            }
        } catch {
            setUser(null);
        } finally {
            setIsLoading(false);
        }
    }, [id]);

    useEffect(() => { loadData(); }, [loadData]);

    useEffect(() => {
        if (!user) return;
        const TRANSITIONAL = ['pending', 'provisioning', 'building', 'stopping', 'starting', 'restarting', 'deleting'];
        const effectiveStatus = optimisticStatus || instance?.status || '';
        const isTransitional = TRANSITIONAL.includes(effectiveStatus);
        const delay = isTransitional ? 5000 : 30000;
        const interval = setInterval(loadData, delay);
        return () => clearInterval(interval);
    }, [user, loadData, optimisticStatus, instance?.status]);

    const handleAction = async (action: string) => {
        // 2-click delete
        if (action === 'delete') {
            if (!deleteConfirm) {
                setDeleteConfirm(true);
                setTimeout(() => setDeleteConfirm(false), 3000);
                return;
            }
            setDeleteConfirm(false);
        }

        const optimisticMap: Record<string, string> = {
            stop: 'stopping',
            start: 'starting',
            restart: 'restarting',
            delete: 'deleting',
        };
        if (optimisticMap[action]) setOptimisticStatus(optimisticMap[action]);

        setActionLoading(true);
        try {
            switch (action) {
                case 'stop': await instances.stop(id); toast('Stopping...'); break;
                case 'start': await instances.start(id); toast('Starting...'); break;
                case 'restart': await instances.restart(id); toast('Restarting...'); break;
                case 'retry': await instances.retry(id); toast('Retrying...'); break;
                case 'delete':
                    await instances.delete(id);
                    toast('Deleting...');
                    window.location.href = '/dashboard';
                    return;
            }
            setTimeout(() => { loadData(); setOptimisticStatus(null); }, 2000);
        } catch (err: any) {
            toast(err.message, 'error');
            setOptimisticStatus(null);
        } finally {
            setActionLoading(false);
        }
    };

    const handleSaveName = async () => {
        try { await instances.updateName(id, editName); toast('Name updated!'); loadData(); }
        catch (err: any) { toast(err.message, 'error'); }
    };

    const handleSaveTelegram = async () => {
        try { await instances.updateTelegramToken(id, editTelegram); toast('Telegram token updated!'); setEditTelegram(''); loadData(); }
        catch (err: any) { toast(err.message, 'error'); }
    };

    const handleSaveProviderSettings = async () => {
        setProviderSaving(true);
        try {
            // Update API key if provided
            if (editApiKey) {
                await instances.updateApiKey(id, editProvider, editApiKey);
            }
            // Update model via config (always, even if key didn't change — user may just be changing model)
            let responseMsg = 'Provider settings saved!';
            if (editModel || editModel === '') {
                const res = await instances.updateConfig(id, { model: editModel || null }) as any;
                if (res?.message) responseMsg = res.message;
            }
            toast(responseMsg);
            setEditApiKey('');
            loadData();
        } catch (err: any) { toast(err.message, 'error'); }
        finally { setProviderSaving(false); }
    };


    const handleSaveConfig = async () => {
        try {
            const userIds = editTelegramUsers.split(',').map((s: string) => s.trim()).filter(Boolean);
            const res = await instances.updateConfig(id, {
                systemPrompt: editSystemPrompt || null,
                telegramUserIds: userIds.length > 0 ? userIds : undefined,
            }) as any;
            toast(res?.message || 'Configuration updated!');
            loadData();
        } catch (err: any) { toast(err.message, 'error'); }
    };

    const handleApprovePairing = async () => {
        try {
            const res = await instances.approvePairing(id, editPairingCode.trim().toUpperCase()) as any;
            toast(res?.message || 'Pairing approved! The user can now chat with the bot.');
            setEditPairingCode('');
        } catch (err: any) { toast(err.message, 'error'); }
    };

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Spinner size="lg" />
            </div>
        );
    }

    if (!user) {
        return (
            <div className="min-h-screen">
                <main className="pt-16 pb-16">
                    <div className="max-w-md mx-auto px-4">
                        <Card variant="double" className="text-center" padding="lg">
                            <div className="text-6xl mb-6">🔐</div>
                            <h1 className="text-2xl font-bold mb-4 font-heading">Sign In Required</h1>
                            <Link href="/login"><Button variant="primary" size="lg" className="w-full">Sign In</Button></Link>
                        </Card>
                    </div>
                </main>
            </div>
        );
    }

    if (!instance) {
        return (
            <div className="min-h-screen">
                <main className="pt-16 pb-16">
                    <div className="max-w-md mx-auto px-4 text-center">
                        <div className="text-6xl mb-4">☁️</div>
                        <h1 className="text-2xl font-bold mb-4 font-heading">Instance Not Found</h1>
                        <Link href="/dashboard"><Button variant="primary">Back to Dashboard</Button></Link>
                    </div>
                </main>
            </div>
        );
    }

    const providerOptions = [
        { value: 'anthropic', label: 'Anthropic' },
        { value: 'openai', label: 'OpenAI' },
        { value: 'google', label: 'Google' },
        { value: 'openrouter', label: 'OpenRouter' },
        { value: 'zai', label: 'Z.AI (GLM)' },
    ];

    const defaultModels: Record<string, string> = {
        anthropic: 'claude-sonnet-4-20250514',
        openai: 'gpt-4o',
        google: 'gemini-2.5-flash',
        openrouter: 'anthropic/claude-sonnet-4-20250514',
        zai: 'glm-4.7',
    };

    const hasTelegram = !!instance.telegram_token_masked;
    const displayStatus = optimisticStatus || instance.status;
    const isRunning = displayStatus === 'running';
    const TRANSITIONAL_STATES = ['pending', 'provisioning', 'building', 'stopping', 'starting', 'restarting', 'deleting'];
    const isTransitional = TRANSITIONAL_STATES.includes(displayStatus);
    const isInitializing = displayStatus === 'running' && instance.provisioned_at &&
        (Date.now() - new Date(instance.provisioned_at).getTime()) < 90_000;

    return (
        <div className="min-h-screen">
            {/* ═══ Instance Navigation Bar ═══ */}
            <header
                className="fixed top-0 left-0 right-0 z-50"
                style={{
                    background: 'var(--bg-gradient-to)',
                    borderBottom: '2px solid var(--border)',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
                }}
            >
                <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between h-16 gap-3">
                        {/* Left: Back + Instance Name */}
                        <div className="flex items-center gap-3 min-w-0">
                            <Link
                                href="/dashboard"
                                className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105 flex-shrink-0"
                                style={{
                                    background: 'var(--bg-card)',
                                    border: '2px solid var(--border)',
                                    borderRadius: 'var(--radius-sketch)',
                                    boxShadow: 'var(--shadow-sketch-sm)',
                                    fontFamily: 'var(--font-heading)',
                                    fontWeight: 600,
                                    fontSize: '0.9rem',
                                    color: 'var(--text-primary)',
                                }}
                            >
                                <span style={{ fontSize: '1rem' }}>←</span>
                                <span className="hidden sm:inline">Dashboard</span>
                            </Link>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <h1
                                        className="truncate"
                                        style={{
                                            fontFamily: 'var(--font-heading)',
                                            fontWeight: 700,
                                            fontSize: '1.2rem',
                                            color: 'var(--text-primary)',
                                        }}
                                    >
                                        {instance.name}
                                    </h1>
                                    <StatusBadge status={displayStatus} />
                                </div>
                            </div>
                        </div>

                        {/* Right: Action Buttons */}
                        <div className="flex items-center gap-2 flex-shrink-0">
                            {instance.status === 'running' && (
                                <>
                                    <button
                                        onClick={() => handleAction('restart')}
                                        disabled={actionLoading}
                                        className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                        style={{
                                            background: 'var(--bg-card)',
                                            border: '2px solid var(--border)',
                                            borderRadius: 'var(--radius-sketch)',
                                            boxShadow: 'var(--shadow-sketch-sm)',
                                            fontFamily: 'var(--font-heading)',
                                            fontWeight: 600,
                                            fontSize: '0.85rem',
                                            color: 'var(--text-primary)',
                                        }}
                                        title="Restart"
                                    >
                                        <span>🔄</span>
                                        <span className="hidden md:inline">Restart</span>
                                    </button>
                                    <button
                                        onClick={() => handleAction('stop')}
                                        disabled={actionLoading}
                                        className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                        style={{
                                            background: 'var(--bg-card)',
                                            border: '2px solid var(--border)',
                                            borderRadius: 'var(--radius-sketch)',
                                            boxShadow: 'var(--shadow-sketch-sm)',
                                            fontFamily: 'var(--font-heading)',
                                            fontWeight: 600,
                                            fontSize: '0.85rem',
                                            color: 'var(--text-primary)',
                                        }}
                                        title="Stop"
                                    >
                                        <span>⏸️</span>
                                        <span className="hidden md:inline">Stop</span>
                                    </button>
                                </>
                            )}
                            {instance.status === 'frozen' && (
                                <button
                                    onClick={() => handleAction('start')}
                                    disabled={actionLoading}
                                    className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                    style={{
                                        background: 'var(--primary)',
                                        color: '#fff',
                                        border: '2px solid var(--border)',
                                        borderRadius: 'var(--radius-sketch)',
                                        boxShadow: 'var(--shadow-sketch-sm)',
                                        fontFamily: 'var(--font-heading)',
                                        fontWeight: 600,
                                        fontSize: '0.85rem',
                                    }}
                                    title="Start"
                                >
                                    <span>▶️</span>
                                    <span className="hidden md:inline">Start</span>
                                </button>
                            )}
                            {instance.status === 'error' && (
                                <button
                                    onClick={() => handleAction('retry')}
                                    disabled={actionLoading}
                                    className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                    style={{
                                        background: 'var(--accent-light)',
                                        border: '2px solid var(--border)',
                                        borderRadius: 'var(--radius-sketch)',
                                        boxShadow: 'var(--shadow-sketch-sm)',
                                        fontFamily: 'var(--font-heading)',
                                        fontWeight: 600,
                                        fontSize: '0.85rem',
                                        color: 'var(--text-primary)',
                                    }}
                                    title="Retry"
                                >
                                    <span>🔄</span>
                                    <span className="hidden md:inline">Retry</span>
                                </button>
                            )}
                            <button
                                onClick={() => handleAction('delete')}
                                disabled={actionLoading}
                                className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                style={{
                                    background: deleteConfirm ? 'var(--error)' : 'var(--error-bg)',
                                    color: deleteConfirm ? '#fff' : 'var(--error)',
                                    border: '2px solid var(--border)',
                                    borderRadius: 'var(--radius-sketch)',
                                    boxShadow: 'var(--shadow-sketch-sm)',
                                    fontFamily: 'var(--font-heading)',
                                    fontWeight: 600,
                                    fontSize: '0.85rem',
                                }}
                                title={deleteConfirm ? 'Click again to confirm' : 'Delete'}
                            >
                                <span>🗑️</span>
                                <span className="hidden md:inline">{deleteConfirm ? '⚠️ Sure?' : 'Delete'}</span>
                            </button>
                        </div>
                    </div>
                </nav>
            </header>

            <main className="pt-24 pb-16">
                <div className="max-w-4xl mx-auto px-4">
                    {/* ═══ Instance Info Card ═══ */}
                    <Card variant="double" padding="md" className="mb-6">
                        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--text-muted)]">
                            <span>📦 {instance.image_type || 'openclaw'}</span>
                            {podStatus && <span>🩺 Pod: {podStatus}</span>}
                            <span>🕐 {new Date(instance.created_at).toLocaleString()}</span>
                            {instance.provisioned_at && <span>✅ Provisioned {new Date(instance.provisioned_at).toLocaleString()}</span>}
                        </div>
                        {isTransitional && (
                            <div
                                className="mt-3 flex items-center gap-2 text-sm animate-pulse"
                                style={{ color: 'var(--primary)' }}
                            >
                                <Spinner size="sm" />
                                <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 600 }}>
                                    {displayStatus === 'pending' && 'Queued, waiting to provision…'}
                                    {displayStatus === 'provisioning' && 'Provisioning your instance, this takes ~30s…'}
                                    {displayStatus === 'building' && 'Building environment…'}
                                    {displayStatus === 'starting' && 'Starting up…'}
                                    {displayStatus === 'stopping' && 'Stopping…'}
                                    {displayStatus === 'restarting' && 'Restarting, hang tight…'}
                                    {displayStatus === 'deleting' && 'Deleting instance…'}
                                </span>
                            </div>
                        )}
                        {isInitializing && (
                            <div
                                className="mt-3 flex items-center gap-2 text-sm"
                                style={{
                                    background: 'var(--primary-light)',
                                    border: '1.5px solid var(--primary)',
                                    borderRadius: 'var(--radius-sketch)',
                                    padding: '0.5rem 0.75rem',
                                    color: 'var(--primary)',
                                }}
                            >
                                <Spinner size="sm" />
                                <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 600 }}>
                                    Bot is starting up — may take 1–2 minutes to respond on Telegram.
                                </span>
                            </div>
                        )}
                    </Card>

                    {/* ═══ Telegram Access ═══ */}
                    {instance.telegram_bot_username && (
                        <Card variant="blue" padding="md" className="mb-6">
                            <h2 className="font-bold mb-3 font-heading">📱 Telegram Bot</h2>
                            <div className="flex items-center gap-2">
                                <span className="text-sm text-[var(--text-muted)]">Chat with your bot:</span>
                                <a href={`https://t.me/${instance.telegram_bot_username}`} target="_blank" rel="noopener" className="text-[var(--primary)] hover:underline font-semibold">
                                    @{instance.telegram_bot_username}
                                </a>
                            </div>
                        </Card>
                    )}

                    {/* ═══ AI Provider ═══ */}
                    <Card padding="md" className="mb-6">
                        <h2 className="font-bold mb-4 font-heading">🧠 AI Provider</h2>

                        {/* Current provider status badge */}
                        {instance.api_key_info && (
                            <div
                                className="flex items-center gap-2 mb-5 px-3.5 py-2.5 rounded-xl text-sm"
                                style={{ background: 'var(--primary-light)', border: '1.5px solid var(--primary)' }}
                            >
                                <span className="font-semibold" style={{ fontFamily: 'var(--font-heading)' }}>Current:</span>
                                <span className="capitalize">{instance.api_key_info.provider}</span>
                                <span className="text-[var(--text-muted)]">&middot;</span>
                                <span className="font-mono text-xs">{instance.api_key_info.keyMasked}</span>
                                {config?.model && (
                                    <>
                                        <span className="text-[var(--text-muted)]">&middot;</span>
                                        <span className="font-mono text-xs">{config.model}</span>
                                    </>
                                )}
                            </div>
                        )}
                        {!instance.api_key_info && (
                            <div
                                className="flex items-center gap-2 mb-5 px-3.5 py-2.5 rounded-xl text-sm"
                                style={{ background: 'var(--warning-bg)', border: '1.5px dashed var(--warning)' }}
                            >
                                No API key configured. Set one below to enable AI responses.
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Select label="Provider" options={providerOptions} value={editProvider} onChange={(e) => setEditProvider(e.target.value)} />
                            <Input
                                label="API Key"
                                value={editApiKey}
                                onChange={(e) => setEditApiKey(e.target.value)}
                                type="password"
                                placeholder={instance.api_key_info ? 'Enter new key to update...' : 'sk-...'}
                            />
                        </div>
                        <div className="mt-4">
                            <Input
                                label="Model"
                                value={editModel}
                                onChange={(e) => setEditModel(e.target.value)}
                                placeholder={defaultModels[editProvider] || `${editProvider}/model-name`}
                                hint={`Default: ${editProvider}/${defaultModels[editProvider] || 'auto'}. Leave empty to use default.`}
                            />
                        </div>
                        <Button variant="primary" size="sm" onClick={handleSaveProviderSettings} disabled={providerSaving || !isRunning} className="mt-4">
                            {providerSaving ? 'Saving...' : 'Save Provider Settings'}
                        </Button>
                    </Card>

                    {/* ═══ Main 2-Column Grid ═══ */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                        {/* ── Instance Settings ── */}
                        <Card padding="md">
                            <h2 className="font-bold mb-4 font-heading">⚙️ Instance Settings</h2>
                            <div className="space-y-4">
                                <div>
                                    <Input label="Instance Name" value={editName} onChange={(e) => setEditName(e.target.value)} />
                                    <Button variant="outline" size="sm" onClick={handleSaveName} className="mt-2">Save Name</Button>
                                </div>
                            </div>
                        </Card>

                        {/* ── Agent Configuration ── */}
                        <Card padding="md">
                            <h2 className="font-bold mb-4 font-heading">🤖 Agent Configuration</h2>
                            <div className="space-y-4">
                                <Input
                                    label="Allowed Telegram User IDs"
                                    value={editTelegramUsers}
                                    onChange={(e) => setEditTelegramUsers(e.target.value)}
                                    placeholder="123456789, 987654321"
                                    hint="Comma-separated list"
                                />
                                {(instance.image_type || 'openclaw') === 'openclaw' && (
                                    <div className="space-y-1.5">
                                        <label className="block text-sm font-semibold" style={{ fontFamily: 'var(--font-heading)' }}>System Prompt</label>
                                        <textarea
                                            className="w-full px-4 py-3 rounded-xl bg-white border-2 border-[var(--border-sketch)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 transition-all duration-200 min-h-[100px] resize-y"
                                            value={editSystemPrompt}
                                            onChange={(e) => setEditSystemPrompt(e.target.value)}
                                            placeholder="Custom system prompt..."
                                        />
                                    </div>
                                )}
                                <Button variant="primary" size="sm" onClick={handleSaveConfig}>Save & Apply</Button>
                            </div>
                        </Card>
                    </div>

                    {/* ═══ Messaging & Integrations ═══ */}
                    <Card padding="none" className="mb-6">
                        <button
                            onClick={() => setShowIntegrations(!showIntegrations)}
                            className="w-full flex items-center justify-between p-6 md:p-8 cursor-pointer hover:bg-[var(--bg-card-alt)] transition-colors rounded-t-[3px]"
                        >
                            <h2 className="font-bold font-heading text-left">📡 Messaging & Integrations</h2>
                            <span
                                className="text-[var(--text-muted)] text-lg transition-transform duration-200"
                                style={{ transform: showIntegrations ? 'rotate(180deg)' : 'rotate(0)' }}
                            >
                                ▾
                            </span>
                        </button>

                        {showIntegrations && (
                            <div className="px-6 md:px-8 pb-6 md:pb-8 pt-0">
                                <p className="text-sm text-[var(--text-muted)] mb-5">
                                    Connect messaging channels to interact with your instance beyond the web UI.
                                </p>

                                <div
                                    className="rounded-xl p-5 flex flex-col"
                                    style={{
                                        background: hasTelegram ? 'var(--primary-light)' : 'var(--bg-card)',
                                        border: `2px solid ${hasTelegram ? 'var(--primary)' : 'var(--border-light)'}`,
                                    }}
                                >
                                    <div className="flex items-center justify-between mb-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xl">✈️</span>
                                            <span className="font-semibold text-sm" style={{ fontFamily: 'var(--font-heading)' }}>Telegram</span>
                                        </div>
                                        <span
                                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                                            style={{
                                                background: hasTelegram ? 'var(--green-light)' : 'var(--bg-card-alt)',
                                                color: hasTelegram ? '#276749' : 'var(--text-muted)',
                                                border: `1px solid ${hasTelegram ? 'var(--green)' : 'var(--border-light)'}`,
                                            }}
                                        >
                                            {hasTelegram ? 'Connected' : 'Not set'}
                                        </span>
                                    </div>

                                    {hasTelegram && (
                                        <p className="text-xs text-[var(--text-muted)] mb-3">
                                            Token: {instance.telegram_token_masked}
                                        </p>
                                    )}

                                    <div className="mt-auto space-y-2">
                                        <Input
                                            placeholder={hasTelegram ? 'New token to update...' : '123456:ABC-DEF...'}
                                            value={editTelegram}
                                            onChange={(e) => setEditTelegram(e.target.value)}
                                            hint="Get from @BotFather"
                                        />
                                        <Button
                                            variant={hasTelegram ? 'outline' : 'primary'}
                                            size="sm"
                                            onClick={handleSaveTelegram}
                                            disabled={!editTelegram || !isRunning}
                                            className="w-full"
                                        >
                                            {hasTelegram ? 'Update Token' : 'Connect Telegram'}
                                        </Button>
                                    </div>
                                </div>

                                {/* Pairing Approval */}
                                <div
                                    className="rounded-xl p-5 flex flex-col mt-4"
                                    style={{
                                        background: 'var(--bg-card)',
                                        border: '2px solid var(--border-sketch)',
                                    }}
                                >
                                    <div className="flex items-center gap-2 mb-3">
                                        <span className="text-xl">🔗</span>
                                        <span className="font-semibold text-sm" style={{ fontFamily: 'var(--font-heading)' }}>Approve Pairing</span>
                                    </div>
                                    <p className="text-xs text-[var(--text-muted)] mb-3">
                                        If someone got &ldquo;access not configured&rdquo;, paste their pairing code here.
                                    </p>
                                    <Input
                                        placeholder="e.g. XCWBF87N"
                                        value={editPairingCode}
                                        onChange={(e) => setEditPairingCode(e.target.value.toUpperCase())}
                                        hint="Found in the bot's response message"
                                    />
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        onClick={handleApprovePairing}
                                        disabled={!editPairingCode || editPairingCode.length < 6 || !isRunning}
                                        className="w-full mt-2"
                                    >
                                        Approve Pairing
                                    </Button>
                                </div>

                                {!isRunning && (
                                    <div
                                        className="mt-4 p-3 rounded-xl text-xs text-center"
                                        style={{ background: 'var(--warning-bg)', border: '1.5px dashed var(--warning)' }}
                                    >
                                        Instance must be running to configure integrations.
                                    </div>
                                )}
                            </div>
                        )}
                    </Card>

                    {/* ═══ Job History (Collapsible) ═══ */}
                    <Card padding="none">
                        <button
                            onClick={() => {
                                const next = !showJobs;
                                setShowJobs(next);
                                if (next && !jobsLoaded) loadJobs();
                            }}
                            className="w-full flex items-center justify-between p-6 md:p-8 cursor-pointer hover:bg-[var(--bg-card-alt)] transition-colors rounded-t-[3px]"
                        >
                            <h2 className="font-bold font-heading text-left">📋 Provisioning History</h2>
                            <div className="flex items-center gap-2">
                                {jobs.length > 0 && (
                                    <span className="text-xs text-[var(--text-muted)]">{jobs.length} jobs</span>
                                )}
                                <span
                                    className="text-[var(--text-muted)] text-lg transition-transform duration-200"
                                    style={{ transform: showJobs ? 'rotate(180deg)' : 'rotate(0)' }}
                                >
                                    ▾
                                </span>
                            </div>
                        </button>

                        {showJobs && (
                            <div className="px-6 md:px-8 pb-6 md:pb-8 pt-0">
                                {jobs.length === 0 ? (
                                    <p className="text-[var(--text-muted)] text-sm">No job history</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr style={{ borderBottom: '2px dashed var(--border-sketch)' }}>
                                                    <th className="text-left py-2 pr-4 font-semibold">Type</th>
                                                    <th className="text-left py-2 pr-4 font-semibold">Status</th>
                                                    <th className="text-left py-2 pr-4 font-semibold">Error</th>
                                                    <th className="text-left py-2 font-semibold">Date</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {jobs.map((job) => (
                                                    <tr key={job.id} style={{ borderBottom: '1px dashed var(--border-sketch)' }}>
                                                        <td className="py-2 pr-4">{job.type}</td>
                                                        <td className="py-2 pr-4"><StatusBadge status={job.status} /></td>
                                                        <td className="py-2 pr-4 text-red-500 max-w-[200px] truncate">{job.error_message || '—'}</td>
                                                        <td className="py-2 text-[var(--text-muted)]">{new Date(job.created_at).toLocaleString()}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}
                    </Card>
                </div>
            </main>
        </div>
    );
}
