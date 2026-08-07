import type { HTMLAttributes, ReactNode } from 'react';
import './Card.css';

export type CardVariant = 'default' | 'warning';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  children: ReactNode;
}

/**
 * Generic surface container used across the app. The `warning` variant
 * applies a muted warning background/border so limited-confidence content
 * (e.g. the knowledge-limited assistant message) is visually distinct from
 * normal responses.
 */
export function Card({ variant = 'default', className = '', children, ...rest }: CardProps) {
  const classes = ['card', `card--${variant}`, className].filter(Boolean).join(' ');
  return (
    <div className={classes} {...rest}>
      {children}
    </div>
  );
}
