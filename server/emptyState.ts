import type { AppState } from './types.ts';

/**
 * Generates a completely empty initial state (0 rows across all entity collections)
 * for strict empty-start persistence. Normal server startup never imports seedData.ts.
 */
export function createEmptyState(): AppState {
  return {
    institutions: [],
    departments: [],
    users: [],
    courses: [],
    exams: [],
    questions: [],
    sessions: [],
    submissions: [],
    notifications: [],
    tickets: [],
    passwordResetRequests: [],
    auditLogs: [],
    backups: [],
    policy: {
      maxTabSwitches: 3,
      framePollIntervalSeconds: 15,
      mandatoryFullscreen: true,
      requireAccessCode: true,
      requireProctorHandshake: true,
      autoSubmitOnViolationLimit: false,
    },
    policiesByInstitution: {},
    globalSettings: {
      platformName: 'ExamShield Pro',
      maintenanceMode: false,
      publicRegistrationEnabled: true,
      defaultPassingPercent: 60,
      defaultTabSwitchLimit: 3,
      defaultFramePollSeconds: 15,
      emailAlertsEnabled: true,
      telegramAlertsEnabled: false,
      webhookAlertsEnabled: false,
    },
    hiddenExamIdsByUser: {},
    idCounters: {
      student: 0,
      teacher: 0,
      admin: 0,
      super_admin: 0,
      ticket: 0,
      receipt: 0,
    },
  };
}
