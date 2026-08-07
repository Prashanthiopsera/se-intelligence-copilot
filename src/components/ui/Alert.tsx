import type { ReactNode } from 'react';
import './Alert.css';

export type AlertVariant = 'info' | 'warning' | 'error';
export type AlertRole = 'alert' | 'status';

export interface AlertProps {
  variant?: AlertVariant;
  /**
   * ARIA role for the alert region. Use `alert` for content that must
   * interrupt and be announced immediately by assistive technology (e.g.
   * the knowledge-limited banner), and `status` for lower-urgency inline
   * notes.
   */
  role?: AlertRole;
  icon?: ReactNode;
  title?: string;
  children: ReactNode;
  className?: string;
}

export function Alert({
  variant = 'info',
  role = 'status',
  icon,
  title,
  children,
  className = '',
}: AlertProps) {
  const classes = ['alert', `alert--${variant}`, className].filter(Boolean).join(' ');
  return (
    <div className={classes} role={role} aria-live={role === 'alert' ? 'assertive' : 'polite'}>
      {icon && (
        <span className="alert__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <div className="alert__body">
        {title && <p className="alert__title">{title}</p>}
        <div className="alert__content">{children}</div>
      </div>
    </div>
  );
}
