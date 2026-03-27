'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/Spinner';
import CreateInstanceModal from '@/components/features/CreateInstanceModal';
import { auth, instances, credits as creditsApi } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

export default function Dashboard() {
    const { toast } = useToast();
    const [isLoading, setIsLoading] = useState(true);
    const [user, setUser] = useState<any>(null);
    const [instanceList, setInstanceList] = useState<any[]>([]);
    const [creditInfo, setCreditInfo] = useState<any>(null);
    const [showCreate, setShowCreate] = useState(false);
    const [actionLoading, setActionLoading] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        try {
            const [userData, instanceData, creditData] = await Promise.all([
                auth.me(),
                instances.list(),
                creditsApi.balance(),
            ]);
            setUser(userData.user);
            setInstanceList(instanceData.instances);
            setCreditInfo(creditData);
        } catch {
            setUser(null);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => { loadData(); }, [loadData]);

    // Auto-refresh every 10s
    useEffect(() => {
        if (!user) return;
        const interval = setInterval(loadData, 10000);
        return () => clearInterval(interval);
    }, [user, loadData]);

    const handleAction = async (id: string, action: string) => {
        setActionLoading(id);
        try {
            switch (action) {
                case 'stop': await instances.stop(id); toast('Instance stopping...'); break;
                case 'start': await instances.start(id); toast('Instance starting...'); break;
                case 'restart': await instances.restart(id); toast('Instance restarting...'); break;
                case 'retry': await instances.retry(id); toast('Retrying provisioning...'); break;
                case 'delete':
                    if (confirm('Are you sure you want to delete this instance?')) {
                        await instances.delete(id);
                        toast('Instance deleting...');
                    }
                    break;
            }
            setTimeout(loadData, 1000);
        } catch (err: any) {
            toast(err.message || 'Action failed', 'error');
        } finally {
            setActionLoading(null);
        }
    };

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-center">
                    <div className="text-6xl mb-4 animate-bounce">🐹</div>
                    <p className="text-[var(--text-secondary)]">Loading your dashboard...</p>
                </div>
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
                            <p className="text-[var(--text-secondary)] mb-8">
                                Please sign in to access your dashboard.
                            </p>
                            <Link href="/login">
                                <Button variant="primary" size="lg" className="w-full">Sign In</Button>
                            </Link>
                        </Card>
                    </div>
                </main>
                <Footer />
            </div>
        );
    }

    const runningCount = instanceList.filter(i => i.status === 'running').length;

    return (
        <div className="min-h-screen">
            <Header />
            <main className="pt-24 pb-16">
                <div className="max-w-6xl mx-auto px-4">
                    {/* Welcome */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
                        <div>
                            <h1 className="text-3xl font-bold">
                                Welcome back{user.name ? `, ${user.name.split(' ')[0]}` : ''}! 🐹
                            </h1>
                            <p className="text-[var(--text-secondary)]">Manage your cloud instances</p>
                        </div>
                        <Button variant="primary" onClick={() => setShowCreate(true)}>
                            + New Instance
                        </Button>
                    </div>

                    {/* Stats */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
                        <Card padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center text-2xl">📊</div>
                                <div>
                                    <div className="text-2xl font-bold">{runningCount}</div>
                                    <div className="text-sm text-[var(--text-muted)]">Running</div>
                                </div>
                            </div>
                        </Card>
                        <Card padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center text-2xl">💰</div>
                                <div>
                                    <div className="text-2xl font-bold">${creditInfo?.credits?.toFixed(2) || '0.00'}</div>
                                    <div className="text-sm text-[var(--text-muted)]">Credits</div>
                                </div>
                            </div>
                        </Card>
                        <Card padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-2xl bg-sky-100 flex items-center justify-center text-2xl">⏱️</div>
                                <div>
                                    <div className="text-2xl font-bold">{creditInfo?.estimatedHoursRemaining ? Math.floor(creditInfo.estimatedHoursRemaining) + 'h' : '∞'}</div>
                                    <div className="text-sm text-[var(--text-muted)]">Est. Remaining</div>
                                </div>
                            </div>
                        </Card>
                    </div>

                    {/* Instance List */}
                    {instanceList.length === 0 ? (
                        <Card className="text-center" padding="lg">
                            <div className="text-6xl mb-4">🐹</div>
                            <h3 className="text-xl font-semibold mb-2">No instances yet</h3>
                            <p className="text-[var(--text-secondary)] mb-6">Create your first cloud instance to get started!</p>
                            <Button variant="accent" onClick={() => setShowCreate(true)}>Create Instance</Button>
                        </Card>
                    ) : (
                        <div className="space-y-4">
                            <h2 className="text-xl font-bold">Your Instances</h2>
                            {instanceList.map((inst) => (
                                <Card key={inst.id} variant="hover" padding="sm">
                                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                        {/* Info */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-3 mb-1">
                                                <Link href={`/dashboard/${inst.id}`} className="text-lg font-semibold hover:text-[var(--primary)] truncate">
                                                    {inst.name}
                                                </Link>
                                                <StatusBadge status={inst.status} />
                                            </div>
                                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--text-muted)]">
                                                <span>📦 {inst.image_type || 'openclaw'}</span>
                                                {inst.public_url && (
                                                    <a href={`${inst.public_url}${inst.gateway_token ? `?token=${inst.gateway_token}` : ''}`} target="_blank" rel="noopener" className="text-[var(--primary)] hover:underline truncate max-w-[200px]">
                                                        🔗 {inst.public_url.replace(/^https?:\/\//, '')}
                                                    </a>
                                                )}
                                                {inst.telegram_bot_username && (
                                                    <a href={`https://t.me/${inst.telegram_bot_username}`} target="_blank" rel="noopener" className="text-[var(--primary)] hover:underline">
                                                        🤖 @{inst.telegram_bot_username}
                                                    </a>
                                                )}
                                                <span>🕐 {new Date(inst.created_at).toLocaleDateString()}</span>
                                            </div>
                                        </div>

                                        {/* Actions */}
                                        <div className="flex items-center gap-2 flex-shrink-0">
                                            {inst.public_url && inst.status === 'running' && (
                                                <a href={`${inst.public_url}${inst.gateway_token ? `?token=${inst.gateway_token}` : ''}`} target="_blank" rel="noopener">
                                                    <Button variant="primary" size="sm">Open</Button>
                                                </a>
                                            )}
                                            {inst.status === 'running' && (
                                                <>
                                                    <Button variant="secondary" size="sm" onClick={() => handleAction(inst.id, 'restart')} disabled={actionLoading === inst.id}>
                                                        🔄
                                                    </Button>
                                                    <Button variant="secondary" size="sm" onClick={() => handleAction(inst.id, 'stop')} disabled={actionLoading === inst.id}>
                                                        ⏸️
                                                    </Button>
                                                </>
                                            )}
                                            {inst.status === 'frozen' && (
                                                <Button variant="primary" size="sm" onClick={() => handleAction(inst.id, 'start')} disabled={actionLoading === inst.id}>
                                                    ▶️ Start
                                                </Button>
                                            )}
                                            {inst.status === 'error' && (
                                                <Button variant="accent" size="sm" onClick={() => handleAction(inst.id, 'retry')} disabled={actionLoading === inst.id}>
                                                    🔄 Retry
                                                </Button>
                                            )}
                                            <Link href={`/dashboard/${inst.id}`}>
                                                <Button variant="secondary" size="sm">⚙️</Button>
                                            </Link>
                                            <Button variant="secondary" size="sm" onClick={() => handleAction(inst.id, 'delete')} disabled={actionLoading === inst.id}>
                                                🗑️
                                            </Button>
                                        </div>
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}

                    {/* Credits link */}
                    <div className="mt-8 text-center">
                        <Link href="/dashboard/credits" className="text-[var(--primary)] hover:underline text-sm">
                            View credit history & transactions →
                        </Link>
                    </div>
                </div>
            </main>
            <Footer />

            <CreateInstanceModal
                isOpen={showCreate}
                onClose={() => setShowCreate(false)}
                onCreated={loadData}
            />
        </div>
    );
}
