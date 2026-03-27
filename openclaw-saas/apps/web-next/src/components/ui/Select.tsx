'use client';

import { SelectHTMLAttributes, forwardRef } from 'react';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
    label?: string;
    error?: string;
    options: { value: string; label: string }[];
}

const Select = forwardRef<HTMLSelectElement, SelectProps>(
    ({ className = '', label, error, options, ...props }, ref) => {
        return (
            <div className="space-y-1.5">
                {label && (
                    <label className="block text-sm font-semibold" style={{ fontFamily: 'var(--font-heading)' }}>
                        {label}
                    </label>
                )}
                <select
                    ref={ref}
                    className={`
                        w-full px-4 py-3 rounded-xl
                        bg-white border-2 border-[var(--border-sketch)]
                        text-[var(--text-primary)]
                        focus:outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20
                        transition-all duration-200 appearance-none cursor-pointer
                        ${error ? 'border-red-400' : ''}
                        ${className}
                    `}
                    {...props}
                >
                    {options.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                </select>
                {error && <p className="text-xs text-red-500">{error}</p>}
            </div>
        );
    }
);

Select.displayName = 'Select';
export default Select;
