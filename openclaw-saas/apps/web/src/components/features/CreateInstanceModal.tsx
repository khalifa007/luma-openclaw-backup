'use client';

import { useState, useEffect } from 'react';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import { instances, images as imagesApi } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

interface CreateInstanceModalProps {
    isOpen: boolean;
    onClose: () => void;
    onCreated: () => void;
}

export default function CreateInstanceModal({ isOpen, onClose, onCreated }: CreateInstanceModalProps) {
    const { toast } = useToast();
    const [step, setStep] = useState(1);
    const [loading, setLoading] = useState(false);
    const [imageTypes, setImageTypes] = useState<any[]>([]);
    const [form, setForm] = useState({
        name: '',
        imageType: 'openclaw',
        telegramBotToken: '',
        telegramUserId: '',
        apiKey: '',
        provider: 'anthropic',
        model: '',
    });

    const selectedImage = imageTypes.find((i: any) => i.id === form.imageType);

    useEffect(() => {
        if (isOpen) {
            setStep(1);
            setForm({ name: '', imageType: 'openclaw', telegramBotToken: '', telegramUserId: '', apiKey: '', provider: 'anthropic', model: '' });
            imagesApi.list().then(data => setImageTypes(data.images)).catch(() => { });
        }
    }, [isOpen]);

    const handleCreate = async () => {
        setLoading(true);
        try {
            await instances.create({
                name: form.name,
                imageType: form.imageType,
                telegramBotToken: form.telegramBotToken || undefined,
                telegramUserId: form.telegramUserId || undefined,
                apiKey: form.apiKey || undefined,
                provider: form.provider || undefined,
                model: form.model || undefined,
            });
            toast('Instance created! Provisioning started...', 'success');
            onCreated();
            onClose();
        } catch (err: any) {
            toast(err.message || 'Failed to create instance', 'error');
        } finally {
            setLoading(false);
        }
    };

    const providerOptions = [
        { value: 'anthropic', label: 'Anthropic (Claude)' },
        { value: 'openai', label: 'OpenAI (GPT)' },
        { value: 'google', label: 'Google (Gemini)' },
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

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Create New Instance 🐹" maxWidth="max-w-md">
            {/* Step indicator */}
            <div className="flex items-center gap-2 mb-6">
                {[1, 2, 3].map((s) => (
                    <div key={s} className="flex items-center gap-2 flex-1">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${step >= s ? 'bg-[var(--primary)] text-white' : 'bg-[var(--border)] text-[var(--text-muted)]'}`}>
                            {s}
                        </div>
                        {s < 3 && <div className={`flex-1 h-0.5 ${step > s ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`} />}
                    </div>
                ))}
            </div>

            {/* Step 1: Name & Image Type */}
            {step === 1 && (
                <div className="space-y-4">
                    <Input
                        label="Instance Name"
                        placeholder="My Cool Instance"
                        value={form.name}
                        onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                    />
                    {imageTypes.length > 0 && (
                        <Select
                            label="Image Type"
                            options={imageTypes.map((i: any) => ({ value: i.id, label: `${i.displayName} — ${i.description}` }))}
                            value={form.imageType}
                            onChange={(e) => setForm(f => ({ ...f, imageType: e.target.value }))}
                        />
                    )}
                    <div className="flex justify-end gap-3 pt-4">
                        <Button variant="secondary" onClick={onClose}>Cancel</Button>
                        <Button variant="primary" onClick={() => setStep(2)} disabled={!form.name.trim()}>Next →</Button>
                    </div>
                </div>
            )}

            {/* Step 2: Telegram Config */}
            {step === 2 && (
                <div className="space-y-4">
                    <div className="p-3 rounded-2xl bg-[var(--primary-light)] text-sm text-[var(--text-secondary)]">
                        🤖 Configure your Telegram bot connection (required for OpenClaw)
                    </div>
                    <Input
                        label="Telegram Bot Token"
                        placeholder="123456:ABC-DEF..."
                        value={form.telegramBotToken}
                        onChange={(e) => setForm(f => ({ ...f, telegramBotToken: e.target.value }))}
                        hint="Get this from @BotFather on Telegram"
                    />
                    <Input
                        label="Telegram User ID (optional)"
                        placeholder="123456789"
                        value={form.telegramUserId}
                        onChange={(e) => setForm(f => ({ ...f, telegramUserId: e.target.value }))}
                        hint="Restricts bot access to only your account"
                    />
                    <div className="flex justify-between pt-4">
                        <Button variant="secondary" onClick={() => setStep(1)}>← Back</Button>
                        <Button variant="primary" onClick={() => setStep(3)}>Next →</Button>
                    </div>
                </div>
            )}

            {/* Step 3: API Key & Confirm */}
            {step === 3 && (
                <div className="space-y-4">
                    <Select
                        label="AI Provider"
                        options={providerOptions}
                        value={form.provider}
                        onChange={(e) => setForm(f => ({ ...f, provider: e.target.value }))}
                    />
                    <Input
                        label="API Key (optional)"
                        placeholder="sk-..."
                        type="password"
                        value={form.apiKey}
                        onChange={(e) => setForm(f => ({ ...f, apiKey: e.target.value }))}
                        hint="Your AI provider API key"
                    />
                    <Input
                        label="Model Override (optional)"
                        placeholder={defaultModels[form.provider] || 'model-name'}
                        value={form.model}
                        onChange={(e) => setForm(f => ({ ...f, model: e.target.value }))}
                        hint={`Default: ${form.provider}/${defaultModels[form.provider] || 'auto'}. Leave empty to use default.`}
                    />

                    {/* Summary */}
                    <div className="p-4 rounded-2xl bg-[var(--bg-card-alt)] border border-[var(--border)] space-y-1 text-sm">
                        <div className="font-semibold mb-2">📋 Summary</div>
                        <div><span className="text-[var(--text-muted)]">Name:</span> {form.name}</div>
                        <div><span className="text-[var(--text-muted)]">Image:</span> {form.imageType}</div>
                        {form.telegramBotToken && <div><span className="text-[var(--text-muted)]">Telegram:</span> ...{form.telegramBotToken.slice(-6)}</div>}
                        {form.apiKey && <div><span className="text-[var(--text-muted)]">API Key:</span> ...{form.apiKey.slice(-4)}</div>}
                    </div>

                    <div className="flex justify-between pt-4">
                        <Button variant="secondary" onClick={() => setStep(2)}>← Back</Button>
                        <Button variant="accent" onClick={handleCreate} disabled={loading}>
                            {loading ? '🐹 Creating...' : '🚀 Create Instance'}
                        </Button>
                    </div>
                </div>
            )}
        </Modal>
    );
}
