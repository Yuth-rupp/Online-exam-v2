import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, KeyRound, LogIn, LogOut, Moon, Search, Sun } from 'lucide-react';
import { useAuthSession } from '../context/AuthSessionContext';
import { getRoutesForRole } from '../lib/routes';

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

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
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const actions = useMemo(() => {
    const items: PaletteAction[] = [];

    if (user) {
      for (const route of getRoutesForRole(user.role)) {
        items.push({
          id: `nav-${route.pageId}`,
          group: 'Navigate',
          label: route.title,
          hint: route.section,
          icon: <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />,
          run: () => setActivePage(route.pageId),
        });
      }
    }

    items.push({
      id: 'act-theme',
      group: 'Preferences',
      label: darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      icon: darkMode ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />,
      run: toggleDarkMode,
    });

    if (user) {
      items.push({
        id: 'act-password',
        group: 'Account',
        label: 'Change Password',
        icon: <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />,
        run: () => openAuthModal('password'),
      });
      items.push({
        id: 'act-logout',
        group: 'Account',
        label: 'Sign Out',
        icon: <LogOut className="w-3.5 h-3.5" aria-hidden="true" />,
        run: () => void logout(),
      });
    } else {
      items.push({
        id: 'act-login',
        group: 'Account',
        label: 'Sign In',
        icon: <LogIn className="w-3.5 h-3.5" aria-hidden="true" />,
        run: () => openAuthModal('login'),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint || '').toLowerCase().includes(q)
    );
  }, [user, query, darkMode, setActivePage, toggleDarkMode, openAuthModal, logout]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (actions.length ? (prev + 1) % actions.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (actions.length ? (prev - 1 + actions.length) % actions.length : 0));
      } else if (e.key === 'Enter' && actions[selectedIndex]) {
        e.preventDefault();
        actions[selectedIndex].run();
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, actions, selectedIndex, setCommandPaletteOpen]);

  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ action: PaletteAction; flatIndex: number }>>();
    actions.forEach((action, flatIndex) => {
      const list = map.get(action.group) || [];
      list.push({ action, flatIndex });
      map.set(action.group, list);
    });
    return Array.from(map.entries());
  }, [actions]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-[#100D1F]/72 flex items-start justify-center pt-[10vh] p-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl shadow-[var(--elevated-shadow)] overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={user ? 'Jump to a page or action...' : 'Search commands...'}
            aria-label="Search commands"
            className="flex-1 bg-transparent text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <kbd className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-3">
          {grouped.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--muted)]">No commands match “{query}”.</p>
          ) : (
            grouped.map(([groupName, entries]) => (
              <div key={groupName} className="space-y-0.5">
                <p className="px-3 py-1 text-[11px] font-semibold text-[var(--muted)]">
                  {groupName}
                </p>
                {entries.map(({ action, flatIndex }) => {
                  const isActive = flatIndex === selectedIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(flatIndex)}
                      onClick={() => {
                        action.run();
                        setCommandPaletteOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--brand-soft)] text-[var(--ink)] border border-[var(--brand-border)]'
                          : 'text-[var(--ink)] border border-transparent hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[var(--brand)] border-[var(--brand)] text-white dark:text-[#100D1F]'
                              : 'border-[var(--border-strong)] text-[var(--muted)]'
                          }`}
                        >
                          {action.icon}
                        </span>
                        <span className="font-semibold truncate">{action.label}</span>
                      </span>
                      <span className="text-[11px] text-[var(--muted)] shrink-0">
                        {action.hint || action.group}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between text-[11px] text-[var(--muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[10px]">↑↓</kbd>
              Move
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[10px]">↵</kbd>
              Open
            </span>
          </div>
          <span className="font-mono text-[10px]">⌘K</span>
        </div>
      </div>
    </div>
  );
}
