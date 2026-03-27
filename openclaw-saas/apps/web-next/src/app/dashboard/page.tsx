'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import CreateInstanceModal from '@/components/features/CreateInstanceModal';
import DashboardHeader from '@/components/layout/DashboardHeader';
import { auth, instances, credits as creditsApi } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

const TRANSITIONAL_STATES = ['pending', 'provisioning', 'building', 'deleting', 'stopping', 'starting', 'restarting'];

export default function Dashboard() {
    const { toast } = useToast();
    const [isLoading, setIsLoading] = useState(true);
    const [user, setUser] = useState<any>(null);
    const [instanceList, setInstanceList] = useState<any[]>([]);
    const [creditInfo, setCreditInfo] = useState<any>(null);
    const [showCreate, setShowCreate] = useState(false);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
    const [optimisticStatuses, setOptimisticStatuses] = useState<Record<string, string>>({});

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
            setOptimisticStatuses({});
        } catch {
            setUser(null);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => { loadData(); }, [loadData]);

    // Smart polling: fast (3s) when any instance is transitional, slow (30s) otherwise
    useEffect(() => {
        if (!user) return;
        const hasTransitional = instanceList.some(i =>
            TRANSITIONAL_STATES.includes(optimisticStatuses[i.id] || i.status)
        );
        const delay = hasTransitional ? 3000 : 30000;
        const interval = setInterval(loadData, delay);
        return () => clearInterval(interval);
    }, [user, instanceList, optimisticStatuses, loadData]);

    const handleAction = async (id: string, action: string) => {
        // 2-click confirm for delete — first click arms, second fires
        if (action === 'delete') {
            if (deleteConfirm !== id) {
                setDeleteConfirm(id);
                setTimeout(() => setDeleteConfirm(prev => prev === id ? null : prev), 3000);
                return;
            }
            setDeleteConfirm(null);
        }

        // Optimistic status
        const optimisticMap: Record<string, string> = {
            stop: 'stopping',
            start: 'starting',
            restart: 'restarting',
            delete: 'deleting',
            retry: 'pending',
        };
        if (optimisticMap[action]) {
            setOptimisticStatuses(prev => ({ ...prev, [id]: optimisticMap[action] }));
        }

        setActionLoading(id);
        try {
            switch (action) {
                case 'stop': await instances.stop(id); toast('Instance stopping...'); break;
                case 'start': await instances.start(id); toast('Instance starting...'); break;
                case 'restart': await instances.restart(id); toast('Instance restarting...'); break;
                case 'retry': await instances.retry(id); toast('Retrying provisioning...'); break;
                case 'delete': await instances.delete(id); toast('Instance deleting...'); break;
            }
            setTimeout(loadData, 1000);
        } catch (err: any) {
            setOptimisticStatuses(prev => { const next = { ...prev }; delete next[id]; return next; });
            toast(err.message || 'Action failed', 'error');
        } finally {
            setActionLoading(null);
        }
    };

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-center">
                    <div className="text-6xl mb-4" style={{ animation: 'float-gentle 3s ease-in-out infinite' }}>☁️</div>
                    <p className="text-[var(--text-secondary)]">Loading your dashboard...</p>
                </div>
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
                            <p className="text-[var(--text-secondary)] mb-8">
                                Please sign in to access your dashboard.
                            </p>
                            <Link href="/login">
                                <Button variant="primary" size="lg" className="w-full">Sign In</Button>
                            </Link>
                        </Card>
                    </div>
                </main>
            </div>
        );
    }

    const runningCount = instanceList.filter(i => i.status === 'running').length;
    const totalCount = instanceList.length;
    const suspendedCount = instanceList.filter(i => i.status === 'suspended').length;
    const lowCredits = creditInfo && parseFloat(creditInfo.credits) <= 0;

    return (
        <div className="min-h-screen">
            <DashboardHeader
                user={user}
                credits={creditInfo ? parseFloat(creditInfo.credits) : undefined}
                onNewInstance={() => setShowCreate(true)}
            />
            <main className="pt-24 pb-16">
                <div className="max-w-6xl mx-auto px-4">
                    {/* Welcome */}
                    <div className="mb-8">
                        <h1 className="text-3xl font-bold font-heading">
                            Welcome back{user.name ? `, ${user.name.split(' ')[0]}` : ''}! ☁️
                        </h1>
                        <p className="text-[var(--text-secondary)]">Manage your cloud instances</p>
                    </div>

                    {/* Low Credits Warning (global banner only — no per-card duplicate) */}
                    {(lowCredits || suspendedCount > 0) && (
                        <Card variant="default" className="mb-6" padding="sm">
                            <div className="flex items-start gap-3 bg-orange-50 border-2 border-orange-400 rounded-lg p-4">
                                <div className="text-2xl">⚠️</div>
                                <div className="flex-1">
                                    <h3 className="font-bold text-orange-800 mb-1">Action Required</h3>
                                    {lowCredits && (
                                        <p className="text-sm text-orange-700 mb-2">
                                            Your credit balance is $0. Running instances will be suspended.
                                        </p>
                                    )}
                                    {suspendedCount > 0 && (
                                        <p className="text-sm text-orange-700 mb-2">
                                            You have {suspendedCount} suspended instance{suspendedCount > 1 ? 's' : ''}.
                                            {lowCredits ? ' Add credits below to restart them.' : ' These will be deleted in 1 hour if not restarted.'}
                                        </p>
                                    )}
                                    <Link href="/dashboard/credits">
                                        <Button variant="dark" size="sm">
                                            💰 Add Credits Now
                                        </Button>
                                    </Link>
                                </div>
                            </div>
                        </Card>
                    )}

                    {/* Stats */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
                        <Card variant="blue" padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="sketch-icon" style={{ width: '48px', height: '48px', fontSize: '1.5rem' }}>📊</div>
                                <div>
                                    <div className="text-2xl font-bold font-heading">{runningCount}<span className="text-sm font-normal text-[var(--text-muted)]">/{totalCount}</span></div>
                                    <div className="text-sm text-[var(--text-muted)]">Running</div>
                                </div>
                            </div>
                        </Card>
                        <Card variant="green" padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="sketch-icon" style={{ width: '48px', height: '48px', fontSize: '1.5rem' }}>💰</div>
                                <div>
                                    <div className="text-2xl font-bold font-heading">${creditInfo?.credits?.toFixed(2) || '0.00'}</div>
                                    <div className="text-sm text-[var(--text-muted)]">Credits</div>
                                </div>
                            </div>
                        </Card>
                        <Card variant="pink" padding="sm">
                            <div className="flex items-center gap-3">
                                <div className="sketch-icon" style={{ width: '48px', height: '48px', fontSize: '1.5rem' }}>⏱️</div>
                                <div>
                                    <div className="text-2xl font-bold font-heading">{creditInfo?.estimatedHoursRemaining ? Math.floor(creditInfo.estimatedHoursRemaining) + 'h' : '∞'}</div>
                                    <div className="text-sm text-[var(--text-muted)]">Est. Remaining</div>
                                </div>
                            </div>
                        </Card>
                    </div>

                    {/* Instance List */}
                    {instanceList.length === 0 ? (
                        <Card variant="dashed" className="text-center" padding="lg">
                            <div className="text-6xl mb-4" style={{ animation: 'float-gentle 3s ease-in-out infinite' }}>☁️</div>
                            <h3 className="text-xl font-semibold mb-2 font-heading">No instances yet</h3>
                            <p className="text-[var(--text-secondary)] mb-6">Create your first cloud instance to get started!</p>
                            <Button variant="accent" onClick={() => setShowCreate(true)}>Create Instance</Button>
                        </Card>
                    ) : (
                        <div className="space-y-4">
                            <h2 className="text-xl font-bold font-heading">Your Instances</h2>
                            {instanceList.map((inst) => {
                                const displayStatus = optimisticStatuses[inst.id] || inst.status;
                                const isTransitioning = TRANSITIONAL_STATES.includes(displayStatus);
                                const fullUrl = inst.public_url
                                    ? `${inst.public_url}${inst.gateway_token ? `?token=${inst.gateway_token}` : ''}`
                                    : null;

                                return (
                                    <Card key={inst.id} variant="default" padding="sm">
                                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                            {/* Info */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-3 mb-1">
                                                    <Link href={`/dashboard/${inst.id}`} className="text-lg font-semibold hover:text-[var(--primary)] truncate transition-colors">
                                                        {inst.name}
                                                    </Link>
                                                    <StatusBadge status={displayStatus} />
                                                </div>

                                                {/* Provisioning progress hint */}
                                                {(displayStatus === 'pending' || displayStatus === 'provisioning') && (
                                                    <p className="text-xs text-[var(--text-muted)] mb-1" style={{ animation: 'pulse 2s ease-in-out infinite' }}>
                                                        ⏳ Setting up your instance — usually takes about 30 seconds...
                                                    </p>
                                                )}
                                                {displayStatus === 'deleting' && (
                                                    <p className="text-xs text-[var(--text-muted)] mb-1" style={{ animation: 'pulse 2s ease-in-out infinite' }}>
                                                        🗑️ Removing instance...
                                                    </p>
                                                )}

                                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--text-muted)]">
                                                    <span>📦 {inst.image_type || 'openclaw'}</span>
                                                    {fullUrl && (
                                                        <div className="flex items-center gap-1.5">
                                                            <a href={fullUrl} target="_blank" rel="noopener" className="text-[var(--primary)] hover:underline truncate max-w-[200px]">
                                                                🔗 {inst.public_url.replace(/^https?:\/\//, '')}
                                                            </a>
                                                            <button
                                                                onClick={() => { navigator.clipboard.writeText(fullUrl); toast('URL copied!'); }}
                                                                className="hover:text-[var(--primary)] transition-colors"
                                                                title="Copy full URL with token"
                                                            >
                                                                📋
                                                            </button>
                                                        </div>
                                                    )}
                                                    {!inst.public_url && displayStatus !== 'pending' && displayStatus !== 'provisioning' && displayStatus !== 'building' && (
                                                        <span>📱 Telegram only</span>
                                                    )}
                                                    <span>🕐 {new Date(inst.created_at).toLocaleDateString()}</span>
                                                </div>
                                            </div>

                                            {/* Actions */}
                                            <div className="flex items-center gap-2 flex-wrap">
                                                {fullUrl && displayStatus === 'running' && (
                                                    <a href={fullUrl} target="_blank" rel="noopener">
                                                        <Button variant="primary" size="sm">Open</Button>
                                                    </a>
                                                )}
                                                {displayStatus === 'running' && (
                                                    <>
                                                        <Button variant="outline" size="icon" title="Restart" onClick={() => handleAction(inst.id, 'restart')} disabled={!!actionLoading || isTransitioning}>
                                                            🔄
                                                        </Button>
                                                        <Button variant="outline" size="icon" title="Stop" onClick={() => handleAction(inst.id, 'stop')} disabled={!!actionLoading || isTransitioning}>
                                                            ⏸️
                                                        </Button>
                                                    </>
                                                )}
                                                {(displayStatus === 'frozen' || displayStatus === 'suspended') && (
                                                    <Button variant="primary" size="sm" onClick={() => handleAction(inst.id, 'start')} disabled={!!actionLoading}>
                                                        ▶️ Start
                                                    </Button>
                                                )}
                                                {displayStatus === 'error' && (
                                                    <Button variant="accent" size="sm" onClick={() => handleAction(inst.id, 'retry')} disabled={!!actionLoading}>
                                                        🔄 Retry
                                                    </Button>
                                                )}
                                                <Link href={`/dashboard/${inst.id}`}>
                                                    <Button variant="outline" size="icon" title="Settings">⚙️</Button>
                                                </Link>
                                                {/* 2-click delete: first click arms (turns red), second confirms */}
                                                <Button
                                                    variant="danger"
                                                    size="icon"
                                                    onClick={() => handleAction(inst.id, 'delete')}
                                                    disabled={!!actionLoading || displayStatus === 'deleting'}
                                                    title={deleteConfirm === inst.id ? 'Click again to confirm' : 'Delete'}
                                                    style={deleteConfirm === inst.id ? {
                                                        minWidth: '76px',
                                                        background: 'var(--error)',
                                                        color: 'white',
                                                    } : { minWidth: '36px' }}
                                                >
                                                    {deleteConfirm === inst.id ? '⚠️ Sure?' : '🗑️'}
                                                </Button>
                                            </div>
                                        </div>
                                    </Card>
                                );
                            })}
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

            <CreateInstanceModal
                isOpen={showCreate}
                onClose={() => setShowCreate(false)}
                onCreated={loadData}
            />
        </div>
    );
}
