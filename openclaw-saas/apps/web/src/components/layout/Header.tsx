'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import { auth } from '@/lib/api';

const Header = () => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [user, setUser] = useState<any>(null);

    useEffect(() => {
        auth.me().then(d => setUser(d.user)).catch(() => setUser(null));
    }, []);

    const publicLinks = [
        { name: 'Home', href: '/' },
        { name: 'Features', href: '/#features' },
        { name: 'Pricing', href: '/#pricing' },
    ];

    const authLinks = [
        { name: 'Dashboard', href: '/dashboard' },
        { name: 'Credits', href: '/dashboard/credits' },
    ];

    const navLinks = user ? authLinks : publicLinks;

    const handleLogout = async () => {
        await auth.logout();
        window.location.href = '/';
    };

    return (
        <header className="fixed top-0 left-0 right-0 z-50 bg-[var(--bg-gradient-from)]/80 backdrop-blur-md">
            <nav className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between h-16">
                    {/* Logo */}
                    <Link href="/" className="flex items-center gap-2 group">
                        <div className="w-10 h-10 rounded-full bg-[var(--accent)] flex items-center justify-center text-white text-xl transform group-hover:scale-110 transition-transform">
                            🐹
                        </div>
                        <span className="font-[var(--font-heading)] font-semibold text-lg text-[var(--text-primary)]">
                            OpenClaw
                        </span>
                    </Link>

                    {/* Desktop Navigation */}
                    <div className="hidden md:flex items-center gap-8">
                        {navLinks.map((link) => (
                            <Link
                                key={link.name}
                                href={link.href}
                                className="font-[var(--font-body)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors duration-200"
                            >
                                {link.name}
                            </Link>
                        ))}
                    </div>

                    {/* CTA Buttons */}
                    <div className="hidden md:flex items-center gap-3">
                        {user ? (
                            <>
                                <span className="text-sm text-[var(--text-secondary)]">
                                    {user.name?.split(' ')[0] || user.email}
                                </span>
                                <button
                                    onClick={handleLogout}
                                    className="font-[var(--font-heading)] text-[var(--text-muted)] hover:text-red-500 transition-colors"
                                >
                                    Logout
                                </button>
                                <Link href="/dashboard" className="btn-primary inline-block">
                                    Dashboard
                                </Link>
                            </>
                        ) : (
                            <>
                                <Link
                                    href="/login"
                                    className="font-[var(--font-heading)] text-[var(--primary)] hover:text-[var(--primary-dark)] transition-colors"
                                >
                                    Log in
                                </Link>
                                <Link href="/dashboard" className="btn-primary inline-block">
                                    Get Started
                                </Link>
                            </>
                        )}
                    </div>

                    {/* Mobile Menu Button */}
                    <button
                        className="md:hidden p-2 rounded-lg hover:bg-[var(--primary-light)] transition-colors"
                        onClick={() => setIsMenuOpen(!isMenuOpen)}
                        aria-label="Toggle menu"
                    >
                        <svg
                            className="w-6 h-6 text-[var(--text-primary)]"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                        >
                            {isMenuOpen ? (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            ) : (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                            )}
                        </svg>
                    </button>
                </div>

                {/* Mobile Menu */}
                {isMenuOpen && (
                    <div className="md:hidden py-4 border-t border-[var(--border)]">
                        <div className="flex flex-col gap-4">
                            {navLinks.map((link) => (
                                <Link
                                    key={link.name}
                                    href={link.href}
                                    className="font-[var(--font-body)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors"
                                    onClick={() => setIsMenuOpen(false)}
                                >
                                    {link.name}
                                </Link>
                            ))}
                            <div className="pt-4 flex flex-col gap-3 border-t border-[var(--border)]">
                                {user ? (
                                    <>
                                        <Link href="/dashboard" className="btn-primary text-center">Dashboard</Link>
                                        <button onClick={handleLogout} className="text-[var(--text-muted)] hover:text-red-500">Logout</button>
                                    </>
                                ) : (
                                    <>
                                        <Link href="/login" className="font-[var(--font-heading)] text-[var(--primary)]">Log in</Link>
                                        <Link href="/dashboard" className="btn-primary text-center">Get Started</Link>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </nav>
        </header>
    );
};

export default Header;
