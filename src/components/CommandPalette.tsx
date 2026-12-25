import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, KeyRound, LogIn, LogOut, Moon, Search, Sun } from 'lucide-react';
import { useAuthSession } from '../context/AuthSessionContext';
import { getRoutesForRole } from '../lib/routes';

export function CommandPalette() {
  const {
    user,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActivePage,
    toggleDarkMode,
    darkMode,
    openAuthModal,
    logout,
  } = useAuthSession();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCommandPaletteOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const actions = useMemo(() => {
    const items: Array<{
      id: string;
      group: string;
      label: string;
      hint?: string;
      icon: React.ReactNode;
      run: () => void;
    }> = [];

    if (user) {
      for (const route of getRoutesForRole(user.role)) {
        items.push({
          id: `nav-${route.pageId}`,
          group: 'Navigate',
          label: route.title,
          hint: route.section,
          icon: <ArrowRight className="w-3.5 h-3.5" />,
          run: () => setActivePage(route.pageId),
        });
      }
    }

    items.push({
      id: 'act-theme',
      group: 'Preferences',
      label: darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      icon: darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />,
      run: toggleDarkMode,
    });

    if (user) {
      items.push({
        id: 'act-password',
        group: 'Account',
        label: 'Change Password',
        icon: <KeyRound className="w-3.5 h-3.5" />,
        run: () => openAuthModal('password'),
      });
      items.push({
        id: 'act-logout',
        group: 'Account',
        label: 'Sign Out',
        icon: <LogOut className="w-3.5 h-3.5" />,
        run: () => void logout(),
      });
    } else {
      items.push({
        id: 'act-login',
        group: 'Account',
        label: 'Sign In',
        icon: <LogIn className="w-3.5 h-3.5" />,
        run: () => openAuthModal('login'),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)
    );
  }, [user, query, darkMode, setActivePage, toggleDarkMode, openAuthModal, logout]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-[#0B0D14]/70 flex items-start justify-center pt-[12vh] p-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[var(--elevated-shadow)] overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={user ? 'Jump to any page or action...' : 'Search commands...'}
            aria-label="Search commands"
            className="flex-1 bg-transparent text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <kbd className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {actions.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--muted)]">No commands match “{query}”.</p>
          ) : (
            actions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.run();
                  setCommandPaletteOpen(false);
                }}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[40px] rounded-xl text-left text-xs hover:bg-[var(--brand-soft)] text-[var(--ink)] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="text-[var(--brand)] shrink-0">{item.icon}</span>
                  <span className="font-medium truncate">{item.label}</span>
                </span>
                <span className="text-[11px] text-[var(--muted)] shrink-0">{item.hint || item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
