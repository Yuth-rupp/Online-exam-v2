import React from 'react';
import { ChevronLeft, ChevronRight, Settings, ShieldCheck } from 'lucide-react';
import { resolveAvatar } from '../../lib/assets';
import { SETTINGS_PAGE_BY_ROLE } from '../../lib/routes';
import { roleLabel } from '../../lib/utils';
import type { SafeUser, UserPresence } from '../../types';
import { Avatar } from '../ui';

export interface NavItem {
  id: string;
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface SidebarNavProps {
  platformName: string;
  user: SafeUser | null;
  groupedNav: Array<{ section: string; items: NavItem[] }>;
  activePage: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate: (pageId: string) => void;
  presence?: UserPresence;
}

export function SidebarNav({
  platformName,
  user,
  groupedNav,
  activePage,
  collapsed,
  onToggleCollapse,
  onNavigate,
  presence,
}: SidebarNavProps) {
  const avatarSrc = resolveAvatar(user);
  const settingsPageId = user ? SETTINGS_PAGE_BY_ROLE[user.role] : null;
  const onSettings = settingsPageId === activePage;

  // Lime highlight is reserved strictly for the single highest-priority badge item
  let highestBadgeItemId: string | null = null;
  let highestBadgeCount = 0;
  for (const group of groupedNav) {
    for (const item of group.items) {
      if (item.badge && item.badge > highestBadgeCount) {
        highestBadgeCount = item.badge;
        highestBadgeItemId = item.id;
      }
    }
  }

  return (
    <div className="flex flex-col h-full bg-[var(--surface)] border-r border-[var(--border)]">
      {/* Brand Lockup — clean wordmark with plain role subtitle (zero pill clutter) */}
      <div className="h-[60px] px-4 flex items-center justify-between border-b border-[var(--border)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[var(--brand)] text-white dark:text-[#100D1F] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold font-display text-[var(--ink)] truncate leading-tight">
                {platformName}
              </p>
              {user && (
                <p className="text-[11px] font-medium text-[var(--muted)] truncate leading-tight">
                  {roleLabel(user.role)}
                </p>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden lg:flex w-8 h-8 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Navigation Groups — flat rows with signature exam-bubble indicator (never color alone) */}
      <nav className="flex-1 p-3 space-y-5 overflow-y-auto" aria-label="Primary navigation">
        {groupedNav.map((group) => (
          <div key={group.section} className="space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 text-[11px] font-semibold text-[var(--muted)]">
                {group.section}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              const isPrimaryBadge = Boolean(item.badge && item.id === highestBadgeItemId);
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(item.id)}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 min-h-[44px] sm:min-h-[40px] rounded-xl text-[13px] transition-colors duration-150 cursor-pointer press-lift ${
                    active
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] font-bold border border-[var(--brand-border)]'
                      : 'text-[var(--muted)] font-medium border border-transparent hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
                  } ${collapsed ? 'justify-center px-0' : ''}`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        active
                          ? 'bg-[var(--brand)] border-[var(--brand)] text-white dark:text-[#100D1F]'
                          : 'bg-transparent border-[var(--border-strong)] text-current'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && item.badge ? (
                    <span
                      className={`min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-mono tabular-nums font-bold inline-flex items-center justify-center ${
                        isPrimaryBadge
                          ? 'bg-[#C8F560] text-[#17132B] border border-[#17132B]/20'
                          : 'bg-[var(--surface-2)] text-[var(--ink)] border border-[var(--border)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Pinned User Profile Footer */}
      {user && (
        <div className="p-3 border-t border-[var(--border)] shrink-0">
          <button
            type="button"
            onClick={() => settingsPageId && onNavigate(settingsPageId)}
            title={collapsed ? `${user.fullName} — Account Settings` : 'Open Account Settings'}
            className={`w-full flex items-center gap-2.5 p-2 min-h-[44px] rounded-xl border transition-colors duration-150 cursor-pointer text-left ${
              onSettings
                ? 'border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--ink)]'
                : 'border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-2)] text-[var(--ink)]'
            } ${collapsed ? 'justify-center' : ''}`}
          >
            <Avatar src={avatarSrc} name={user.fullName} presence={presence?.status || 'online'} size="sm" />
            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--ink)] truncate">{user.fullName}</p>
                  <p className="text-[11px] font-mono text-[var(--muted)] truncate tabular-nums">
                    {user.institutionalId}
                  </p>
                </div>
                <Settings className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
