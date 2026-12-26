import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  ClipboardCheck,
  DatabaseBackup,
  FileClock,
  FileText,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  Shield,
  ShieldCheck,
  Sliders,
  Users,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { getRouteByPageId } from '../lib/routes';
import { roleLabel } from '../lib/utils';
import { MobileBottomNav } from './layout/MobileBottomNav';
import { SidebarNav, type NavItem } from './layout/SidebarNav';
import { TopHeader } from './layout/TopHeader';

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    user,
    data,
    token,
    activePage,
    setActivePage,
    darkMode,
    toggleDarkMode,
    connectionStatus,
    presenceMap,
    openAuthModal,
    setCommandPaletteOpen,
    logout,
    refreshState,
  } = useApp();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const navItems: NavItem[] = useMemo(() => {
    if (!user || !data) return [];
    if (user.role === 'student') {
      return [
        { id: 'student-dashboard', label: 'Dashboard', section: 'Home', icon: LayoutDashboard },
        { id: 'student-exams', label: 'Exams & Lobby', section: 'Exams', icon: FileText },
        { id: 'live-exam-room', label: 'Live Exam Room', section: 'Exams', icon: ShieldCheck },
        { id: 'student-history', label: 'Grades & History', section: 'Exams', icon: FileClock },
        { id: 'student-support', label: 'Support', section: 'Help', icon: HelpCircle },
      ];
    }
    if (user.role === 'teacher') {
      const pendingHandshakes = data.sessions.filter((s) => s.status === 'waiting_handshake').length;
      const pendingGrading = data.submissions.filter((s) => s.status === 'pending_review').length;
      return [
        { id: 'teacher-dashboard', label: 'Overview', section: 'Workspace', icon: LayoutDashboard },
        { id: 'teacher-monitoring', label: 'Live Monitoring', section: 'Workspace', icon: Video, badge: pendingHandshakes || undefined },
        { id: 'teacher-bank', label: 'Courses & Bank', section: 'Authoring', icon: BookOpen },
        { id: 'teacher-grading', label: 'Grading Studio', section: 'Assessment', icon: ClipboardCheck, badge: pendingGrading || undefined },
        { id: 'teacher-analytics', label: 'Analytics', section: 'Assessment', icon: BarChart3 },
      ];
    }
    if (user.role === 'admin') {
      const openTickets = data.tickets.filter((t) => t.status !== 'resolved').length;
      return [
        { id: 'admin-dashboard', label: 'Overview', section: 'Campus', icon: LayoutDashboard },
        { id: 'admin-users', label: 'Users & Depts', section: 'Campus', icon: Users },
        { id: 'admin-exams', label: 'Exams & Policy', section: 'Governance', icon: Shield },
        { id: 'admin-support', label: 'Support Queue', section: 'Governance', icon: HelpCircle, badge: openTickets || undefined },
      ];
    }
    const pendingResets = data.passwordResetRequests.filter((r) => r.status === 'pending').length;
    return [
      { id: 'superadmin-dashboard', label: 'Overview', section: 'Platform', icon: LayoutDashboard },
      { id: 'superadmin-institutions', label: 'Institutions', section: 'Platform', icon: Building2 },
      { id: 'superadmin-audit', label: 'Audit Logs', section: 'Security', icon: Activity },
      { id: 'superadmin-resets', label: 'Password Resets', section: 'Security', icon: KeyRound, badge: pendingResets || undefined },
      { id: 'superadmin-backups', label: 'Backups', section: 'System', icon: DatabaseBackup },
      { id: 'superadmin-settings', label: 'Global Settings', section: 'System', icon: Sliders },
    ];
  }, [user, data]);

  const groupedNav = useMemo(() => {
    const groups: Array<{ section: string; items: NavItem[] }> = [];
    for (const item of navItems) {
      let group = groups.find((g) => g.section === item.section);
      if (!group) {
        group = { section: item.section, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }
    return groups;
  }, [navItems]);

  const notifications = data?.notifications || [];
  const unreadCount = useMemo(
    () => (user ? notifications.filter((n) => !n.readByUserIds.includes(user.id)).length : 0),
    [notifications, user]
  );

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' }, token);
      await refreshState();
    } catch {
      // Ignore
    }
  };

  const handleMarkOneRead = async (id: string) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' }, token);
      await refreshState();
    } catch {
      // Ignore
    }
  };

  const isExamRoom = activePage === 'live-exam-room';
  const currentMeta = getRouteByPageId(activePage);
  const platformName = data?.globalSettings.platformName || 'ExamShield Pro';

  const handleNav = (id: string) => {
    setActivePage(id);
    setMobileMenuOpen(false);
  };

  const breadcrumbs = useMemo(() => {
    if (!user) return [];
    const items: Array<{ label: string; onClick?: () => void }> = [
      { label: roleLabel(user.role), onClick: () => setActivePage(navItems[0]?.id || activePage) },
    ];
    if (currentMeta) {
      items.push({ label: currentMeta.title });
    }
    return items;
  }, [user, currentMeta, navItems, activePage, setActivePage]);

  const sidebar = (
    <SidebarNav
      platformName={platformName}
      user={user}
      groupedNav={groupedNav}
      activePage={activePage}
      collapsed={sidebarCollapsed}
      onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      onNavigate={handleNav}
      presence={user ? presenceMap[user.id] : undefined}
    />
  );

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="flex-1 flex min-h-0">
        {!isExamRoom && (
          <aside className={`no-print hidden lg:block shrink-0 transition-[width] duration-150 ${sidebarCollapsed ? 'w-16' : 'w-[244px]'}`}>
            <div className="sticky top-0 h-screen">{sidebar}</div>
          </aside>
        )}

        {mobileMenuOpen && !isExamRoom && (
          <div className="no-print fixed inset-0 z-40 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="w-[268px] max-w-[82vw] h-full border-r border-[var(--border-strong)]">
              <SidebarNav
                platformName={platformName}
                user={user}
                groupedNav={groupedNav}
                activePage={activePage}
                collapsed={false}
                onToggleCollapse={() => setMobileMenuOpen(false)}
                onNavigate={handleNav}
                presence={user ? presenceMap[user.id] : undefined}
              />
            </div>
            <div className="flex-1 bg-[#100D1F]/70" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0">
          {!isExamRoom && (
            <TopHeader
              breadcrumbs={breadcrumbs}
              pageTitle={currentMeta?.title || platformName}
              connectionStatus={connectionStatus}
              darkMode={darkMode}
              onToggleDarkMode={toggleDarkMode}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onOpenCommandPalette={() => setCommandPaletteOpen(true)}
              notifications={notifications}
              unreadCount={unreadCount}
              notifOpen={notifOpen}
              onToggleNotif={() => setNotifOpen((o) => !o)}
              onCloseNotif={() => setNotifOpen(false)}
              onMarkAllRead={() => void handleMarkAllRead()}
              onMarkOneRead={(id) => void handleMarkOneRead(id)}
              user={user}
              presence={user ? presenceMap[user.id] : undefined}
              userMenuOpen={userMenuOpen}
              onToggleUserMenu={() => setUserMenuOpen((o) => !o)}
              onCloseUserMenu={() => setUserMenuOpen(false)}
              onNavigate={handleNav}
              onChangePassword={() => openAuthModal('password')}
              onLogout={() => void logout()}
            />
          )}

          {data?.globalSettings.maintenanceMode && !isExamRoom && (
            <div
              role="status"
              className="no-print bg-[var(--amber-soft)] border-b border-[var(--amber-border)] px-4 lg:px-8 py-2.5 flex items-center justify-between gap-3 text-xs font-medium text-[var(--amber-ink)]"
            >
              <span className="truncate">
                {user?.role === 'super_admin' || user?.role === 'admin'
                  ? 'Maintenance Mode is active — admins have full access while new student exam starts are paused.'
                  : 'Scheduled Maintenance Mode is active. New exam sessions are temporarily paused.'}
              </span>
              {user?.role === 'super_admin' && (
                <button
                  type="button"
                  onClick={() => setActivePage('superadmin-settings')}
                  className="shrink-0 underline font-semibold hover:opacity-80 cursor-pointer min-h-[32px]"
                >
                  Manage
                </button>
              )}
            </div>
          )}

          <main
            id="main-content"
            className={
              isExamRoom
                ? 'flex-1 min-h-0'
                : 'flex-1 px-4 py-6 pb-mobile-nav lg:px-8 lg:py-7 max-w-[1360px] w-full mx-auto overflow-x-clip'
            }
          >
            {children}
          </main>
        </div>
      </div>

      {!isExamRoom && (
        <MobileBottomNav
          items={navItems}
          activePage={activePage}
          onNavigate={handleNav}
          onOpenMenu={() => setMobileMenuOpen(true)}
        />
      )}
    </div>
  );
}
