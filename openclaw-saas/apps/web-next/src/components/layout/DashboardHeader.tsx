'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState, useEffect, useRef } from 'react';
import { auth } from '@/lib/api';
import { useRouter } from 'next/navigation';

interface DashboardHeaderProps {
    user?: any;
    credits?: number;
    onNewInstance?: () => void;
}

const DashboardHeader = ({ user, credits, onNewInstance }: DashboardHeaderProps) => {
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const router = useRouter();

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsProfileOpen(false);
            }
        };

        if (isProfileOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isProfileOpen]);

    const handleLogout = async () => {
        setIsLoggingOut(true);
        try {
            await auth.logout();
            router.push('/');
        } catch (error) {
            console.error('Logout failed:', error);
            setIsLoggingOut(false);
        }
    };

    return (
        <header className="fixed top-0 left-0 right-0 z-50" style={{
            background: 'var(--bg-gradient-to)',
            borderBottom: '2px solid var(--border)',
            boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
        }}>
            <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between h-16">
                    {/* Logo */}
                    <Link href="/dashboard" className="flex items-center gap-2 group">
                        <Image
                            src="/luma-cloud-icon.png"
                            alt="Luma Cloud"
                            width={36}
                            height={36}
                            className="transition-transform group-hover:scale-110"
                        />
                        <span style={{
                            fontFamily: 'var(--font-heading)',
                            fontWeight: 700,
                            fontSize: '1.5rem',
                            color: 'var(--text-primary)'
                        }}>
                            Luma Cloud
                        </span>
                        <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            fontSize: '0.65rem',
                            fontWeight: 700,
                            fontFamily: 'var(--font-heading)',
                            textTransform: 'uppercase' as const,
                            letterSpacing: '0.05em',
                            color: '#b45309',
                            background: 'linear-gradient(135deg, #fef3c7, #fde68a)',
                            border: '2px solid #f59e0b',
                            borderRadius: 'var(--radius-sketch)',
                            boxShadow: '1px 1px 0px 0px rgba(0,0,0,0.1)',
                            lineHeight: 1,
                        }}>
                            <span style={{
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                background: '#f59e0b',
                                animation: 'pulse 2s ease-in-out infinite',
                            }} />
                            Beta
                        </span>
                    </Link>

                    {/* Right Side - Credits & Profile */}
                    {user && (
                        <div className="flex items-center gap-4">
                            {/* Credits Display */}
                            <Link
                                href="/dashboard/credits"
                                className="hidden sm:flex items-center gap-2 px-3 py-1.5 transition-all hover:scale-105"
                                style={{
                                    background: credits && credits > 0 ? 'var(--accent-light)' : '#fee',
                                    border: '2px solid var(--border)',
                                    borderRadius: 'var(--radius-sketch)',
                                    boxShadow: 'var(--shadow-sketch-sm)',
                                }}
                            >
                                <span style={{ fontSize: '1.2rem' }}>💰</span>
                                <span style={{
                                    fontFamily: 'var(--font-heading)',
                                    fontWeight: 700,
                                    color: credits && credits > 0 ? 'var(--text-primary)' : '#c33'
                                }}>
                                    ${credits?.toFixed(2) || '0.00'}
                                </span>
                            </Link>

                            {/* New Instance Button */}
                            {onNewInstance && (
                                <button
                                    onClick={onNewInstance}
                                    className="flex items-center gap-1.5 px-3 py-1.5 transition-all hover:scale-105"
                                    style={{
                                        background: 'var(--primary)',
                                        color: '#fff',
                                        border: '2px solid var(--border)',
                                        borderRadius: 'var(--radius-sketch)',
                                        boxShadow: 'var(--shadow-sketch-sm)',
                                        fontFamily: 'var(--font-heading)',
                                        fontWeight: 600,
                                        fontSize: '0.9rem',
                                    }}
                                >
                                    <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>+</span>
                                    <span className="hidden sm:inline">New Instance</span>
                                </button>
                            )}

                            {/* 3-Dots Menu */}
                            <div className="relative" ref={dropdownRef}>
                                <button
                                    onClick={() => setIsProfileOpen(!isProfileOpen)}
                                    className="flex items-center justify-center w-10 h-10 transition-all hover:scale-105"
                                    style={{
                                        background: isProfileOpen ? 'var(--accent-light)' : 'var(--bg-card)',
                                        border: '2px solid var(--border)',
                                        borderRadius: 'var(--radius-sketch)',
                                        boxShadow: isProfileOpen ? 'inset 2px 2px 0px 0px rgba(0,0,0,0.1)' : 'var(--shadow-sketch-sm)',
                                    }}
                                    aria-label="Menu"
                                >
                                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ color: 'var(--text-primary)' }}>
                                        <circle cx="10" cy="4" r="1.8" fill="currentColor" />
                                        <circle cx="10" cy="10" r="1.8" fill="currentColor" />
                                        <circle cx="10" cy="16" r="1.8" fill="currentColor" />
                                    </svg>
                                </button>

                                {/* Dropdown Menu */}
                                {isProfileOpen && (
                                    <div
                                        className="absolute right-0 mt-2 w-64 py-2"
                                        style={{
                                            background: 'var(--bg-card)',
                                            border: '2px solid var(--border)',
                                            borderRadius: 'var(--radius-sm)',
                                            boxShadow: 'var(--shadow-sketch)',
                                        }}
                                    >
                                        {/* User Info */}
                                        <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: '2px dashed var(--border-light)' }}>
                                            {user.avatar_url ? (
                                                <img
                                                    src={user.avatar_url}
                                                    alt={user.name || 'User'}
                                                    className="w-10 h-10 rounded-full border-2 border-[var(--border-sketch)]"
                                                />
                                            ) : (
                                                <div className="w-10 h-10 rounded-full flex items-center justify-center text-lg"
                                                    style={{ background: 'var(--accent-light)', border: '2px solid var(--border-sketch)' }}>
                                                    {user.name?.charAt(0) || '👤'}
                                                </div>
                                            )}
                                            <div className="min-w-0">
                                                <div style={{
                                                    fontFamily: 'var(--font-heading)',
                                                    fontSize: '0.95rem',
                                                    fontWeight: 600,
                                                    color: 'var(--text-primary)',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap',
                                                }}>
                                                    {user.name || 'User'}
                                                </div>
                                                <div style={{
                                                    fontSize: '0.8rem',
                                                    color: 'var(--text-muted)',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap',
                                                }}>
                                                    {user.email}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Mobile Credits Display */}
                                        <Link
                                            href="/dashboard/credits"
                                            className="sm:hidden flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--accent-light)]"
                                            onClick={() => setIsProfileOpen(false)}
                                            style={{ borderBottom: '2px dashed var(--border-light)' }}
                                        >
                                            <span style={{ fontSize: '1.3rem' }}>💰</span>
                                            <div>
                                                <div style={{
                                                    fontFamily: 'var(--font-heading)',
                                                    fontWeight: 700,
                                                    color: 'var(--text-primary)'
                                                }}>
                                                    ${credits?.toFixed(2) || '0.00'}
                                                </div>
                                                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                                    Available Credits
                                                </div>
                                            </div>
                                        </Link>

                                        <Link
                                            href="/dashboard"
                                            className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--accent-light)]"
                                            onClick={() => setIsProfileOpen(false)}
                                        >
                                            <span style={{ fontSize: '1.2rem' }}>🏠</span>
                                            <span style={{ fontFamily: 'var(--font-body)', color: 'var(--text-primary)' }}>
                                                Dashboard
                                            </span>
                                        </Link>

                                        <Link
                                            href="/dashboard/credits"
                                            className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--accent-light)]"
                                            onClick={() => setIsProfileOpen(false)}
                                        >
                                            <span style={{ fontSize: '1.2rem' }}>💳</span>
                                            <span style={{ fontFamily: 'var(--font-body)', color: 'var(--text-primary)' }}>
                                                Credits & Billing
                                            </span>
                                        </Link>

                                        <Link
                                            href="/support"
                                            className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--accent-light)]"
                                            onClick={() => setIsProfileOpen(false)}
                                        >
                                            <span style={{ fontSize: '1.2rem' }}>🆘</span>
                                            <span style={{ fontFamily: 'var(--font-body)', color: 'var(--text-primary)' }}>
                                                Support
                                            </span>
                                        </Link>

                                        <div style={{ height: '2px', background: 'var(--border-light)', margin: '8px 0' }} />

                                        <button
                                            onClick={handleLogout}
                                            disabled={isLoggingOut}
                                            className="w-full flex items-center gap-3 px-4 py-3 transition-colors hover:bg-red-50"
                                            style={{
                                                fontFamily: 'var(--font-body)',
                                                color: isLoggingOut ? 'var(--text-muted)' : '#c33',
                                                cursor: isLoggingOut ? 'not-allowed' : 'pointer'
                                            }}
                                        >
                                            <span style={{ fontSize: '1.2rem' }}>{isLoggingOut ? '⏳' : '🚪'}</span>
                                            <span>{isLoggingOut ? 'Logging out...' : 'Logout'}</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </nav>
        </header>
    );
};

export default DashboardHeader;
