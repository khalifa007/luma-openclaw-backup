'use client';

import { ButtonHTMLAttributes, forwardRef } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'accent';
    size?: 'sm' | 'md' | 'lg';
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className = '', variant = 'primary', size = 'md', children, ...props }, ref) => {
        const baseStyles = `
      font-[var(--font-heading)] font-medium
      rounded-full cursor-pointer
      transition-all duration-200 ease-out
      disabled:opacity-50 disabled:cursor-not-allowed
      hover:transform hover:-translate-y-0.5
    `;

        const variants = {
            primary: `
        bg-[var(--primary)] text-white
        hover:bg-[var(--primary-dark)]
        shadow-md hover:shadow-lg
      `,
            secondary: `
        bg-transparent text-[var(--primary)]
        border-2 border-[var(--primary)]
        hover:bg-[var(--primary-light)]
      `,
            accent: `
        bg-[var(--accent)] text-white
        hover:bg-[var(--accent-dark)]
        shadow-md hover:shadow-lg
      `,
        };

        const sizes = {
            sm: 'px-4 py-2 text-sm',
            md: 'px-7 py-3 text-base',
            lg: 'px-10 py-4 text-lg',
        };

        return (
            <button
                ref={ref}
                className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
                {...props}
            >
                {children}
            </button>
        );
    }
);

Button.displayName = 'Button';

export default Button;
