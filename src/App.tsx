import React, { Suspense, lazy } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { AuthModal } from './components/AuthModal';
import { ToastStack } from './components/ToastStack';
import { CommandPalette } from './components/CommandPalette';
import { PageSkeleton } from './components/ui';

const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const AccountSettingsPanel = lazy(() =>
  import('./components/AccountSettingsPanel').then((m) => ({ default: m.AccountSettingsPanel }))
);

// Student Portal (code-split)
const StudentDashboard = lazy(() =>
  import('./pages/student/StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const StudentExams = lazy(() =>
  import('./pages/student/StudentExams').then((m) => ({ default: m.StudentExams }))
);
const LiveExamRoom = lazy(() =>
  import('./pages/student/LiveExamRoom').then((m) => ({ default: m.LiveExamRoom }))
);
const StudentHistory = lazy(() =>
  import('./pages/student/StudentHistory').then((m) => ({ default: m.StudentHistory }))
);
const StudentSupport = lazy(() =>
  import('./pages/student/StudentSupport').then((m) => ({ default: m.StudentSupport }))
);
const StudentSettings = lazy(() =>
  import('./pages/student/StudentSettings').then((m) => ({ default: m.StudentSettings }))
);

// Teacher Portal (code-split)
const TeacherDashboard = lazy(() =>
  import('./pages/teacher/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard }))
);
const LiveMonitoringWall = lazy(() =>
  import('./pages/teacher/LiveMonitoringWall').then((m) => ({ default: m.LiveMonitoringWall }))
);
const CourseQuestionBank = lazy(() =>
  import('./pages/teacher/CourseQuestionBank').then((m) => ({ default: m.CourseQuestionBank }))
);
const GradingWorkspace = lazy(() =>
  import('./pages/teacher/GradingWorkspace').then((m) => ({ default: m.GradingWorkspace }))
);
const TeacherAnalytics = lazy(() =>
  import('./pages/teacher/TeacherAnalytics').then((m) => ({ default: m.TeacherAnalytics }))
);

// Admin Portal (code-split)
const AdminDashboard = lazy(() =>
  import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const AdminUsers = lazy(() =>
  import('./pages/admin/AdminUsers').then((m) => ({ default: m.AdminUsers }))
);
const AdminExamsPolicy = lazy(() =>
  import('./pages/admin/AdminExamsPolicy').then((m) => ({ default: m.AdminExamsPolicy }))
);
const AdminSupport = lazy(() =>
  import('./pages/admin/AdminSupport').then((m) => ({ default: m.AdminSupport }))
);

// Super Admin Portal (code-split)
const SuperAdminDashboard = lazy(() =>
  import('./pages/superadmin/SuperAdminDashboard').then((m) => ({ default: m.SuperAdminDashboard }))
);
const SuperAdminInstitutions = lazy(() =>
  import('./pages/superadmin/SuperAdminInstitutions').then((m) => ({ default: m.SuperAdminInstitutions }))
);
const AuditLogConsole = lazy(() =>
  import('./pages/superadmin/AuditLogConsole').then((m) => ({ default: m.AuditLogConsole }))
);
const PasswordRequests = lazy(() =>
  import('./pages/superadmin/PasswordRequests').then((m) => ({ default: m.PasswordRequests }))
);
const BackupConsole = lazy(() =>
  import('./pages/superadmin/BackupConsole').then((m) => ({ default: m.BackupConsole }))
);
const GlobalSettings = lazy(() =>
  import('./pages/superadmin/GlobalSettings').then((m) => ({ default: m.GlobalSettings }))
);

function AppShell() {
  const { loading, showLanding, data, activePage } = useApp();

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center gap-4 p-6">
        <div className="w-12 h-12 rounded-2xl bg-[var(--brand)] text-white dark:text-[#0B0D14] flex items-center justify-center shadow-sm">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-sm font-bold font-display text-[var(--ink)]">Loading ExamShield Pro</p>
          <p className="text-xs text-[var(--muted)]">Preparing your workspace...</p>
        </div>
      </div>
    );
  }

  if (showLanding || !data) {
    return (
      <>
        <Suspense fallback={<div className="p-8 max-w-6xl mx-auto"><PageSkeleton /></div>}>
          <LandingPage />
        </Suspense>
        <AuthModal />
        <ToastStack />
      </>
    );
  }

  const renderPage = () => {
    switch (activePage) {
      // Student
      case 'student-dashboard':
        return <StudentDashboard />;
      case 'student-exams':
        return <StudentExams />;
      case 'live-exam-room':
        return <LiveExamRoom />;
      case 'student-history':
        return <StudentHistory />;
      case 'student-support':
        return <StudentSupport />;
      case 'student-settings':
        return <StudentSettings />;

      // Teacher
      case 'teacher-dashboard':
        return <TeacherDashboard />;
      case 'teacher-monitoring':
        return <LiveMonitoringWall />;
      case 'teacher-bank':
        return <CourseQuestionBank />;
      case 'teacher-grading':
        return <GradingWorkspace />;
      case 'teacher-analytics':
        return <TeacherAnalytics />;
      case 'teacher-settings':
        return <AccountSettingsPanel />;

      // Admin
      case 'admin-dashboard':
        return <AdminDashboard />;
      case 'admin-users':
        return <AdminUsers />;
      case 'admin-exams':
        return <AdminExamsPolicy />;
      case 'admin-support':
        return <AdminSupport />;
      case 'admin-settings':
        return <AccountSettingsPanel />;

      // Super Admin
      case 'superadmin-dashboard':
        return <SuperAdminDashboard />;
      case 'superadmin-institutions':
        return <SuperAdminInstitutions />;
      case 'superadmin-audit':
        return <AuditLogConsole />;
      case 'superadmin-resets':
        return <PasswordRequests />;
      case 'superadmin-backups':
        return <BackupConsole />;
      case 'superadmin-settings':
        return <GlobalSettings />;
      case 'superadmin-account':
        return <AccountSettingsPanel />;

      default:
        return <StudentDashboard />;
    }
  };

  return (
    <>
      <Layout>
        <Suspense fallback={<PageSkeleton />}>{renderPage()}</Suspense>
      </Layout>
      <CommandPalette />
      <AuthModal />
      <ToastStack />
    </>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
