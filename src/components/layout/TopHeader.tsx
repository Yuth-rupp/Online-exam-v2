import { Menu, Moon, Search, Sun, WifiOff } from 'lucide-react';
import type { ConnectionStatus, NotificationItem, SafeUser, UserPresence } from '../../types';
import { Breadcrumbs } from '../ui';
import { NotificationsDrawer } from './NotificationsDrawer';
import { UserProfileMenu } from './UserProfileMenu';

interface TopHeaderProps {
  breadcrumbs: Array<{ label: string; onClick?: () => void }>;
  pageTitle: string;
  connectionStatus: ConnectionStatus;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  notifOpen: boolean;
  onToggleNotif: () => void;
  onCloseNotif: () => void;
  onMarkAllRead: () => void;
  onMarkOneRead: (id: string) => void;
  user: SafeUser | null;
  presence?: UserPresence;
  userMenuOpen: boolean;
  onToggleUserMenu: () => void;
  onCloseUserMenu: () => void;
  onNavigate: (pageId: string) => void;
  onChangePassword: () => void;
  onLogout: () => void;
}

export function TopHeader({
  breadcrumbs,
  pageTitle,
  connectionStatus,
  darkMode,
  onToggleDarkMode,
  onOpenMobileMenu,
  onOpenCommandPalette,
  notifications,
  unreadCount,
  notifOpen,
  onToggleNotif,
  onCloseNotif,
  onMarkAllRead,
  onMarkOneRead,
  user,
  presence,
  userMenuOpen,
  onToggleUserMenu,
  onCloseUserMenu,
  onNavigate,
  onChangePassword,
  onLogout,
}: TopHeaderProps) {
  const connectionMeta = {
    live: {
      label: 'Live',
      dot: 'bg-[#0F172A]',
      className: 'bg-[#C8F560] text-[#0F172A]',
    },
    reconnecting: {
      label: 'Reconnecting',
      dot: 'bg-[#F59E0B]',
      className: 'bg-[#F59E0B]/12 text-[#B45309] dark:text-[#FBBF24] border border-[#F59E0B]/25',
    },
    offline: {
      label: 'Offline',
      dot: 'bg-[#F43F5E]',
      className: 'bg-[#F43F5E]/12 text-[#E11D48] dark:text-[#FB7185] border border-[#F43F5E]/25',
    },
  }[connectionStatus];

  return (
    <header className="no-print sticky top-0 z-20 h-[60px] glass-surface border-b border-[var(--border)] px-4 lg:px-6 flex items-center justify-between gap-4">
      {/* Left: Mobile Menu + Breadcrumb / Current Page Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden w-9 h-9 flex items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors shrink-0"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <div className="hidden sm:block">
            <Breadcrumbs items={breadcrumbs} />
          </div>
          <p className="sm:hidden text-sm font-bold font-display text-[var(--ink)] truncate">
            {pageTitle}
          </p>
        </div>
      </div>

      {/* Right: ⌘K Quick Search, Live Status Pill, Bell, Theme Toggle, Profile */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="inline-flex items-center gap-2 px-3 h-9 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/75 hover:bg-[var(--surface-2)] text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors whitespace-nowrap"
          aria-label="Open quick search"
        >
          <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Quick search...</span>
          <kbd className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--muted)]">
            ⌘K
          </kbd>
        </button>

        <div
          role="status"
          aria-live="polite"
          className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[11px] font-bold whitespace-nowrap ${connectionMeta.className}`}
        >
          {connectionStatus === 'offline' ? (
            <WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />
          ) : (
            <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
              {connectionStatus === 'live' && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#0F172A] opacity-40" />
              )}
              <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${connectionMeta.dot}`} />
            </span>
          )}
          <span>{connectionMeta.label}</span>
        </div>

        <NotificationsDrawer
          open={notifOpen}
          onToggle={onToggleNotif}
          onClose={onCloseNotif}
          notifications={notifications}
          unreadCount={unreadCount}
          user={user}
          onMarkAllRead={onMarkAllRead}
          onMarkOneRead={onMarkOneRead}
        />

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="w-9 h-9 flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {user && (
          <UserProfileMenu
            user={user}
            presence={presence}
            open={userMenuOpen}
            onToggle={onToggleUserMenu}
            onClose={onCloseUserMenu}
            onNavigate={onNavigate}
            onChangePassword={onChangePassword}
            onLogout={onLogout}
          />
        )}
      </div>
    </header>
  );
}
