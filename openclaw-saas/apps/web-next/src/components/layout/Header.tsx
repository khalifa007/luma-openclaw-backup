'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState } from 'react';

const Header = () => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    const navLinks = [
        { name: 'Features', href: '#features' },
        { name: 'Pricing', href: '#pricing' },
        { name: 'Support', href: '/support' },
    ];

    return (
        <header className="fixed top-0 left-0 right-0 z-50" style={{ background: 'var(--bg-gradient-to)', borderBottom: '2px solid var(--border)', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
            <nav className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between h-16">
                    {/* Logo */}
                    <Link href="/" className="flex items-center gap-2 group">
                        <Image
                            src="/luma-cloud-icon.png"
                            alt="Luma Cloud"
                            width={36}
                            height={36}
                            className="transition-transform group-hover:scale-110"
                        />
                        <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.5rem', color: 'var(--text-primary)' }}>
                            Luma Cloud
                        </span>
                    </Link>

                    {/* Desktop Navigation */}
                    <div className="hidden md:flex items-center gap-6">
                        {navLinks.map((link) => (
                            <Link
                                key={link.name}
                                href={link.href}
                                className="transition-colors duration-200"
                                style={{
                                    fontFamily: 'var(--font-body)',
                                    fontSize: '1rem',
                                    color: 'var(--text-secondary)',
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--primary)')}
                                onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
                            >
                                {link.name}
                            </Link>
                        ))}
                    </div>

                    {/* CTA Button */}
                    <div className="hidden md:flex items-center">
                        <Link
                            href="/dashboard"
                            className="flex items-center gap-2 transition-all hover:scale-105"
                            style={{
                                background: 'var(--text-primary)',
                                color: '#fff',
                                border: '2px solid var(--border)',
                                borderRadius: 'var(--radius-sketch)',
                                boxShadow: 'var(--shadow-sketch-sm)',
                                fontFamily: 'var(--font-heading)',
                                fontWeight: 600,
                                fontSize: '0.95rem',
                                padding: '8px 20px',
                            }}
                        >
                            <span>Get Started</span>
                            <span style={{ fontSize: '1rem' }}>→</span>
                        </Link>
                    </div>

                    {/* Mobile Menu Button */}
                    <button
                        className="md:hidden flex items-center justify-center w-10 h-10 transition-all hover:scale-105"
                        onClick={() => setIsMenuOpen(!isMenuOpen)}
                        aria-label="Toggle menu"
                        style={{
                            border: '2px solid var(--border)',
                            borderRadius: 'var(--radius-sketch)',
                            background: isMenuOpen ? 'var(--accent-light)' : 'var(--bg-card)',
                            boxShadow: isMenuOpen ? 'inset 2px 2px 0px 0px rgba(0,0,0,0.1)' : 'var(--shadow-sketch-sm)',
                        }}
                    >
                        <svg
                            className="w-5 h-5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            style={{ color: 'var(--text-primary)' }}
                        >
                            {isMenuOpen ? (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                            ) : (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6h16M4 12h16M4 18h16" />
                            )}
                        </svg>
                    </button>
                </div>

                {/* Mobile Menu */}
                {isMenuOpen && (
                    <div className="md:hidden py-4" style={{ borderTop: '2px dashed var(--border-light)' }}>
                        <div className="flex flex-col gap-1">
                            {navLinks.map((link) => (
                                <Link
                                    key={link.name}
                                    href={link.href}
                                    className="flex items-center gap-3 px-3 py-2.5 rounded transition-colors hover:bg-[var(--accent-light)]"
                                    style={{
                                        fontFamily: 'var(--font-body)',
                                        color: 'var(--text-secondary)',
                                        fontSize: '1.05rem',
                                    }}
                                    onClick={() => setIsMenuOpen(false)}
                                >
                                    {link.name}
                                </Link>
                            ))}
                            <div className="mt-3 pt-3" style={{ borderTop: '2px dashed var(--border-light)' }}>
                                <Link
                                    href="/dashboard"
                                    className="flex items-center justify-center gap-2 py-3 transition-all hover:scale-[1.02]"
                                    style={{
                                        background: 'var(--text-primary)',
                                        color: '#fff',
                                        border: '2px solid var(--border)',
                                        borderRadius: 'var(--radius-sketch)',
                                        boxShadow: 'var(--shadow-sketch-sm)',
                                        fontFamily: 'var(--font-heading)',
                                        fontWeight: 600,
                                        fontSize: '1rem',
                                    }}
                                    onClick={() => setIsMenuOpen(false)}
                                >
                                    <span>Get Started</span>
                                    <span>→</span>
                                </Link>
                            </div>
                        </div>
                    </div>
                )}
            </nav>
        </header>
    );
};

export default Header;
