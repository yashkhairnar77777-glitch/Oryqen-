import { useEffect, useState } from 'react';
import { AlertTriangle, ShieldCheck, X } from 'lucide-react';

interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  targetLabel: string;
  confirmLabel: string;
  intent: 'danger' | 'primary';
  isDemoMode: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  requireReason?: boolean;
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

export function ConfirmActionModal({
  open,
  title,
  description,
  targetLabel,
  confirmLabel,
  intent,
  isDemoMode,
  reasonLabel = 'Audit reason (required for server log)',
  reasonPlaceholder = 'Enter justification for administrative audit log...',
  requireReason = true,
  isSubmitting = false,
  onCancel,
  onConfirm,
}: ConfirmActionModalProps) {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setValidationError(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (requireReason && trimmed.length < 5) {
      setValidationError('Please enter at least 5 characters for the audit trail.');
      return;
    }
    setValidationError(null);
    await onConfirm(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-white/10 bg-[#0D1322] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
          <div className="flex items-center gap-3">
            {intent === 'danger' ? (
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
            ) : (
              <ShieldCheck className="h-5 w-5 shrink-0 text-blue-400" />
            )}
            <h3
              id="confirm-modal-title"
              className="font-display text-base font-semibold text-white"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-500"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          <p className="text-sm leading-relaxed text-slate-300">{description}</p>

          <div className="rounded-lg border border-white/[0.07] bg-[#070B14] px-3.5 py-2.5 text-xs text-slate-300">
            <span className="text-slate-500">Target record: </span>
            <span className="font-mono text-slate-100">{targetLabel}</span>
          </div>

          {isDemoMode ? (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200/90">
              Demo simulation mode: this confirms the UI workflow locally only. Live changes require a verified admin token and connected ORYQEN STUDY AI backend endpoint.
            </div>
          ) : (
            <div className="rounded-lg border border-blue-500/25 bg-blue-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-blue-200/90">
              Server-authorized action: this request will be verified with your Firebase ID token and recorded in the server audit log.
            </div>
          )}

          {requireReason && (
            <div>
              <label
                htmlFor="confirm-reason-input"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                {reasonLabel}
              </label>
              <textarea
                id="confirm-reason-input"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={reasonPlaceholder}
                className="w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
              {validationError && (
                <p className="mt-1.5 text-xs text-red-400">{validationError}</p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-white/[0.07] pt-4">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                intent === 'danger'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {isSubmitting ? 'Processing...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
