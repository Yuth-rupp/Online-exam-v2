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
    emerald: 'text-[#059669] dark:text-[#34D399]',
    amber: 'text-[#D97706] dark:text-[#FBBF24]',
    rose: 'text-[#E11D48] dark:text-[#FB7185]',
    lime: 'text-[#0F172A] dark:text-[#C8F560]',
  }[tone];

  const iconBg = {
    default: 'bg-[var(--surface-2)] text-[var(--muted)]',
    indigo: 'bg-[var(--brand-soft)] text-[var(--brand)]',
    purple: 'bg-[var(--brand-soft)] text-[var(--brand)]',
    emerald: 'bg-[#10B981]/12 text-[#059669] dark:text-[#34D399]',
    amber: 'bg-[#F59E0B]/12 text-[#D97706] dark:text-[#FBBF24]',
    rose: 'bg-[#F43F5E]/12 text-[#E11D48] dark:text-[#FB7185]',
    lime: 'bg-[#C8F560] text-[#0F172A]',
  }[tone];

  return (
    <div className="bento-card p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
        {icon && (
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
            {icon}
          </div>
        )}
      </div>
      <p className={`text-2xl sm:text-[1.75rem] font-bold tracking-tight mt-2.5 tabular-nums font-display ${toneClass}`}>
        {value}
      </p>
      {detail && <p className="text-xs text-[var(--muted)] mt-1.5 leading-snug">{detail}</p>}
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
    emerald: 'text-[#059669] dark:text-[#34D399]',
    amber: 'text-[#B45309] dark:text-[#FBBF24]',
    rose: 'text-[#E11D48] dark:text-[#FB7185]',
    indigo: 'text-[var(--brand)]',
    sky: 'text-[#0284C7] dark:text-[#38BDF8]',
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
    <div className="soft-card border-dashed p-8 sm:p-10 text-center">
      {illustration ? (
        <img
          src={ASSETS.emptyStates[illustration]}
          alt=""
          aria-hidden="true"
          className="w-32 h-22 mx-auto mb-3 select-none"
        />
      ) : icon ? (
        <div className="w-11 h-11 rounded-2xl bg-[var(--surface-2)] text-[var(--muted)] flex items-center justify-center mx-auto mb-3.5">
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-bold font-display text-[var(--ink)]">{title}</p>
      <p className="text-xs text-[var(--muted)] mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
