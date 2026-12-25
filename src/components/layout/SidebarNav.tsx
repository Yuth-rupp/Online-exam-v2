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

  return (
    <div className="flex flex-col h-full bg-[var(--surface)] border-r border-[var(--border)]">
      {/* Brand Lockup */}
      <div className="h-[60px] px-4 flex items-center justify-between border-b border-[var(--border)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-[14px] font-bold font-display text-[var(--ink)] truncate leading-tight">
                {platformName}
              </p>
              <p className="text-[11px] font-medium text-[var(--muted)] truncate">
                {user ? roleLabel(user.role) : 'Workspace'}
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden lg:flex p-1.5 w-7 h-7 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 p-3 space-y-5 overflow-y-auto" aria-label="Primary navigation">
        {groupedNav.map((group) => (
          <div key={group.section} className="space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 text-[11px] font-medium text-[var(--muted)]">
                {group.section}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(item.id)}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 min-h-[40px] rounded-xl text-[13px] font-medium transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && item.badge ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#C8F560] text-[#0F172A] text-[10px] font-mono tabular-nums font-bold">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Pinned User Profile Card */}
      {user && (
        <div className="p-3 border-t border-[var(--border)] shrink-0">
          <button
            type="button"
            onClick={() => settingsPageId && onNavigate(settingsPageId)}
            title={collapsed ? `${user.fullName} — Account Settings` : 'Open Account Settings'}
            className={`w-full flex items-center gap-2.5 p-2 rounded-xl transition-colors duration-150 cursor-pointer text-left ${
              onSettings
                ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                : 'hover:bg-[var(--surface-2)] text-[var(--ink)]'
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
                <Settings className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
