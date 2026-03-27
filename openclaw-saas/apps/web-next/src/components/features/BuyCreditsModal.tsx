'use client';

import { useState } from 'react';
import { PayPalButtons } from '@paypal/react-paypal-js';
import Modal from '@/components/ui/Modal';
import Card from '@/components/ui/Card';
import { payments } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

const TIERS = [
    { amount: 1, hours: 50, variant: 'blue' as const },
    { amount: 5, hours: 250, variant: 'green' as const },
    { amount: 10, hours: 500, variant: 'purple' as const },
    { amount: 25, hours: 1250, variant: 'pink' as const },
];

interface BuyCreditsModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

export default function BuyCreditsModal({ isOpen, onClose, onSuccess }: BuyCreditsModalProps) {
    const [selectedTier, setSelectedTier] = useState<number | null>(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const { toast } = useToast();

    const handleClose = () => {
        if (isProcessing) return;
        setSelectedTier(null);
        onClose();
    };

    return (
        <Modal isOpen={isOpen} onClose={handleClose} title="Buy Credits" maxWidth="max-w-xl">
            {/* Tier Selection */}
            {selectedTier === null ? (
                <div>
                    <p className="text-sm text-[var(--text-muted)] mb-4">
                        Select a credit package. $1 credit = 50 hours of instance runtime.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                        {TIERS.map((tier) => (
                            <button
                                key={tier.amount}
                                onClick={() => setSelectedTier(tier.amount)}
                                className="text-left transition-transform hover:scale-[1.02] active:scale-[0.98]"
                            >
                                <Card variant={tier.variant} padding="sm">
                                    <div className="text-center">
                                        <div className="text-2xl font-bold font-heading">
                                            ${tier.amount}
                                        </div>
                                        <div className="text-xs text-[var(--text-muted)] mt-1">
                                            ~{tier.hours} hours
                                        </div>
                                    </div>
                                </Card>
                            </button>
                        ))}
                    </div>
                </div>
            ) : (
                <div>
                    {/* Back button + selected tier info */}
                    <div className="flex items-center gap-3 mb-4">
                        <button
                            onClick={() => { if (!isProcessing) setSelectedTier(null); }}
                            className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                            disabled={isProcessing}
                        >
                            &larr; Back
                        </button>
                        <span className="text-sm">
                            Adding <strong>${selectedTier}.00</strong> credits
                        </span>
                    </div>

                    {/* PayPal Buttons */}
                    <div style={{ minHeight: 150 }}>
                        <PayPalButtons
                            style={{
                                layout: 'vertical',
                                shape: 'rect',
                                label: 'pay',
                            }}
                            disabled={isProcessing}
                            createOrder={async () => {
                                const { orderId } = await payments.createOrder(selectedTier);
                                return orderId;
                            }}
                            onApprove={async (data) => {
                                setIsProcessing(true);
                                try {
                                    const result = await payments.captureOrder(data.orderID);
                                    toast(`Added $${selectedTier}.00 credits! New balance: $${result.newBalance.toFixed(2)}`, 'success');
                                    setSelectedTier(null);
                                    onSuccess();
                                    onClose();
                                } catch (err: any) {
                                    toast(err.message || 'Payment capture failed', 'error');
                                } finally {
                                    setIsProcessing(false);
                                }
                            }}
                            onError={(err) => {
                                toast('PayPal error. Please try again.', 'error');
                                console.error('PayPal error:', err);
                            }}
                            onCancel={() => {
                                toast('Payment cancelled', 'info');
                            }}
                        />
                    </div>

                    {isProcessing && (
                        <p className="text-sm text-center text-[var(--text-muted)] mt-3 animate-pulse">
                            Processing payment...
                        </p>
                    )}
                </div>
            )}
        </Modal>
    );
}
