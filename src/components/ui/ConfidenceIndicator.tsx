import './ConfidenceIndicator.css';

export type ConfidenceIndicatorLevel = 'low' | 'medium' | 'high';

export interface ConfidenceIndicatorProps {
  level: ConfidenceIndicatorLevel;
  label?: string;
}

const LEVEL_LABELS: Record<ConfidenceIndicatorLevel, string> = {
  low: 'Low confidence',
  medium: 'Medium confidence',
  high: 'High confidence',
};

/** Small badge communicating the confidence level of an assistant answer. */
export function ConfidenceIndicator({ level, label }: ConfidenceIndicatorProps) {
  return (
    <span className={`confidence-indicator confidence-indicator--${level}`}>
      <span className="confidence-indicator__dot" aria-hidden="true" />
      {label ?? LEVEL_LABELS[level]}
    </span>
  );
}
