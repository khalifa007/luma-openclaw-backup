import { HTMLAttributes, forwardRef } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
    variant?: 'default' | 'hover';
    padding?: 'sm' | 'md' | 'lg';
}

const Card = forwardRef<HTMLDivElement, CardProps>(
    ({ className = '', variant = 'default', padding = 'md', children, ...props }, ref) => {
        const baseStyles = `
      bg-[var(--bg-card)] rounded-[24px]
      border border-[var(--border)]
    `;

        const variants = {
            default: 'shadow-[var(--shadow-kawaii)]',
            hover: 'shadow-[var(--shadow-kawaii)] hover:shadow-[var(--shadow-lg)] transition-shadow duration-300',
        };

        const paddings = {
            sm: 'p-4',
            md: 'p-6 md:p-8',
            lg: 'p-8 md:p-12',
        };

        return (
            <div
                ref={ref}
                className={`${baseStyles} ${variants[variant]} ${paddings[padding]} ${className}`}
                {...props}
            >
                {children}
            </div>
        );
    }
);

Card.displayName = 'Card';

export default Card;
