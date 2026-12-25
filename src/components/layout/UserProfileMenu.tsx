import { Lock, LogOut, Settings } from 'lucide-react';
import { resolveAvatar } from '../../lib/assets';
import { SETTINGS_PAGE_BY_ROLE } from '../../lib/routes';
import type { SafeUser, UserPresence } from '../../types';
import { Avatar } from '../ui';

interface UserProfileMenuProps {
  user: SafeUser;
  presence?: UserPresence;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onNavigate: (pageId: string) => void;
  onChangePassword: () => void;
  onLogout: () => void;
}

export function UserProfileMenu({
  user,
  presence,
  open,
  onToggle,
  onClose,
  onNavigate,
  onChangePassword,
  onLogout,
}: UserProfileMenuProps) {
  const avatarSrc = resolveAvatar(user);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-label="User menu"
        aria-expanded={open}
        className="flex items-center gap-2 p-1 min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] justify-center rounded-xl hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
      >
        <Avatar src={avatarSrc} name={user.fullName} presence={presence?.status || 'online'} size="sm" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={onClose} />
          <div className="absolute right-0 mt-2 w-60 z-20 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[0_14px_36px_-10px_rgba(17,19,26,0.2)] p-2 text-xs">
            <div className="px-3 py-2.5 border-b border-[var(--border)] mb-1">
              <p className="font-bold font-display text-[var(--ink)] truncate">{user.fullName}</p>
              <p className="font-mono text-[11px] text-[var(--muted)] tabular-nums">{user.institutionalId}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate(SETTINGS_PAGE_BY_ROLE[user.role]);
              }}
              className="w-full text-left px-3 py-2.5 min-h-[44px] sm:min-h-[40px] rounded-xl text-[var(--ink)] hover:bg-[var(--surface-2)] flex items-center gap-2.5 font-semibold cursor-pointer transition-colors"
            >
              <Settings className="w-3.5 h-3.5 text-[var(--muted)]" />
              Account &amp; Preferences
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onChangePassword();
              }}
              className="w-full text-left px-3 py-2.5 min-h-[44px] sm:min-h-[40px] rounded-xl text-[var(--ink)] hover:bg-[var(--surface-2)] flex items-center gap-2.5 font-semibold cursor-pointer transition-colors"
            >
              <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
              Change Password
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="w-full text-left px-3 py-2.5 min-h-[44px] sm:min-h-[40px] rounded-xl hover:bg-[#F43F5E]/10 text-[#BE123C] dark:text-[#FB7185] flex items-center gap-2.5 font-semibold cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
