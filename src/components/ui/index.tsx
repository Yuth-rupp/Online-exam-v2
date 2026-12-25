import React, { useEffect, useRef } from 'react';
import { ChevronRight, Loader2, X } from 'lucide-react';
import { getInitials } from '../../lib/utils';
import type { PresenceStatus } from '../../types';

// ---------------------------------------------------------------------------
// Button & IconButton (crisp rounded-xl geometry, smooth 150ms micro-interactions)
// ---------------------------------------------------------------------------
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success' | 'lime';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  disabled,
  children,
  ...props
}: ButtonProps) {
  const variants = {
    primary:
      'bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white border border-transparent shadow-xs press-lift',
    lime: 'bg-[#C8F560] hover:bg-[#BBE850] text-[#0F172A] border border-[#0F172A]/10 press-lift',
    secondary:
      'bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--ink)] border border-[var(--border)] press-lift',
    danger: 'bg-[#F43F5E] hover:bg-[#E11D48] text-white border border-transparent press-lift',
    success: 'bg-[#10B981] hover:bg-[#059669] text-white border border-transparent press-lift',
    ghost: 'bg-transparent hover:bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)] border border-transparent press-lift',
  }[variant];

  const sizes = {
    sm: 'px-3.5 py-2 text-xs min-h-[38px] sm:min-h-[36px] rounded-xl',
    md: 'px-4 py-2.5 text-xs sm:text-[13px] min-h-[44px] sm:min-h-[40px] rounded-xl',
    lg: 'px-5 py-3 text-sm min-h-[48px] sm:min-h-[44px] rounded-xl',
  }[size];

  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${variants} ${sizes} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-xl text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors duration-150 cursor-pointer ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Card & StatCard (calm 1px solid surfaces, rounded-2xl)
// ---------------------------------------------------------------------------
export function Card({
  className = '',
  highlight = false,
  children,
}: {
  className?: string;
  highlight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`soft-card ${
        highlight ? 'border-[var(--brand-border)] ring-1 ring-[var(--brand-soft)]' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  trend,
  detail,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  trend?: { text: string; positive?: boolean };
  detail?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'lime';
}) {
  const toneClass = {
    default: 'text-[var(--ink)]',
    indigo: 'text-[var(--brand)]',
    emerald: 'text-[#059669] dark:text-[#34D399]',
    amber: 'text-[#D97706] dark:text-[#FBBF24]',
    rose: 'text-[#E11D48] dark:text-[#FB7185]',
    lime: 'text-[#0F172A] dark:text-[#C8F560]',
  }[tone];

  return (
    <div className="bento-card p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
        {icon ? (
          <div className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--muted)] flex items-center justify-center shrink-0">
            {icon}
          </div>
        ) : trend ? (
          <span
            className={`text-[11px] font-semibold font-mono tabular-nums ${
              trend.positive === false
                ? 'text-[#E11D48] dark:text-[#FB7185]'
                : 'text-[#059669] dark:text-[#34D399]'
            }`}
          >
            {trend.text}
          </span>
        ) : null}
      </div>
      <p className={`text-2xl sm:text-[1.75rem] font-bold tracking-tight mt-2.5 tabular-nums font-display ${toneClass}`}>
        {value}
      </p>
      {detail && <p className="text-xs text-[var(--muted)] mt-1.5 leading-snug">{detail}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Badge (subtle semantic pill, lime reserved strictly for live/active indicators)
// ---------------------------------------------------------------------------
type BadgeTone = 'emerald' | 'amber' | 'rose' | 'indigo' | 'brand' | 'sky' | 'slate' | 'lime';

export function Badge({
  tone,
  variant,
  dot = false,
  icon,
  children,
}: {
  tone?: BadgeTone;
  variant?: BadgeTone;
  dot?: boolean;
  icon?: React.ReactNode;
  brutal?: boolean;
  children: React.ReactNode;
}) {
  const resolved: BadgeTone = variant ?? tone ?? 'slate';

  if (resolved === 'lime') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#C8F560] text-[#0F172A] whitespace-nowrap">
        {dot && <span className="w-1.5 h-1.5 rounded-full bg-[#0F172A] shrink-0" aria-hidden="true" />}
        {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
        {children}
      </span>
    );
  }

  const key = resolved === 'brand' ? 'indigo' : resolved;
  const map = {
    emerald: 'bg-[#10B981]/12 text-[#059669] dark:text-[#34D399] border-[#10B981]/20',
    amber: 'bg-[#F59E0B]/12 text-[#B45309] dark:text-[#FBBF24] border-[#F59E0B]/25',
    rose: 'bg-[#F43F5E]/12 text-[#E11D48] dark:text-[#FB7185] border-[#F43F5E]/25',
    indigo: 'bg-[var(--brand-soft)] text-[var(--brand)] border-[var(--brand-border)]',
    sky: 'bg-[#0EA5E9]/12 text-[#0284C7] dark:text-[#38BDF8] border-[#0EA5E9]/25',
    slate: 'bg-[var(--surface-2)] text-[var(--muted)] border-[var(--border)]',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap ${map[key]}`}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />}
      {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Tabs (clean segmented control)
// ---------------------------------------------------------------------------
export function Tabs<T extends string>({
  tabs,
  items,
  value,
  onChange,
  ariaLabel = 'Filter tabs',
}: {
  tabs?: Array<{ id: T; label: string; count?: number }>;
  items?: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  const list = tabs ?? items ?? [];
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-1 border border-[var(--border)] bg-[var(--surface-2)] rounded-xl p-1 overflow-x-auto max-w-full"
    >
      {list.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`px-3.5 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
              active
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {tab.label}
            {typeof tab.count === 'number' && (
              <span className="ml-1.5 font-mono tabular-nums text-[11px] text-[var(--muted)]">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal with Escape handling + focus management
// ---------------------------------------------------------------------------
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  size,
  maxWidth,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg';
  maxWidth?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    containerRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevActive?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const widthClass =
    maxWidth ||
    (size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D14]/70 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${widthClass} bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[var(--elevated-shadow)] overflow-hidden max-h-[92vh] flex flex-col focus:outline-none`}
      >
        <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold font-display text-[var(--ink)] truncate">{title}</h2>
            {subtitle && <p className="text-xs text-[var(--muted)] mt-0.5">{subtitle}</p>}
          </div>
          <IconButton label="Close dialog" onClick={onClose}>
            <X className="w-4 h-4" />
          </IconButton>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-[var(--border)] bg-[var(--surface-2)]/40">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Avatar with live presence dot
// ---------------------------------------------------------------------------
export function Avatar({
  src,
  name,
  presence,
  size = 'md',
}: {
  src?: string | null;
  name: string;
  presence?: PresenceStatus;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeClass = {
    sm: 'w-7 h-7 text-[10px]',
    md: 'w-9 h-9 text-xs',
    lg: 'w-12 h-12 text-sm',
  }[size];

  const dotColor = presence
    ? {
        online: 'bg-[#10B981]',
        in_exam: 'bg-[#C8F560]',
        idle: 'bg-[#F59E0B]',
        disconnected: 'bg-[#94A3B8]',
      }[presence]
    : null;

  return (
    <div className="relative inline-flex shrink-0">
      {src ? (
        <img
          src={src}
          alt={name}
          className={`${sizeClass} rounded-full object-cover object-top border border-[var(--border)]`}
        />
      ) : (
        <div
          className={`${sizeClass} rounded-full bg-[var(--brand-soft)] text-[var(--brand)] font-bold font-display flex items-center justify-center`}
          aria-hidden="true"
        >
          {getInitials(name)}
        </div>
      )}
      {dotColor && (
        <span
          title={`Status: ${presence?.replace('_', ' ')}`}
          aria-label={`Presence ${presence?.replace('_', ' ')}`}
          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--surface)] ${dotColor}`}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ProgressRing (SVG circular indicator for risk/trust/progress)
// ---------------------------------------------------------------------------
export function ProgressRing({
  value,
  size = 44,
  stroke = 4,
  tone = 'indigo',
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  tone?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'lime';
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  const color = {
    indigo: '#6C3BFF',
    emerald: '#10B981',
    amber: '#F59E0B',
    rose: '#F43F5E',
    lime: '#C8F560',
  }[tone];

  return (
    <div
      className="inline-flex items-center gap-2"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || 'Progress'}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-[var(--surface-2)]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <span className="text-xs font-mono font-semibold tabular-nums text-[var(--ink)]">{pct}%</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Skeleton, ErrorState, Breadcrumbs, Tooltip
// ---------------------------------------------------------------------------
export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading content">
      <div className="space-y-2">
        <div className="h-3 w-32 rounded-lg bg-[var(--surface-2)]" />
        <div className="h-8 w-72 rounded-xl bg-[var(--surface-2)]" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-[var(--surface-2)]" />
        ))}
      </div>
      <div className="h-64 rounded-2xl bg-[var(--surface-2)]" />
    </div>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="bg-[#F43F5E]/8 border border-[#F43F5E]/25 rounded-2xl p-6 text-center space-y-3"
    >
      <p className="text-sm font-bold font-display text-[#E11D48] dark:text-[#FB7185]">{title}</p>
      <p className="text-xs text-[var(--muted)] max-w-md mx-auto leading-relaxed">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try Again
        </Button>
      )}
    </div>
  );
}

export function Breadcrumbs({ items }: { items: Array<{ label: string; onClick?: () => void }> }) {
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
      {items.map((item, idx) => (
        <React.Fragment key={item.label}>
          {idx > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-50" aria-hidden="true" />}
          {item.onClick ? (
            <button
              type="button"
              onClick={item.onClick}
              className="hover:text-[var(--ink)] cursor-pointer transition-colors"
            >
              {item.label}
            </button>
          ) : (
            <span className="text-[var(--ink)] font-semibold">{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

export function Tooltip({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <span className="relative group inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] text-[#F8FAFC] border border-white/10 text-[11px] font-medium whitespace-nowrap z-30 shadow-md"
      >
        {text}
      </span>
    </span>
  );
}
