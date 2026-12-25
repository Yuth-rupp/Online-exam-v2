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
          <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#F43F5E] text-white text-[9px] font-extrabold font-mono flex items-center justify-center tabular-nums border border-[var(--surface)]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={onClose} />
          <div className="absolute right-0 mt-2 w-80 sm:w-96 z-20 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[0_14px_36px_-10px_rgba(17,19,26,0.2)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between">
              <span className="text-xs font-bold font-display text-[var(--ink)]">
                Notifications ({unreadCount} unread)
              </span>
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-[11px] font-bold text-[var(--brand)] hover:underline cursor-pointer"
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
                      className={`w-full text-left px-4 py-3 hover:bg-[var(--surface-2)]/70 cursor-pointer transition-colors ${
                        isUnread ? 'bg-[var(--brand-soft)]/50' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-[var(--ink)]">{n.title}</p>
                        <span className="text-[10px] text-[var(--muted)] font-mono whitespace-nowrap tabular-nums">
                          {relativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{n.message}</p>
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
