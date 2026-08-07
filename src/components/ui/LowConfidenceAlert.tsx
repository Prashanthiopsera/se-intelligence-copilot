import { Alert } from './Alert';
import { WarningIcon } from './WarningIcon';

export interface LowConfidenceAlertProps {
  message: string;
  className?: string;
}

/**
 * Alert banner used whenever an AI feature (knowledge assistant, prospect
 * research, etc.) must communicate that it has low or no confidence in its
 * result rather than fabricate an answer. Always rendered with role="alert"
 * so assistive technology announces it immediately.
 */
export function LowConfidenceAlert({ message, className = '' }: LowConfidenceAlertProps) {
  return (
    <Alert variant="warning" role="alert" icon={<WarningIcon />} className={className}>
      <p className="low-confidence-alert__message" style={{ margin: 0 }}>
        {message}
      </p>
    </Alert>
  );
}
