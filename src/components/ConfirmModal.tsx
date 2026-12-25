import React, { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from './ui';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  danger?: boolean;
  busy?: boolean;
  secondaryConfirmationText?: string;
  content?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  danger,
  busy = false,
  secondaryConfirmationText,
  content,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    containerRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;
  const resolvedTone = danger ? 'danger' : tone;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-[#0B0D14]/70"
      onClick={() => !busy && onCancel()}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[var(--elevated-shadow)] p-6 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                resolvedTone === 'danger'
                  ? 'bg-[#F43F5E]/12 text-[#E11D48] dark:text-[#FB7185]'
                  : 'bg-[var(--brand-soft)] text-[var(--brand)]'
              }`}
            >
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold font-display text-[var(--ink)]">{title}</h3>
              <p className="text-sm text-[var(--muted)] mt-1 leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-[var(--muted)] hover:text-[var(--ink)] min-w-[36px] min-h-[36px] rounded-xl hover:bg-[var(--surface-2)] flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {content && <div className="mt-4">{content}</div>}

        {secondaryConfirmationText && (
          <div className="mt-4 p-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs text-[var(--ink)] leading-relaxed">
            {secondaryConfirmationText}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={resolvedTone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={busy}
          >
            {busy ? 'Processing...' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
