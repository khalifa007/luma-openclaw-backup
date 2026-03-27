import { HTMLAttributes, forwardRef } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
    variant?: 'default' | 'hover' | 'double' | 'dashed' | 'accent' | 'blue' | 'green' | 'pink' | 'purple';
    padding?: 'sm' | 'md' | 'lg' | 'none';
    rotate?: 1 | 2 | 3 | 4;
}

const Card = forwardRef<HTMLDivElement, CardProps>(
    ({ className = '', variant = 'default', padding = 'md', rotate, children, ...props }, ref) => {
        const variants: Record<string, string> = {
            default: 'sketch-card',
            hover: 'sketch-card',
            double: 'sketch-card-double',
            dashed: 'sketch-card-dashed',
            accent: 'sketch-card-accent',
            blue: 'sketch-card-blue',
            green: 'sketch-card-green',
            pink: 'sketch-card-pink',
            purple: 'sketch-card-purple',
        };

        const paddings: Record<string, string> = {
            none: '',
            sm: 'p-4',
            md: 'p-6 md:p-8',
            lg: 'p-8 md:p-12',
        };

        const rotateClass = rotate ? `sketch-rotate-${rotate}` : '';

        return (
            <div
                ref={ref}
                className={`${variants[variant]} ${paddings[padding]} ${rotateClass} ${className}`}
                {...props}
            >
                {children}
            </div>
        );
    }
);

Card.displayName = 'Card';

export default Card;
