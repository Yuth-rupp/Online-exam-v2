import { ShieldAlert, ShieldCheck } from 'lucide-react';

interface IntegrityMonitorBarProps {
  flagCount: number;
  onSimulateFlag: () => void;
}

export function IntegrityMonitorBar({ flagCount, onSimulateFlag }: IntegrityMonitorBarProps) {
  const hasFlags = flagCount > 0;
  return (
    <div className="pt-4 border-t border-[var(--border)] space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold font-display text-[var(--ink)] flex items-center gap-1.5">
          {hasFlags ? (
            <ShieldAlert className="w-3.5 h-3.5 text-[#F43F5E]" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
          )}
          Proctoring Status
        </p>
        <span
          className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-semibold tabular-nums ${
            hasFlags
              ? 'bg-[#F43F5E]/10 border-[#F43F5E]/30 text-[#BE123C] dark:text-[#FB7185]'
              : 'bg-[#10B981]/10 border-[#10B981]/30 text-[#047857] dark:text-[#34D399]'
          }`}
        >
          {flagCount} {flagCount === 1 ? 'flag' : 'flags'}
        </span>
      </div>
      <p className="text-[11px] text-[var(--muted)] leading-relaxed">
        Focus changes, fullscreen exits, and copy/paste actions are logged automatically to keep exams fair.
      </p>
      <button
        type="button"
        onClick={onSimulateFlag}
        className="w-full py-2 min-h-[40px] rounded-xl border border-[#F43F5E]/30 text-[#BE123C] dark:text-[#FB7185] text-[11px] font-semibold hover:bg-[#F43F5E]/10 cursor-pointer transition-colors"
      >
        Simulate Integrity Flag (Test)
      </button>
    </div>
  );
}
