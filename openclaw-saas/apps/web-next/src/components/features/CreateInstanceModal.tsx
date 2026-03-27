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
    const [loading, setLoading] = useState(false);
    const [imageTypes, setImageTypes] = useState<any[]>([]);
    const [form, setForm] = useState({
        name: '',
        imageType: 'openclaw',
        apiKey: '',
        provider: 'anthropic',
        model: '',
        telegramBotToken: '',
        telegramUserId: '',
    });

    const selectedImage = imageTypes.find((i: any) => i.id === form.imageType);

    useEffect(() => {
        if (isOpen) {
            setForm({ name: '', imageType: 'openclaw', apiKey: '', provider: 'anthropic', model: '', telegramBotToken: '', telegramUserId: '' });
            imagesApi.list().then(data => setImageTypes(data.images)).catch(() => { });
        }
    }, [isOpen]);

    const handleCreate = async () => {
        setLoading(true);
        try {
            let effectiveModel = form.model || undefined;
            if (effectiveModel && !effectiveModel.includes('/') && form.provider) {
                effectiveModel = `${form.provider}/${effectiveModel}`;
            }

            await instances.create({
                name: form.name,
                imageType: form.imageType,
                apiKey: form.apiKey || undefined,
                provider: form.provider || undefined,
                model: effectiveModel,
                telegramBotToken: form.telegramBotToken || undefined,
                telegramUserId: form.telegramUserId || undefined,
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

    const canCreate = form.name.trim()
        && form.imageType
        && !(selectedImage?.requiresApiKey && !form.apiKey)
        && !(selectedImage?.requiresTelegramToken && !form.telegramBotToken);

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="New Instance" maxWidth="max-w-lg">
            <div className="space-y-5">
                {/* Instance Name */}
                <Input
                    label="Instance Name"
                    placeholder="My Cool Instance"
                    value={form.name}
                    onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                />

                {/* Image Type */}
                {imageTypes.length > 0 && (
                    <div className="space-y-2">
                        <label className="block text-sm font-semibold" style={{ fontFamily: 'var(--font-heading)' }}>
                            Image Type
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {imageTypes.map((img: any) => {
                                const isSelected = form.imageType === img.id;
                                return (
                                    <button
                                        key={img.id}
                                        type="button"
                                        onClick={() => setForm(f => ({ ...f, imageType: img.id }))}
                                        className="text-left p-4 rounded-xl transition-all"
                                        style={{
                                            background: isSelected ? 'var(--primary-light)' : 'var(--bg-card)',
                                            border: `2px solid ${isSelected ? 'var(--primary)' : 'var(--border-light)'}`,
                                            boxShadow: isSelected ? '3px 3px 0px var(--primary)' : 'none',
                                            transform: isSelected ? 'translate(-1px, -1px)' : 'none',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <div className="flex items-center justify-between mb-1">
                                            <div className="flex items-center gap-2">
                                                <span className="text-lg">{img.needsIngress ? '🌐' : '📱'}</span>
                                                <span className="font-semibold text-sm" style={{ fontFamily: 'var(--font-heading)' }}>
                                                    {img.displayName}
                                                </span>
                                            </div>
                                            {img.costPerHour != null && (
                                                <span className="text-xs font-semibold" style={{ color: 'var(--green)' }}>
                                                    ${img.costPerHour.toFixed(3)}/hr
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                                            {img.description}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                <hr style={{ border: 'none', borderTop: '1.5px dashed var(--border-light)' }} />

                {/* AI Provider & Key */}
                <div className="space-y-4">
                    <Select
                        label="AI Provider"
                        options={providerOptions}
                        value={form.provider}
                        onChange={(e) => setForm(f => ({ ...f, provider: e.target.value }))}
                    />
                    <Input
                        label={selectedImage?.requiresApiKey ? `${selectedImage.apiKeyLabel || 'API Key'} (required)` : 'API Key (optional)'}
                        placeholder="sk-..."
                        type="password"
                        value={form.apiKey}
                        onChange={(e) => setForm(f => ({ ...f, apiKey: e.target.value }))}
                        hint={selectedImage?.requiresApiKey ? 'Required for this image type' : 'Your AI provider API key'}
                    />
                    <Input
                        label="Model Override (optional)"
                        placeholder={defaultModels[form.provider] || 'model-name'}
                        value={form.model}
                        onChange={(e) => setForm(f => ({ ...f, model: e.target.value }))}
                        hint={`Default: ${form.provider}/${defaultModels[form.provider] || 'auto'}. Leave empty to use default.`}
                    />
                </div>

                {/* Telegram — only shown for images that require it (PicoClaw) */}
                {selectedImage && !selectedImage.needsIngress && (
                    <>
                        <hr style={{ border: 'none', borderTop: '1.5px dashed var(--border-light)' }} />
                        <div
                            className="p-3.5 rounded-xl"
                            style={{ background: 'var(--purple-light)', border: '1.5px dashed var(--purple)' }}
                        >
                            <div className="font-semibold text-sm mb-1" style={{ fontFamily: 'var(--font-heading)' }}>
                                📱 Telegram Required
                            </div>
                            <p className="text-[var(--text-secondary)] text-xs mb-3">
                                This image has no web UI — Telegram is the only interface.
                            </p>
                            <div className="space-y-3">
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
                            </div>
                        </div>
                    </>
                )}

                {/* Billing note */}
                <div
                    className="flex items-start gap-2.5 p-3 rounded-xl text-xs"
                    style={{ background: 'var(--green-light)', border: '1.5px dashed var(--green)' }}
                >
                    <span className="text-base mt-[-2px]">💰</span>
                    <span className="text-[var(--text-secondary)]">
                        Billing starts at <strong>${selectedImage?.costPerHour?.toFixed(3) || '0.020'}/hour</strong> once running. Freeze anytime to pause billing.
                    </span>
                </div>

                {/* Actions */}
                <div className="flex justify-end gap-3 pt-1">
                    <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
                    <Button variant="accent" size="sm" onClick={handleCreate} disabled={loading || !canCreate}>
                        {loading ? '☁️ Creating...' : '🚀 Launch Instance'}
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
