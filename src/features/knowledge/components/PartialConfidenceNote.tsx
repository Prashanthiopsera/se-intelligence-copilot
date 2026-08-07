import { Alert } from '../../../components/ui/Alert';
import { WarningIcon } from '../../../components/ui/WarningIcon';
import './PartialConfidenceNote.css';

export const PARTIAL_CONFIDENCE_MESSAGE =
  'This answer has limited supporting documentation — please verify.';

/**
 * Inline note rendered alongside a `partial` confidence CitedAnswer — the
 * RAG system found some supporting citations, but overall confidence (or
 * citation count) fell short of the normal threshold.
 */
export function PartialConfidenceNote() {
  return (
    <Alert
      variant="warning"
      role="status"
      icon={<WarningIcon />}
      className="partial-confidence-note"
    >
      {PARTIAL_CONFIDENCE_MESSAGE}
    </Alert>
  );
}
