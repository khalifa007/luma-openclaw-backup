'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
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

    // Edit states
    const [editName, setEditName] = useState('');
    const [editTelegram, setEditTelegram] = useState('');
    const [editApiKey, setEditApiKey] = useState('');
    const [editProvider, setEditProvider] = useState('anthropic');
    const [editModel, setEditModel] = useState('');
    const [editTelegramUsers, setEditTelegramUsers] = useState('');
    const [editSystemPrompt, setEditSystemPrompt] = useState('');

    const loadData = useCallback(async () => {
        try {
            const [userData, instData, jobsData, configData] = await Promise.all([
                auth.me(),
                instances.get(id),
                instances.jobs(id),
                instances.getConfig(id),
            ]);
            setUser(userData.user);
            setInstance(instData.instance);
            setJobs(jobsData.jobs);
            setConfig(configData.config);
            setEditName(instData.instance.name || '');
            setEditModel(configData.config?.model || '');
            setEditTelegramUsers((configData.config?.telegramUserIds || []).join(', '));
            setEditSystemPrompt(configData.config?.systemPrompt || '');

            // Load pod status if running
            if (instData.instance.status === 'running' && instData.instance.namespace) {
                const podData = await instances.podStatus(id);
                setPodStatus(podData.podStatus);
            }
        } catch {
            setInstance(null);
        } finally {
            setIsLoading(false);
        }
    }, [id]);

    useEffect(() => { loadData(); }, [loadData]);

    useEffect(() => {
        if (!user) return;
        const interval = setInterval(loadData, 15000);
        return () => clearInterval(interval);
    }, [user, loadData]);

    const handleAction = async (action: string) => {
        setActionLoading(true);
        try {
            switch (action) {
                case 'stop': await instances.stop(id); toast('Stopping...'); break;
                case 'start': await instances.start(id); toast('Starting...'); break;
                case 'restart': await instances.restart(id); toast('Restarting...'); break;
                case 'retry': await instances.retry(id); toast('Retrying...'); break;
                case 'delete':
                    if (confirm('This will permanently delete this instance. Are you sure?')) {
                        await instances.delete(id);
                        toast('Deleting...');
                        window.location.href = '/dashboard';
                        return;
                    }
                    break;
            }
            setTimeout(loadData, 2000);
        } catch (err: any) {
            toast(err.message, 'error');
        } finally {
            setActionLoading(false);
        }
    };

    const handleSaveName = async () => {
        try {
            await instances.updateName(id, editName);
            toast('Name updated!');
            loadData();
        } catch (err: any) { toast(err.message, 'error'); }
    };

    const handleSaveTelegram = async () => {
        try {
            await instances.updateTelegramToken(id, editTelegram);
            toast('Telegram token updated!');
            setEditTelegram('');
            loadData();
        } catch (err: any) { toast(err.message, 'error'); }
    };

    const handleSaveApiKey = async () => {
        try {
            await instances.updateApiKey(id, editProvider, editApiKey);
            toast('API key updated!');
            setEditApiKey('');
            loadData();
        } catch (err: any) { toast(err.message, 'error'); }
    };

    const handleToggleWebUI = async () => {
        try {
            await instances.toggleWebUI(id, !instance.webui_locked);
            toast(instance.webui_locked ? 'WebUI unlocked!' : 'WebUI locked!');
            loadData();
        } catch (err: any) { toast(err.message, 'error'); }
    };

    const handleSaveConfig = async () => {
        try {
            const userIds = editTelegramUsers.split(',').map((s: string) => s.trim()).filter(Boolean);
            await instances.updateConfig(id, {
                model: editModel || null,
                systemPrompt: editSystemPrompt || null,
                telegramUserIds: userIds.length > 0 ? userIds : undefined,
            });
            toast('Configuration updated! Restarting...');
            loadData();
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
                <Header />
                <main className="pt-24 pb-16">
                    <div className="max-w-md mx-auto px-4">
                        <Card className="text-center" padding="lg">
                            <div className="text-6xl mb-6">🔐</div>
                            <h1 className="text-2xl font-bold mb-4">Sign In Required</h1>
                            <Link href="/login"><Button variant="primary" size="lg" className="w-full">Sign In</Button></Link>
                        </Card>
                    </div>
                </main>
                <Footer />
            </div>
        );
    }

    if (!instance) {
        return (
            <div className="min-h-screen">
                <Header />
                <main className="pt-24 pb-16">
                    <div className="max-w-md mx-auto px-4 text-center">
                        <div className="text-6xl mb-4">😿</div>
                        <h1 className="text-2xl font-bold mb-4">Instance Not Found</h1>
                        <Link href="/dashboard"><Button variant="primary">Back to Dashboard</Button></Link>
                    </div>
                </main>
                <Footer />
            </div>
        );
    }

    const providerOptions = [
        { value: 'anthropic', label: 'Anthropic' },
        { value: 'openai', label: 'OpenAI' },
        { value: 'google', label: 'Google' },
        { value: 'openrouter', label: 'OpenRouter' },
        { value: 'z.ai', label: 'Z.AI (GLM)' },
    ];

    const defaultModels: Record<string, string> = {
        anthropic: 'claude-sonnet-4-20250514',
        openai: 'gpt-4o',
        google: 'gemini-2.5-flash',
        openrouter: 'anthropic/claude-sonnet-4-20250514',
        'z.ai': 'glm-4.7',
    };

    return (
        <div className="min-h-screen">
            <Header />
            <main className="pt-24 pb-16">
                <div className="max-w-4xl mx-auto px-4">
                    {/* Breadcrumb */}
                    <div className="mb-6 flex items-center gap-2 text-sm text-[var(--text-muted)]">
                        <Link href="/dashboard" className="hover:text-[var(--primary)]">Dashboard</Link>
                        <span>/</span>
                        <span className="text-[var(--text-primary)]">{instance.name}</span>
                    </div>

                    {/* Instance Header */}
                    <Card padding="md" className="mb-6">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                            <div>
                                <div className="flex items-center gap-3 mb-2">
                                    <h1 className="text-2xl font-bold">{instance.name}</h1>
                                    <StatusBadge status={instance.status} />
                                </div>
                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--text-muted)]">
                                    <span>📦 {instance.image_type || 'openclaw'}</span>
                                    {podStatus && <span>🩺 Pod: {podStatus}</span>}
                                    <span>🕐 Created {new Date(instance.created_at).toLocaleString()}</span>
                                    {instance.provisioned_at && <span>✅ Provisioned {new Date(instance.provisioned_at).toLocaleString()}</span>}
                                </div>
                            </div>
                            <div className="flex gap-2">
                                {instance.status === 'running' && (
                                    <>
                                        <Button size="sm" variant="secondary" onClick={() => handleAction('restart')} disabled={actionLoading}>🔄 Restart</Button>
                                        <Button size="sm" variant="secondary" onClick={() => handleAction('stop')} disabled={actionLoading}>⏸️ Stop</Button>
                                    </>
                                )}
                                {instance.status === 'frozen' && (
                                    <Button size="sm" variant="primary" onClick={() => handleAction('start')} disabled={actionLoading}>▶️ Start</Button>
                                )}
                                {instance.status === 'error' && (
                                    <Button size="sm" variant="accent" onClick={() => handleAction('retry')} disabled={actionLoading}>🔄 Retry</Button>
                                )}
                                <Button size="sm" variant="secondary" onClick={() => handleAction('delete')} disabled={actionLoading}>🗑️ Delete</Button>
                            </div>
                        </div>
                    </Card>

                    {/* Links */}
                    {(instance.public_url || instance.telegram_bot_username) && (
                        <Card padding="md" className="mb-6">
                            <h2 className="font-bold mb-3">🔗 Access Links</h2>
                            <div className="space-y-2">
                                {instance.public_url && (
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm text-[var(--text-muted)]">Web UI:</span>
                                        <a href={`${instance.public_url}${instance.gateway_token ? `?token=${instance.gateway_token}` : ''}`} target="_blank" rel="noopener" className="text-[var(--primary)] hover:underline break-all">
                                            {instance.public_url}
                                        </a>
                                        {instance.gateway_token && (
                                            <button
                                                onClick={() => { navigator.clipboard.writeText(`${instance.public_url}?token=${instance.gateway_token}`); toast('URL copied!'); }}
                                                className="text-xs bg-[var(--primary-light)] px-2 py-1 rounded-full hover:bg-[var(--primary)] hover:text-white transition-colors cursor-pointer"
                                            >
                                                📋 Copy Full URL
                                            </button>
                                        )}
                                    </div>
                                )}
                                {instance.telegram_bot_username && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm text-[var(--text-muted)]">Telegram:</span>
                                        <a href={`https://t.me/${instance.telegram_bot_username}`} target="_blank" rel="noopener" className="text-[var(--primary)] hover:underline">
                                            @{instance.telegram_bot_username}
                                        </a>
                                    </div>
                                )}
                            </div>
                        </Card>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                        {/* Settings */}
                        <Card padding="md">
                            <h2 className="font-bold mb-4">⚙️ Settings</h2>
                            <div className="space-y-4">
                                <div>
                                    <Input label="Instance Name" value={editName} onChange={(e) => setEditName(e.target.value)} />
                                    <Button variant="secondary" size="sm" onClick={handleSaveName} className="mt-2">Save Name</Button>
                                </div>

                                <div>
                                    <Input
                                        label="Update Telegram Token"
                                        value={editTelegram}
                                        onChange={(e) => setEditTelegram(e.target.value)}
                                        placeholder="New token..."
                                        hint={instance.telegram_token_masked ? `Current: ${instance.telegram_token_masked}` : 'Not set'}
                                    />
                                    <Button variant="secondary" size="sm" onClick={handleSaveTelegram} className="mt-2" disabled={!editTelegram}>Update Token</Button>
                                </div>

                                <div>
                                    <Select label="Provider" options={providerOptions} value={editProvider} onChange={(e) => setEditProvider(e.target.value)} />
                                    <Input
                                        label="Update API Key"
                                        value={editApiKey}
                                        onChange={(e) => setEditApiKey(e.target.value)}
                                        type="password"
                                        placeholder="New API key..."
                                        hint={instance.api_key_info ? `Current: ${instance.api_key_info.provider} ${instance.api_key_info.keyMasked}` : 'Not set'}
                                    />
                                    <Button variant="secondary" size="sm" onClick={handleSaveApiKey} className="mt-2" disabled={!editApiKey}>Update Key</Button>
                                </div>

                                {instance.status === 'running' && (
                                    <div className="pt-2 border-t border-[var(--border)]">
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <div className="font-semibold text-sm">WebUI Lock</div>
                                                <div className="text-xs text-[var(--text-muted)]">{instance.webui_locked ? 'Gate page is active' : 'Accessible via token URL'}</div>
                                            </div>
                                            <Button variant={instance.webui_locked ? 'accent' : 'secondary'} size="sm" onClick={handleToggleWebUI}>
                                                {instance.webui_locked ? '🔒 Locked' : '🔓 Unlocked'}
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </Card>

                        {/* Configuration */}
                        <Card padding="md">
                            <h2 className="font-bold mb-4">🤖 Configuration</h2>
                            <div className="space-y-4">
                                <Input
                                    label="Model Override"
                                    value={editModel}
                                    onChange={(e) => setEditModel(e.target.value)}
                                    placeholder={defaultModels[editProvider] || 'model-name'}
                                    hint={`Default: ${editProvider}/${defaultModels[editProvider] || 'auto'}. Leave empty to use default.`}
                                />
                                <Input
                                    label="Allowed Telegram User IDs"
                                    value={editTelegramUsers}
                                    onChange={(e) => setEditTelegramUsers(e.target.value)}
                                    placeholder="123456789, 987654321"
                                    hint="Comma-separated list"
                                />
                                <div className="space-y-1.5">
                                    <label className="block text-sm font-semibold text-[var(--text-primary)]">System Prompt</label>
                                    <textarea
                                        className="w-full px-4 py-3 rounded-2xl bg-white border-2 border-[var(--border)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 transition-all duration-200 min-h-[100px] resize-y"
                                        value={editSystemPrompt}
                                        onChange={(e) => setEditSystemPrompt(e.target.value)}
                                        placeholder="Custom system prompt..."
                                    />
                                </div>
                                <Button variant="primary" size="sm" onClick={handleSaveConfig}>Save & Apply</Button>
                            </div>
                        </Card>
                    </div>

                    {/* Job History */}
                    <Card padding="md">
                        <h2 className="font-bold mb-4">📋 Provisioning History</h2>
                        {jobs.length === 0 ? (
                            <p className="text-[var(--text-muted)] text-sm">No job history</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="border-b border-[var(--border)]">
                                            <th className="text-left py-2 pr-4">Type</th>
                                            <th className="text-left py-2 pr-4">Status</th>
                                            <th className="text-left py-2 pr-4">Error</th>
                                            <th className="text-left py-2">Date</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {jobs.map((job) => (
                                            <tr key={job.id} className="border-b border-[var(--border)]/50">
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
                    </Card>
                </div>
            </main>
            <Footer />
        </div>
    );
}
