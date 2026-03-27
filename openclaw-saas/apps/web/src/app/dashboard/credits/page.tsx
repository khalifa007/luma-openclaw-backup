'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { auth, credits as creditsApi } from '@/lib/api';

export default function Credits() {
    const [isLoading, setIsLoading] = useState(true);
    const [user, setUser] = useState<any>(null);
    const [creditInfo, setCreditInfo] = useState<any>(null);
    const [transactions, setTransactions] = useState<any[]>([]);
    const [offset, setOffset] = useState(0);
    const limit = 20;

    const loadData = useCallback(async () => {
        try {
            const [userData, creditData, txData] = await Promise.all([
                auth.me(),
                creditsApi.balance(),
                creditsApi.transactions(limit, offset),
            ]);
            setUser(userData.user);
            setCreditInfo(creditData);
            setTransactions(txData.transactions);
        } catch {
            setUser(null);
        } finally {
            setIsLoading(false);
        }
    }, [offset]);

    useEffect(() => { loadData(); }, [loadData]);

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

    const typeIcons: Record<string, string> = {
        topup: '💰',
        usage: '📉',
        refund: '🔄',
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
                        <span className="text-[var(--text-primary)]">Credits</span>
                    </div>

                    <h1 className="text-3xl font-bold mb-8">💰 Credits</h1>

                    {/* Stats */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-8">
                        <Card padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold text-[var(--primary)]">${creditInfo?.credits?.toFixed(2)}</div>
                                <div className="text-sm text-[var(--text-muted)]">Balance</div>
                            </div>
                        </Card>
                        <Card padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold">${creditInfo?.costPerHour?.toFixed(2)}</div>
                                <div className="text-sm text-[var(--text-muted)]">Per Hour</div>
                            </div>
                        </Card>
                        <Card padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold">{creditInfo?.estimatedHoursRemaining ? Math.floor(creditInfo.estimatedHoursRemaining) + 'h' : '∞'}</div>
                                <div className="text-sm text-[var(--text-muted)]">Est. Remaining</div>
                            </div>
                        </Card>
                        <Card padding="sm">
                            <div className="text-center">
                                <div className="text-3xl font-bold">{creditInfo?.runningInstances}</div>
                                <div className="text-sm text-[var(--text-muted)]">Running</div>
                            </div>
                        </Card>
                    </div>

                    {/* Transaction History */}
                    <Card padding="md">
                        <h2 className="font-bold mb-4">📋 Transaction History</h2>
                        {transactions.length === 0 ? (
                            <p className="text-[var(--text-muted)] text-sm">No transactions yet</p>
                        ) : (
                            <>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead>
                                            <tr className="border-b border-[var(--border)]">
                                                <th className="text-left py-2 pr-4">Type</th>
                                                <th className="text-left py-2 pr-4">Amount</th>
                                                <th className="text-left py-2 pr-4">Balance After</th>
                                                <th className="text-left py-2 pr-4">Description</th>
                                                <th className="text-left py-2 pr-4">Instance</th>
                                                <th className="text-left py-2">Date</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {transactions.map((tx) => (
                                                <tr key={tx.id} className="border-b border-[var(--border)]/50">
                                                    <td className="py-2 pr-4">{typeIcons[tx.type] || '❓'} {tx.type}</td>
                                                    <td className={`py-2 pr-4 font-semibold ${tx.amount >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                                        {tx.amount >= 0 ? '+' : ''}{tx.amount.toFixed(4)}
                                                    </td>
                                                    <td className="py-2 pr-4">${tx.balance_after.toFixed(2)}</td>
                                                    <td className="py-2 pr-4 max-w-[200px] truncate">{tx.description || '—'}</td>
                                                    <td className="py-2 pr-4">{tx.instance_name || '—'}</td>
                                                    <td className="py-2 text-[var(--text-muted)]">{new Date(tx.created_at).toLocaleString()}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                {/* Pagination */}
                                <div className="flex justify-between items-center mt-4">
                                    <Button variant="secondary" size="sm" onClick={() => setOffset(Math.max(0, offset - limit))} disabled={offset === 0}>
                                        ← Previous
                                    </Button>
                                    <span className="text-sm text-[var(--text-muted)]">Showing {offset + 1}–{offset + transactions.length}</span>
                                    <Button variant="secondary" size="sm" onClick={() => setOffset(offset + limit)} disabled={transactions.length < limit}>
                                        Next →
                                    </Button>
                                </div>
                            </>
                        )}
                    </Card>
                </div>
            </main>
            <Footer />
        </div>
    );
}
