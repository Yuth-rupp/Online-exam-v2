import { Bell } from 'lucide-react';
import { relativeTime } from '../../lib/utils';
import type { NotificationItem, SafeUser } from '../../types';

interface NotificationsDrawerProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  user: SafeUser | null;
  onMarkAllRead: () => void;
  onMarkOneRead: (id: string) => void;
}

export function NotificationsDrawer({
  open,
  onToggle,
  onClose,
  notifications,
  unreadCount,
  user,
  onMarkAllRead,
  onMarkOneRead,
}: NotificationsDrawerProps) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        className="relative min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--coral)] text-[#17132B] text-[9px] font-extrabold font-mono flex items-center justify-center tabular-nums border border-[var(--surface)]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={onClose} />
          <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-2rem))] sm:w-96 z-20 bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-2">
              <span className="text-xs font-bold font-display text-[var(--ink)]">
                Notifications ({unreadCount} unread)
              </span>
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[44px] sm:min-h-[32px] px-2 -mr-2 text-[11px] font-bold text-[var(--brand)] hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border)]">
              {notifications.length === 0 ? (
                <p className="p-6 text-center text-xs text-[var(--muted)]">No notifications yet.</p>
              ) : (
                notifications.slice(0, 12).map((n) => {
                  const isUnread = user ? !n.readByUserIds.includes(user.id) : false;
                  return (
                    <button
                      type="button"
                      key={n.id}
                      onClick={() => onMarkOneRead(n.id)}
                      className={`w-full text-left px-4 py-3 min-h-[44px] hover:bg-[var(--surface-2)] cursor-pointer transition-colors ${
                        isUnread ? 'bg-[var(--brand-soft)]/50' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            aria-hidden="true"
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isUnread
                                ? 'bg-[var(--brand)]'
                                : 'border border-[var(--border-strong)] bg-transparent'
                            }`}
                          />
                          <p className="text-xs font-bold text-[var(--ink)] truncate">{n.title}</p>
                        </div>
                        <span className="text-[10px] text-[var(--muted)] font-mono whitespace-nowrap tabular-nums shrink-0">
                          {relativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--muted)] mt-0.5 pl-4 leading-relaxed">{n.message}</p>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
