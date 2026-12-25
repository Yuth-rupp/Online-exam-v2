import { ArrowLeft, Check, Clock, CloudOff, Focus, LayoutGrid, Maximize2, Send } from 'lucide-react';
import { formatCountdown } from '../../lib/utils';
import { Badge, Button } from '../ui';

export type SaveStatus = 'saved' | 'saving' | 'offline';

interface ExamHeaderTimerProps {
  examTitle: string;
  handshakeKey: string;
  trustScore: number;
  timeLeft: number;
  totalDurationSeconds?: number;
  saveStatus: SaveStatus;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onExit: () => void;
  onFullscreen: () => void;
  onOpenSubmit: () => void;
  onOpenNavigator?: () => void;
}

export function ExamHeaderTimer({
  examTitle,
  handshakeKey,
  trustScore,
  timeLeft,
  totalDurationSeconds = 2700,
  saveStatus,
  focusMode = false,
  onToggleFocusMode,
  onExit,
  onFullscreen,
  onOpenSubmit,
  onOpenNavigator,
}: ExamHeaderTimerProps) {
  const ratio = totalDurationSeconds > 0 ? timeLeft / totalDurationSeconds : 1;
  const isCritical = ratio <= 0.05 || timeLeft <= 60;
  const isWarning = !isCritical && ratio <= 0.2;

  const timerClass = isCritical
    ? 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#BE123C] dark:text-[#FB7185]'
    : isWarning
      ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FBBF24]'
      : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink)]';

  return (
    <header className="sticky top-0 z-20 h-[60px] px-3 sm:px-5 glass-surface border-b border-[var(--border)] flex items-center justify-between gap-2 sm:gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        {!focusMode && (
          <>
            <button
              type="button"
              onClick={onExit}
              className="h-9 px-2.5 rounded-xl text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Exit</span>
            </button>
            <span className="hidden sm:inline h-4 w-px bg-[var(--border)]" aria-hidden="true" />
          </>
        )}
        <span className="hidden md:inline-flex shrink-0">
          <Badge variant="lime" dot>Live</Badge>
        </span>
        <p className="text-xs sm:text-sm font-bold font-display text-[var(--ink)] truncate">
          {examTitle}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          aria-live="polite"
          className={`hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border ${
            saveStatus === 'offline'
              ? 'border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FBBF24]'
              : saveStatus === 'saving'
                ? 'border-[var(--brand)]/25 bg-[var(--brand-soft)] text-[var(--brand)]'
                : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted)]'
          }`}
        >
          {saveStatus === 'offline' ? (
            <CloudOff className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Check className="w-3 h-3 text-[#10B981]" aria-hidden="true" />
          )}
          {saveStatus === 'offline'
            ? 'Offline Queued'
            : saveStatus === 'saving'
              ? 'Saving...'
              : 'Saved'}
        </span>

        {!focusMode && (
          <span
            title={`Handshake Key ${handshakeKey} · Trust ${trustScore}%`}
            className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[var(--muted)] px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)]"
          >
            Key {handshakeKey} · {trustScore}%
          </span>
        )}

        {onToggleFocusMode && (
          <button
            type="button"
            onClick={onToggleFocusMode}
            aria-pressed={focusMode}
            title={focusMode ? 'Exit Focus Mode' : 'Enter Focus Mode'}
            className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
              focusMode
                ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]'
            }`}
          >
            <Focus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{focusMode ? 'Focus On' : 'Focus'}</span>
          </button>
        )}

        {onOpenNavigator && (
          <button
            type="button"
            onClick={onOpenNavigator}
            aria-label="Open question navigator"
            className={`${focusMode ? 'flex' : 'lg:hidden flex'} w-9 h-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors`}
          >
            <LayoutGrid className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {!focusMode && (
          <button
            type="button"
            onClick={onFullscreen}
            aria-label="Enter fullscreen mode"
            title="Enter fullscreen"
            className="hidden sm:flex w-9 h-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        <div
          role="timer"
          aria-live="off"
          aria-label={`Time remaining ${formatCountdown(timeLeft)}`}
          className={`flex items-center gap-1.5 px-3 h-9 rounded-xl border font-mono text-xs sm:text-sm font-bold tabular-nums transition-colors ${timerClass}`}
        >
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {formatCountdown(timeLeft)}
        </div>

        <Button size="sm" onClick={onOpenSubmit}>
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Submit</span>
        </Button>
      </div>
    </header>
  );
}
