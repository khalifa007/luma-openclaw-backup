'use client';

import { ButtonHTMLAttributes, forwardRef } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'accent' | 'outline' | 'dark' | 'danger';
    size?: 'sm' | 'md' | 'lg' | 'icon';
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className = '', variant = 'primary', size = 'md', children, ...props }, ref) => {
        const baseStyles = 'btn-sketch';

        const variants: Record<string, string> = {
            primary: 'btn-sketch-primary',
            secondary: 'btn-sketch-outline',
            accent: 'btn-sketch-accent',
            outline: 'btn-sketch-outline',
            dark: 'btn-sketch-dark',
            danger: 'btn-sketch-danger',
        };

        const sizes: Record<string, string> = {
            icon: 'text-base px-2.5 py-1.5',
            sm: 'text-base px-4 py-2',
            md: 'text-lg px-7 py-3',
            lg: 'text-xl px-10 py-4',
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
