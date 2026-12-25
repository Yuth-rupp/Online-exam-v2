import type { UserRole } from '../types';

export interface RouteMeta {
  pageId: string;
  hash: string;
  title: string;
  roles: UserRole[];
  section: string;
}

export const APP_ROUTES: RouteMeta[] = [
  // Student
  { pageId: 'student-dashboard', hash: '#/student/dashboard', title: 'Dashboard', roles: ['student'], section: 'Workspace' },
  { pageId: 'student-exams', hash: '#/student/exams', title: 'Exams & Lobby', roles: ['student'], section: 'Assessments' },
  { pageId: 'live-exam-room', hash: '#/student/exam-room', title: 'Live Exam Room', roles: ['student'], section: 'Assessments' },
  { pageId: 'student-history', hash: '#/student/history', title: 'History & Grades', roles: ['student'], section: 'Assessments' },
  { pageId: 'student-support', hash: '#/student/support', title: 'Support Center', roles: ['student'], section: 'Account' },
  { pageId: 'student-settings', hash: '#/student/settings', title: 'Account & Preferences', roles: ['student'], section: 'Account' },

  // Teacher
  { pageId: 'teacher-dashboard', hash: '#/teacher/dashboard', title: 'Command Center', roles: ['teacher'], section: 'Overview' },
  { pageId: 'teacher-monitoring', hash: '#/teacher/monitoring', title: 'Live Proctoring', roles: ['teacher'], section: 'Monitoring' },
  { pageId: 'teacher-bank', hash: '#/teacher/question-bank', title: 'Courses & Bank', roles: ['teacher'], section: 'Authoring' },
  { pageId: 'teacher-grading', hash: '#/teacher/grading', title: 'Grading Studio', roles: ['teacher'], section: 'Assessment' },
  { pageId: 'teacher-analytics', hash: '#/teacher/analytics', title: 'Analytics', roles: ['teacher'], section: 'Insights' },
  { pageId: 'teacher-settings', hash: '#/teacher/settings', title: 'Account & Preferences', roles: ['teacher'], section: 'Account' },

  // Admin
  { pageId: 'admin-dashboard', hash: '#/admin/dashboard', title: 'Overview', roles: ['admin'], section: 'Overview' },
  { pageId: 'admin-users', hash: '#/admin/users', title: 'Users & Depts', roles: ['admin'], section: 'Directory' },
  { pageId: 'admin-exams', hash: '#/admin/exams-policy', title: 'Exams & Policy', roles: ['admin'], section: 'Governance' },
  { pageId: 'admin-support', hash: '#/admin/support', title: 'Support Queue', roles: ['admin'], section: 'Operations' },
  { pageId: 'admin-settings', hash: '#/admin/settings', title: 'Account & Preferences', roles: ['admin'], section: 'Account' },

  // Super Admin
  { pageId: 'superadmin-dashboard', hash: '#/superadmin/dashboard', title: 'Executive Hub', roles: ['super_admin'], section: 'Overview' },
  { pageId: 'superadmin-institutions', hash: '#/superadmin/institutions', title: 'Institutions', roles: ['super_admin'], section: 'Tenancy' },
  { pageId: 'superadmin-audit', hash: '#/superadmin/audit-logs', title: 'Live Audit Logs', roles: ['super_admin'], section: 'Security' },
  { pageId: 'superadmin-resets', hash: '#/superadmin/password-resets', title: 'Password Resets', roles: ['super_admin'], section: 'Security' },
  { pageId: 'superadmin-backups', hash: '#/superadmin/backups', title: 'Backup Console', roles: ['super_admin'], section: 'Operations' },
  { pageId: 'superadmin-settings', hash: '#/superadmin/settings', title: 'Global Settings', roles: ['super_admin'], section: 'System' },
  { pageId: 'superadmin-account', hash: '#/superadmin/account', title: 'Account & Preferences', roles: ['super_admin'], section: 'Account' },
];

export const DEFAULT_PAGE_BY_ROLE: Record<UserRole, string> = {
  student: 'student-dashboard',
  teacher: 'teacher-dashboard',
  admin: 'admin-dashboard',
  super_admin: 'superadmin-dashboard',
};

export const SETTINGS_PAGE_BY_ROLE: Record<UserRole, string> = {
  student: 'student-settings',
  teacher: 'teacher-settings',
  admin: 'admin-settings',
  super_admin: 'superadmin-account',
};

export function getRouteByPageId(pageId: string): RouteMeta | undefined {
  return APP_ROUTES.find((r) => r.pageId === pageId);
}

export function getRouteByHash(rawHash: string): RouteMeta | undefined {
  const clean = rawHash.split('?')[0].replace(/\/$/, '').toLowerCase();
  if (!clean || clean === '#' || clean === '#/') return undefined;
  return APP_ROUTES.find((r) => r.hash.toLowerCase() === clean);
}

export function getRoutesForRole(role: UserRole): RouteMeta[] {
  return APP_ROUTES.filter((r) => r.roles.includes(role));
}

export function canRoleAccessPage(role: UserRole, pageId: string): boolean {
  const route = getRouteByPageId(pageId);
  if (!route) return false;
  return route.roles.includes(role);
}
