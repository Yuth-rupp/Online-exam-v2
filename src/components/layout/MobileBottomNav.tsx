import { Menu } from 'lucide-react';
import type { NavItem } from './SidebarNav';

interface MobileBottomNavProps {
  items: NavItem[];
  activePage: string;
  onNavigate: (pageId: string) => void;
  onOpenMenu: () => void;
}

/**
 * 375px-friendly flat mobile bottom navigation bar with >= 44px touch targets.
 * Uses the answer-sheet filled bubble + bold label (never color alone).
 */
export function MobileBottomNav({
  items,
  activePage,
  onNavigate,
  onOpenMenu,
}: MobileBottomNavProps) {
  // Show up to 4 primary destinations plus a "More" trigger when there are more
  const hasOverflow = items.length > 4;
  const visible = hasOverflow ? items.slice(0, 4) : items.slice(0, 5);

  return (
    <nav
      aria-label="Mobile navigation"
      className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)] border-t border-[var(--border)] px-1.5 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex items-stretch justify-around gap-0.5 max-w-md mx-auto">
        {visible.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
              className={`relative flex-1 min-w-0 min-h-[50px] px-1 py-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                active
                  ? 'text-[var(--ink)] font-bold'
                  : 'text-[var(--muted)] font-medium hover:text-[var(--ink)]'
              }`}
            >
              <span
                className={`relative inline-flex items-center justify-center w-8 h-7 rounded-full border transition-colors ${
                  active
                    ? 'bg-[var(--brand)] border-[var(--brand)] text-white dark:text-[#100D1F]'
                    : 'bg-transparent border-transparent text-current'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {item.badge ? (
                  <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#C8F560] text-[#17132B] border border-[#17132B]/20 text-[9px] font-mono font-bold tabular-nums flex items-center justify-center">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </span>
              <span className="text-[10px] leading-none truncate max-w-full">
                {item.label.split(' ')[0]}
              </span>
            </button>
          );
        })}

        {hasOverflow && (
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Open full navigation menu"
            className="flex-1 min-w-0 min-h-[50px] px-1 py-1 rounded-xl flex flex-col items-center justify-center gap-1 text-[var(--muted)] font-medium hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center justify-center w-8 h-7 rounded-full">
              <Menu className="w-4 h-4 shrink-0" aria-hidden="true" />
            </span>
            <span className="text-[10px] leading-none">More</span>
          </button>
        )}
      </div>
    </nav>
  );
}
