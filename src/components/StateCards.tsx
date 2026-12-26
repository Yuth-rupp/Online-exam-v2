import React from 'react';
import { ASSETS } from '../lib/assets';

interface KpiCardProps {
  label: string;
  value: string | number;
  detail?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'indigo' | 'purple' | 'emerald' | 'amber' | 'rose' | 'lime';
}

export function KpiCard({ label, value, detail, icon, tone = 'default' }: KpiCardProps) {
  const toneClass = {
    default: 'text-[var(--ink)]',
    indigo: 'text-[var(--brand)]',
    purple: 'text-[var(--brand)]',
    emerald: 'text-[var(--mint-ink)]',
    amber: 'text-[var(--amber-ink)]',
    rose: 'text-[var(--coral-ink)]',
    lime: 'text-[#17132B] dark:text-[#C8F560]',
  }[tone];

  const isLime = tone === 'lime';

  return (
    <div
      className={`rounded-2xl p-5 border transition-colors duration-150 ${
        isLime
          ? 'bg-[#C8F560] border-[#17132B]/20 text-[#17132B]'
          : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--brand-border)]'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className={`text-xs font-semibold ${isLime ? 'text-[#17132B]/80' : 'text-[var(--muted)]'}`}>
          {label}
        </p>
        {icon && (
          <span
            aria-hidden="true"
            className={`shrink-0 ${isLime ? 'text-[#17132B]' : 'text-[var(--muted)]'}`}
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className={`text-2xl sm:text-[1.75rem] font-bold tracking-tight mt-2 tabular-nums font-display ${
          isLime ? 'text-[#17132B]' : toneClass
        }`}
      >
        {value}
      </p>
      {detail && (
        <p
          className={`text-xs mt-1.5 leading-snug ${
            isLime ? 'text-[#17132B]/80' : 'text-[var(--muted)]'
          }`}
        >
          {detail}
        </p>
      )}
    </div>
  );
}

export function StatusText({
  tone,
  children,
}: {
  tone: 'emerald' | 'amber' | 'rose' | 'indigo' | 'sky' | 'slate';
  children: React.ReactNode;
}) {
  const map = {
    emerald: 'text-[var(--mint-ink)]',
    amber: 'text-[var(--amber-ink)]',
    rose: 'text-[var(--coral-ink)]',
    indigo: 'text-[var(--brand)]',
    sky: 'text-[#0369A1] dark:text-[#7DD3FC]',
    slate: 'text-[var(--muted)]',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${map[tone]}`}>
      {children}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  illustration,
  action,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  illustration?: 'no_exams' | 'all_graded' | 'clean_audit';
  action?: React.ReactNode;
}) {
  return (
    <div className="soft-card border-dashed border-[var(--border-strong)] p-8 sm:p-10 text-center">
      {illustration ? (
        <img
          src={ASSETS.emptyStates[illustration]}
          alt=""
          aria-hidden="true"
          className="w-32 h-22 mx-auto mb-3 select-none"
        />
      ) : icon ? (
        <div className="w-11 h-11 rounded-full border-[1.5px] border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--muted)] flex items-center justify-center mx-auto mb-3.5">
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-bold font-display text-[var(--ink)]">{title}</p>
      <p className="text-xs text-[var(--muted)] mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
