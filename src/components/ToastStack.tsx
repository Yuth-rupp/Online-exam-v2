import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastStack() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] sm:w-full pointer-events-none no-print">
      {toasts.map((toast) => {
        const iconMap = {
          success: <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />,
          warning: <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" aria-hidden="true" />,
          critical: <ShieldAlert className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />,
          info: <Info className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" aria-hidden="true" />,
        };
        const borderMap = {
          success: 'border-[#10B981]/30',
          warning: 'border-[#F59E0B]/35',
          critical: 'border-[#F43F5E]/35',
          info: 'border-[var(--border)]',
        };

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto bg-[var(--surface)] border ${borderMap[toast.severity]} rounded-2xl p-3.5 shadow-[var(--elevated-shadow)] flex items-start gap-3 transition-all`}
          >
            {iconMap[toast.severity]}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[var(--ink)]">{toast.title}</p>
              <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{toast.message}</p>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-[var(--muted)] hover:text-[var(--ink)] p-1 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
