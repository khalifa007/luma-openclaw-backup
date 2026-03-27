'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import BuyCreditsModal from '@/components/features/BuyCreditsModal';
import { auth, credits as creditsApi } from '@/lib/api';

export default function Credits() {
    const [isLoading, setIsLoading] = useState(true);
    const [user, setUser] = useState<any>(null);
    const [creditInfo, setCreditInfo] = useState<any>(null);
    const [transactions, setTransactions] = useState<any[]>([]);
    const [showBuyModal, setShowBuyModal] = useState(false);

    const loadData = async () => {
        try {
            const [userData, creditData, txData] = await Promise.all([
                auth.me(),
                creditsApi.balance(),
                creditsApi.transactions(50),
            ]);
            setUser(userData.user);
            setCreditInfo(creditData);
            setTransactions(txData.transactions);
        } catch {
            setUser(null);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => { loadData(); }, []);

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

    return (
        <div className="min-h-screen">
            <main className="pt-16 pb-16">
                <div className="max-w-4xl mx-auto px-4">
                    {/* Breadcrumb */}
                    <div className="mb-6 flex items-center gap-2 text-sm text-[var(--text-muted)]">
                        <Link href="/dashboard" className="hover:text-[var(--primary)] transition-colors">Dashboard</Link>
                        <span>/</span>
                        <span className="text-[var(--text-primary)]">Credits</span>
                    </div>

                    <div className="flex items-center justify-between mb-8">
                        <h1 className="text-3xl font-bold font-heading">💰 Credits & Billing</h1>
                        <Button variant="primary" size="sm" onClick={() => setShowBuyModal(true)}>
                            Buy Credits
                        </Button>
                    </div>

                    {/* Stats */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
                        <Card variant="green" padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold font-heading">${creditInfo?.credits?.toFixed(2) || '0.00'}</div>
                                <div className="text-sm text-[var(--text-muted)]">Current Balance</div>
                            </div>
                        </Card>
                        <Card variant="blue" padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold font-heading">${creditInfo?.costPerHour?.toFixed(3) || '0.000'}/hr</div>
                                <div className="text-sm text-[var(--text-muted)]">
                                    {creditInfo?.runningInstances > 0
                                        ? `Total rate (${creditInfo.runningInstances} running)`
                                        : 'No running instances'}
                                </div>
                            </div>
                        </Card>
                        <Card variant="pink" padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold font-heading">
                                    {creditInfo?.estimatedHoursRemaining != null
                                        ? Math.floor(creditInfo.estimatedHoursRemaining) + 'h'
                                        : '∞'}
                                </div>
                                <div className="text-sm text-[var(--text-muted)]">
                                    Est. Remaining ({creditInfo?.runningInstances || 0} running)
                                </div>
                            </div>
                        </Card>
                    </div>

                    {/* Transactions */}
                    <Card padding="md">
                        <h2 className="font-bold mb-4 font-heading">📋 Transaction History</h2>
                        {transactions.length === 0 ? (
                            <p className="text-[var(--text-muted)] text-center py-8">No transactions yet</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr style={{ borderBottom: '2px dashed var(--border-sketch)' }}>
                                            <th className="text-left py-2 pr-4 font-semibold">Date</th>
                                            <th className="text-left py-2 pr-4 font-semibold">Type</th>
                                            <th className="text-left py-2 pr-4 font-semibold">Description</th>
                                            <th className="text-right py-2 pr-4 font-semibold">Amount</th>
                                            <th className="text-right py-2 font-semibold">Balance</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {transactions.map((tx) => (
                                            <tr key={tx.id} style={{ borderBottom: '1px dashed var(--border-sketch)' }}>
                                                <td className="py-2.5 pr-4 text-[var(--text-muted)]">
                                                    {new Date(tx.created_at).toLocaleString()}
                                                </td>
                                                <td className="py-2.5 pr-4">
                                                    <span className={`inline-block px-2 py-0.5 rounded-lg text-xs font-semibold border ${tx.type === 'topup' || tx.type === 'purchase' ? 'bg-emerald-50 text-emerald-700 border-emerald-300' :
                                                        tx.type === 'usage' ? 'bg-amber-50 text-amber-700 border-amber-300' :
                                                            'bg-gray-50 text-gray-700 border-gray-300'
                                                        }`}>
                                                        {tx.type}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 pr-4">
                                                    {tx.description}
                                                    {tx.instance_name && <span className="text-[var(--text-muted)]"> ({tx.instance_name})</span>}
                                                </td>
                                                <td className={`py-2.5 pr-4 text-right font-mono font-semibold ${tx.amount >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                                    {tx.amount >= 0 ? '+' : ''}{tx.amount.toFixed(4)}
                                                </td>
                                                <td className="py-2.5 text-right font-mono text-[var(--text-muted)]">
                                                    ${tx.balance_after.toFixed(2)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>

                <BuyCreditsModal
                    isOpen={showBuyModal}
                    onClose={() => setShowBuyModal(false)}
                    onSuccess={loadData}
                />
            </main>
        </div>
    );
}
