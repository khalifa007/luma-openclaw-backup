'use client';

import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

export default function Support() {
    return (
        <div className="min-h-screen">
            <Header />
            <main className="pt-24 pb-16">
                <div className="max-w-3xl mx-auto px-4">
                    {/* Hero Section */}
                    <div className="text-center mb-10">
                        <div className="sketch-icon" style={{ width: '80px', height: '80px', margin: '0 auto 1.5rem', fontSize: '2.5rem' }}>
                            💬
                        </div>
                        <h1 className="text-4xl font-bold font-heading mb-3">
                            How Can We Help? ✏️
                        </h1>
                        <p className="text-lg text-[var(--text-secondary)] max-w-lg mx-auto">
                            We&apos;re here to help you get the most out of Luma Cloud. Reach out anytime!
                        </p>
                    </div>

                    {/* Contact Cards Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
                        {/* Email Support */}
                        <Card variant="double" padding="md">
                            <div className="text-center">
                                <div className="sketch-icon" style={{ width: '56px', height: '56px', margin: '0 auto 1rem', fontSize: '1.8rem', background: 'var(--primary-light)' }}>
                                    ✉️
                                </div>
                                <h2 className="text-xl font-bold font-heading mb-2">Email Support</h2>
                                <p className="text-sm text-[var(--text-secondary)] mb-4">
                                    Send us an email and we&apos;ll get back to you as soon as possible.
                                </p>
                                <a href="mailto:support@luma.om">
                                    <Button variant="primary" size="sm" className="w-full">
                                        ✉️ support@luma.om
                                    </Button>
                                </a>
                            </div>
                        </Card>

                        {/* Response Time */}
                        <Card variant="blue" padding="md">
                            <div className="text-center">
                                <div className="sketch-icon" style={{ width: '56px', height: '56px', margin: '0 auto 1rem', fontSize: '1.8rem', background: 'var(--accent-light)' }}>
                                    ⏱️
                                </div>
                                <h2 className="text-xl font-bold font-heading mb-2">Response Time</h2>
                                <p className="text-sm text-[var(--text-secondary)] mb-4">
                                    We typically respond within 24 hours on business days.
                                </p>
                                <div
                                    className="inline-flex items-center gap-2 px-4 py-2"
                                    style={{
                                        background: 'var(--green-light)',
                                        border: '2px solid var(--green)',
                                        borderRadius: 'var(--radius-sketch)',
                                        fontFamily: 'var(--font-heading)',
                                        fontWeight: 600,
                                        fontSize: '0.9rem',
                                        color: '#276749',
                                    }}
                                >
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                    Online &amp; Ready to Help
                                </div>
                            </div>
                        </Card>
                    </div>

                    {/* FAQ Section */}
                    <Card variant="default" padding="md" className="mb-8">
                        <h2 className="text-xl font-bold font-heading mb-5">📋 Frequently Asked Questions</h2>
                        <div className="space-y-4">
                            {[
                                {
                                    q: 'How do I create a new instance?',
                                    a: 'Go to your Dashboard and click the "+" button in the top right. Choose your image type, provide your API key, and optionally connect a Telegram bot.',
                                },
                                {
                                    q: 'How do I add credits?',
                                    a: 'Navigate to Dashboard → Credits & Billing (or click on your credit balance). You can add credits via supported payment methods.',
                                },
                                {
                                    q: 'What happens when my credits run out?',
                                    a: 'Running instances will be suspended. Add credits to restart them. Suspended instances are deleted after 24 hours if not restarted.',
                                },
                                {
                                    q: 'How do I connect a Telegram bot?',
                                    a: 'Create a bot via @BotFather on Telegram, copy the token, and paste it in your instance\'s Messaging & Integrations section.',
                                },
                                {
                                    q: 'Can I change my AI provider?',
                                    a: 'Yes! Go to your instance details and update the AI Provider section. You can switch between Anthropic, OpenAI, Google, and OpenRouter.',
                                },
                            ].map((faq, i) => (
                                <div key={i} style={{ borderBottom: i < 4 ? '1.5px dashed var(--border-light)' : 'none', paddingBottom: i < 4 ? '1rem' : 0 }}>
                                    <h3 className="font-semibold text-sm mb-1" style={{ fontFamily: 'var(--font-heading)', color: 'var(--text-primary)' }}>
                                        {faq.q}
                                    </h3>
                                    <p className="text-sm text-[var(--text-secondary)]">{faq.a}</p>
                                </div>
                            ))}
                        </div>
                    </Card>

                    {/* Still Need Help */}
                    <Card variant="accent" padding="md" className="text-center">
                        <div className="text-4xl mb-3" style={{ animation: 'float-gentle 3s ease-in-out infinite' }}>🤝</div>
                        <h2 className="text-xl font-bold font-heading mb-2">Still Need Help?</h2>
                        <p className="text-sm text-[var(--text-secondary)] mb-4">
                            Don&apos;t hesitate to reach out. We love hearing from our users!
                        </p>
                        <a href="mailto:support@luma.om">
                            <Button variant="dark" size="sm">
                                ✉️ Contact Us
                            </Button>
                        </a>
                    </Card>

                    {/* Back link */}
                    <div className="text-center mt-8">
                        <Link href="/dashboard" className="text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors">
                            ← Back to Dashboard
                        </Link>
                    </div>
                </div>
            </main>
            <Footer />
        </div>
    );
}
