import { Menu, Moon, Search, Sun, Wifi, WifiOff } from 'lucide-react';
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
  // Honest, unboxed connection readout (icon + word, no decorative pulse, reserves lime for primary actions)
  const connectionMeta = {
    live: {
      label: 'Live',
      color: 'text-[var(--mint-ink)]',
      Icon: Wifi,
    },
    reconnecting: {
      label: 'Reconnecting',
      color: 'text-[var(--amber-ink)]',
      Icon: Wifi,
    },
    offline: {
      label: 'Offline',
      color: 'text-[var(--coral-ink)]',
      Icon: WifiOff,
    },
  }[connectionStatus];
  const ConnIcon = connectionMeta.Icon;

  return (
    <header className="no-print sticky top-0 z-20 h-[60px] bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4">
      {/* Left: Mobile Menu + Breadcrumb / Page Title */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors shrink-0"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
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

      {/* Right: Quick Search, Unboxed Live Status, Notifications, Theme Toggle, Profile */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="inline-flex items-center justify-center gap-2 px-2.5 sm:px-3 min-w-[44px] min-h-[44px] sm:min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors whitespace-nowrap"
          aria-label="Open quick search"
        >
          <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Quick search</span>
          <kbd className="hidden sm:inline font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--muted)]">
            ⌘K
          </kbd>
        </button>

        <span
          role="status"
          aria-live="polite"
          className={`hidden sm:inline-flex items-center gap-1.5 px-2 text-xs font-semibold whitespace-nowrap ${connectionMeta.color}`}
        >
          <ConnIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{connectionMeta.label}</span>
        </span>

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
          className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {darkMode ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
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
