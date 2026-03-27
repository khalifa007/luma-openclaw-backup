'use client';

import { InputHTMLAttributes, forwardRef } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
    label?: string;
    error?: string;
    hint?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
    ({ className = '', label, error, hint, ...props }, ref) => {
        return (
            <div className="space-y-1.5">
                {label && (
                    <label className="block text-sm font-semibold" style={{ fontFamily: 'var(--font-heading)' }}>
                        {label}
                    </label>
                )}
                <input
                    ref={ref}
                    className={`
                        w-full px-4 py-3 rounded-xl
                        bg-white border-2
                        text-[var(--text-primary)] placeholder-[var(--text-muted)]
                        focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20
                        transition-all duration-200
                        ${error ? 'border-red-400 focus:border-red-400' : 'border-[var(--border-sketch)] focus:border-[var(--primary)]'}
                        ${className}
                    `}
                    {...props}
                />
                {hint && !error && (
                    <p className="text-xs text-[var(--text-muted)]">{hint}</p>
                )}
                {error && (
                    <p className="text-xs text-red-500">{error}</p>
                )}
            </div>
        );
    }
);

Input.displayName = 'Input';
export default Input;
