import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { isDemoModeEnabled, isProduction } from '../config.ts';
import { logger } from '../logger.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { canSendRealEmail } from '../middleware/demoGuard.ts';
import { sendError } from '../middleware/errors.ts';
import { demoSwitchLimiter, loginLimiter, registerLimiter, writeLimiter } from '../middleware/rateLimit.ts';
import { requireRole } from '../middleware/rbac.ts';
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent } from '../realtime.ts';
import { sanitizeResetRequestForState } from '../services/access.ts';
import { buildPublicState, emitAudit, emitNotification } from '../services/events.ts';
import { checkLoginLockout, clearLoginFailures, recordLoginFailure } from '../services/lockout.ts';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyHashedOneTimeCode,
  verifyTotpCode,
} from '../services/totp.ts';
import {
  ensureDemoSeededIfEnabled,
  getDemoResetSchedule,
  getState,
  issueSuperAdminOtp,
  issueToken,
  newId,
  nextInstitutionalId,
  refreshAuthToken,
  revokeAllTokensForUser,
  revokeOtherTokensForUser,
  revokeToken,
  saveState,
  stripPassword,
  validatePasswordPolicy,
  verifySuperAdminOtp,
} from '../store.ts';
import type { UserRecord, UserRole } from '../types.ts';

export const authRouter = Router();

// Precomputed dummy hash so unknown-email logins perform the same bcrypt work as known accounts
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);

const DEMO_ROLE_ORDER: readonly UserRole[] = ['student', 'teacher', 'admin', 'super_admin'];

// Short-lived TOTP/recovery challenge store for super_admin users with authenticator 2FA enabled
const pendingTotpChallenges = new Map<string, { userId: string; expiresAt: number; attempts: number }>();

function issueTotpChallenge(userId: string): string {
  const challengeId = crypto.randomUUID();
  pendingTotpChallenges.set(challengeId, {
    userId,
    expiresAt: Date.now() + 10 * 60_000,
    attempts: 0,
  });
  return challengeId;
}

function consumeTotpChallenge(challengeId: string): { userId: string; record: { userId: string; expiresAt: number; attempts: number } } | null {
  const record = pendingTotpChallenges.get(challengeId);
  if (!record || Date.now() > record.expiresAt) {
    pendingTotpChallenges.delete(challengeId);
    return null;
  }
  record.attempts += 1;
  if (record.attempts > 5) {
    pendingTotpChallenges.delete(challengeId);
    return null;
  }
  return { userId: record.userId, record };
}

function shouldExposeDevOtp(): boolean {
  return process.env.DEV_SHOW_OTP === 'true' && !isProduction();
}

/** Public status check so the frontend knows setup, registration, and opt-in demo availability. */
authRouter.get('/status', (_req, res) => {
  const demoModeEnabled = isDemoModeEnabled();
  if (demoModeEnabled) {
    ensureDemoSeededIfEnabled();
  }
  const state = getState();
  const demoAccounts = demoModeEnabled
    ? DEMO_ROLE_ORDER.map((role) =>
        state.users.find((u) => u.isDemoAccount && u.role === role && u.status === 'active')
      )
        .filter((u): u is UserRecord => Boolean(u))
        .map((u) => ({
          id: u.id,
          role: u.role,
          fullName: u.fullName,
          email: u.email,
          institutionalId: u.institutionalId,
        }))
    : [];

  const resetSchedule = demoModeEnabled ? getDemoResetSchedule() : null;

  res.json({
    needsSetup: state.users.length === 0,
    userCount: state.users.length,
    institutions: state.institutions.map((i) => ({ id: i.id, name: i.name, code: i.code })),
    departments: state.departments.map((d) => ({
      id: d.id,
      institutionId: d.institutionId,
      name: d.name,
      code: d.code,
    })),
    platformName: state.globalSettings.platformName,
    publicRegistrationEnabled: state.globalSettings.publicRegistrationEnabled !== false,
    demoModeEnabled,
    demoAccounts,
    ...(resetSchedule ? resetSchedule : {}),
  });
});

const demoSwitchSchema = z.object({
  role: z.enum(['student', 'teacher', 'admin', 'super_admin']),
});

/** Opt-in demo sign-in enabled ONLY when DEMO_MODE=true and ONLY for isDemoAccount users. */
authRouter.post('/demo-switch', demoSwitchLimiter, validateBody(demoSwitchSchema), (req, res) => {
  if (!isDemoModeEnabled()) {
    sendError(
      res,
      404,
      'DEMO_DISABLED',
      'Demo role switching is disabled. Sign in or create a real account.'
    );
    return;
  }
  ensureDemoSeededIfEnabled();
  const state = getState();
  const user = state.users.find(
    (u) => u.isDemoAccount && u.role === req.body.role && u.status === 'active'
  );
  if (!user) {
    sendError(res, 404, 'DEMO_DISABLED', 'No demo account is available for this role.');
    return;
  }
  user.lastLoginAt = new Date().toISOString();
  saveState();
  const { token, expiresAt } = issueToken(user.id);
  emitAudit(
    user,
    'AUTH_DEMO_LOGIN',
    'User',
    user.id,
    `Demo sign-in as ${user.fullName} (${user.role}).`,
    { role: user.role, isDemoAccount: true },
    req.ip
  );
  res.json({
    token,
    expiresAt,
    user: stripPassword(user),
    ...buildPublicState(user),
  });
});

const setupSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(60),
  lastName: z.string().trim().min(1, 'Last name is required.').max(60),
  email: z.string().trim().email('Enter a valid email address.').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  institutionName: z.string().trim().max(140).optional(),
  institutionCode: z.string().trim().max(16).optional(),
  institutionDomain: z.string().trim().max(80).optional(),
  institutionLocation: z.string().trim().max(80).optional(),
  departmentName: z.string().trim().max(100).optional(),
  departmentCode: z.string().trim().max(16).optional(),
  platformName: z.string().trim().max(80).optional(),
  telegramUsername: z.string().trim().max(60).optional(),
});

/** One-time Initial System Setup: creates the first Super Admin account when the DB has 0 users. */
authRouter.post('/setup', registerLimiter, validateBody(setupSchema), (req, res) => {
  const state = getState();
  if (state.users.length > 0) {
    sendError(
      res,
      409,
      'ALREADY_INITIALIZED',
      'System is already initialized. Please sign in or register an account.'
    );
    return;
  }
  const policy = validatePasswordPolicy(req.body.password);
  if (!policy.ok) {
    sendError(res, 400, 'WEAK_PASSWORD', policy.message);
    return;
  }

  const now = new Date().toISOString();
  if (req.body.platformName && req.body.platformName.length >= 2) {
    state.globalSettings.platformName = req.body.platformName;
  }

  let institutionId = '';
  if (req.body.institutionName && req.body.institutionName.length >= 2) {
    const emailDomain = req.body.email.split('@')[1] || 'institution.edu';
    const inst = {
      id: newId('inst'),
      name: req.body.institutionName,
      code: (req.body.institutionCode || req.body.institutionName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'INST').toUpperCase(),
      domain: (req.body.institutionDomain || emailDomain).toLowerCase(),
      location: req.body.institutionLocation || 'Primary Campus',
      isActive: true,
      createdAt: now,
    };
    state.institutions.push(inst);
    institutionId = inst.id;
  }

  let departmentId: string | null = null;
  if (req.body.departmentName && req.body.departmentName.length >= 2) {
    const dept = {
      id: newId('dept'),
      institutionId,
      name: req.body.departmentName,
      code: (req.body.departmentCode || req.body.departmentName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'DEPT').toUpperCase(),
      headName: `${req.body.firstName} ${req.body.lastName}`,
      description: 'Initial department created during system setup.',
      isActive: true,
    };
    state.departments.push(dept);
    departmentId = dept.id;
  }

  const email = req.body.email.toLowerCase();
  const institutionalId = nextInstitutionalId('super_admin');
  const user: UserRecord = {
    id: newId('usr-super_admin'),
    firstName: req.body.firstName,
    lastName: req.body.lastName,
    fullName: `${req.body.firstName} ${req.body.lastName}`,
    email,
    passwordHash: bcrypt.hashSync(req.body.password, 10),
    role: 'super_admin',
    institutionalId,
    institutionId,
    departmentId,
    assignedDepartmentIds: departmentId ? [departmentId] : [],
    status: 'active',
    mustChangePassword: false,
    isDemoAccount: false,
    telegramUsername: req.body.telegramUsername || '',
    avatarKey: 'super_admin',
    totpSecret: null,
    totpEnabled: false,
    totpRecoveryCodeHashes: [],
    lastLoginAt: now,
    createdAt: now,
  };
  state.users.push(user);
  saveState();

  const { token, expiresAt } = issueToken(user.id);
  emitAudit(
    user,
    'SYSTEM_INITIALIZED',
    'User',
    user.id,
    `Initial Super Admin account created: ${user.fullName} (${institutionalId}).`,
    { institutionId: institutionId || null, departmentId },
    req.ip
  );
  broadcastEvent('STATE_INVALIDATED', { scope: 'users' }, { targetRoles: ['super_admin'] });
  res.status(201).json({ token, expiresAt, user: stripPassword(user), ...buildPublicState(user) });
});

const loginSchema = z
  .object({
    email: z.string().trim().email('Enter a valid institutional email address.').max(120),
    password: z.string().min(1, 'Password is required.').max(128),
  })
  .strip();

authRouter.post('/login', loginLimiter, validateBody(loginSchema), (req, res) => {
  const email = req.body.email.toLowerCase();
  const password = req.body.password;
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';

  const lockout = checkLoginLockout(email, clientIp);
  if (lockout.locked) {
    res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
    sendError(
      res,
      429,
      'ACCOUNT_LOCKED',
      `Too many failed sign-in attempts. Please wait ${lockout.retryAfterSeconds} second${lockout.retryAfterSeconds === 1 ? '' : 's'} and try again.`
    );
    return;
  }

  const state = getState();
  const user = state.users.find((u) => u.email.toLowerCase() === email);
  const passwordOk = bcrypt.compareSync(password, user ? user.passwordHash : DUMMY_PASSWORD_HASH);
  if (!user || !passwordOk) {
    const outcome = recordLoginFailure(email, clientIp);
    if (outcome.accountLockMs > 0 || outcome.ipLockMs > 0) {
      logger.warn('login_lockout_triggered', {
        email,
        ip: clientIp,
        accountLockSec: Math.ceil(outcome.accountLockMs / 1000),
        ipLockSec: Math.ceil(outcome.ipLockMs / 1000),
      });
    }
    sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    return;
  }
  if (user.status === 'suspended') {
    sendError(res, 403, 'ACCOUNT_SUSPENDED', 'Account is suspended. Contact your institution admin.');
    return;
  }

  clearLoginFailures(email, clientIp);

  // Super Admin ALWAYS requires a second factor — never bypassable by client request fields.
  if (user.role === 'super_admin') {
    if (user.totpEnabled && user.totpSecret) {
      const challengeId = issueTotpChallenge(user.id);
      res.json({
        requiresOtp: true,
        otpMethod: 'totp',
        challengeId,
        email: user.email,
      });
      return;
    }

    const challenge = issueSuperAdminOtp(user.id);
    const showDevOtp = shouldExposeDevOtp();
    if (showDevOtp) {
      logger.info('super_admin_otp_issued_dev', {
        email: user.email,
        challengeId: challenge.challengeId,
      });
    }
    res.json({
      requiresOtp: true,
      otpMethod: 'otp',
      challengeId: challenge.challengeId,
      ...(showDevOtp ? { previewCode: challenge.previewCode } : {}),
      email: user.email,
    });
    return;
  }

  user.lastLoginAt = new Date().toISOString();
  saveState();
  const { token, expiresAt } = issueToken(user.id);
  emitAudit(user, 'AUTH_LOGIN', 'User', user.id, `${user.fullName} signed in.`, { role: user.role }, req.ip);
  res.json({
    token,
    expiresAt,
    user: stripPassword(user),
    ...buildPublicState(user),
  });
});

const verifyOtpSchema = z.object({
  challengeId: z.string().min(1).max(120),
  code: z.string().trim().min(6).max(32),
});

authRouter.post('/verify-otp', loginLimiter, validateBody(verifyOtpSchema), (req, res) => {
  const challengeId = req.body.challengeId;
  const submitted = String(req.body.code || '').trim();
  const state = getState();

  // Check TOTP / recovery-code challenge first
  if (pendingTotpChallenges.has(challengeId)) {
    const entry = consumeTotpChallenge(challengeId);
    if (!entry) {
      sendError(res, 401, 'INVALID_OTP', 'Verification challenge expired or locked. Sign in again.');
      return;
    }
    const user = state.users.find((u) => u.id === entry.userId);
    if (!user || user.status === 'suspended') {
      pendingTotpChallenges.delete(challengeId);
      sendError(res, 403, 'ACCOUNT_SUSPENDED', 'Account is suspended or unavailable.');
      return;
    }

    let method: 'totp' | 'recovery_code' | null = null;
    if (/^\d{6}$/.test(submitted) && user.totpSecret && verifyTotpCode(user.totpSecret, submitted)) {
      method = 'totp';
    } else {
      const recovery = consumeRecoveryCode(user.totpRecoveryCodeHashes, submitted);
      if (recovery.valid) {
        user.totpRecoveryCodeHashes = recovery.remainingHashes;
        method = 'recovery_code';
      }
    }

    if (!method) {
      sendError(res, 401, 'INVALID_OTP', 'Invalid authenticator or recovery code.');
      return;
    }

    pendingTotpChallenges.delete(challengeId);
    user.lastLoginAt = new Date().toISOString();
    saveState();
    const { token, expiresAt } = issueToken(user.id);
    emitAudit(
      user,
      method === 'recovery_code' ? 'SUPER_ADMIN_RECOVERY_CODE_USED' : 'SUPER_ADMIN_TOTP_VERIFIED',
      'User',
      user.id,
      method === 'recovery_code'
        ? `${user.fullName} signed in using a single-use recovery code.`
        : `${user.fullName} completed authenticator TOTP verification.`,
      { remainingRecoveryCodes: user.totpRecoveryCodeHashes?.length ?? 0 },
      req.ip
    );
    res.json({ token, expiresAt, user: stripPassword(user), ...buildPublicState(user) });
    return;
  }

  // Fallback 6-digit OTP challenge (for Super Admins who have not yet enrolled TOTP)
  if (!/^\d{6}$/.test(submitted)) {
    sendError(res, 401, 'INVALID_OTP', 'Enter a 6-digit verification code.');
    return;
  }
  const userId = verifySuperAdminOtp(challengeId, submitted);
  if (!userId) {
    sendError(res, 401, 'INVALID_OTP', 'Invalid or expired 6-digit verification code.');
    return;
  }
  const user = state.users.find((u) => u.id === userId);
  if (!user) {
    sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    return;
  }
  if (user.status === 'suspended') {
    sendError(res, 403, 'ACCOUNT_SUSPENDED', 'Account is suspended. Contact your institution admin.');
    return;
  }
  user.lastLoginAt = new Date().toISOString();
  saveState();
  const { token, expiresAt } = issueToken(user.id);
  emitAudit(
    user,
    'SUPER_ADMIN_OTP_VERIFIED',
    'User',
    user.id,
    `${user.fullName} completed 6-digit OTP verification.`,
    {},
    req.ip
  );
  res.json({ token, expiresAt, user: stripPassword(user), ...buildPublicState(user) });
});

// TOTP enrollment & recovery code management (Super Admin)
authRouter.post(
  '/totp/setup',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  (req: AuthedRequest, res) => {
    const secret = generateTotpSecret();
    req.user!.totpSecret = secret;
    req.user!.totpEnabled = false;
    saveState();
    const otpauthUri = buildOtpAuthUri({
      secret,
      accountName: req.user!.email,
      issuer: getState().globalSettings.platformName || 'ExamShield Pro',
    });
    res.json({ secret, otpauthUri });
  }
);

const totpEnableSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});

authRouter.post(
  '/totp/enable',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  validateBody(totpEnableSchema),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.totpSecret) {
      sendError(res, 400, 'TOTP_NOT_INITIALIZED', 'Start authenticator setup before verifying a code.');
      return;
    }
    if (!verifyTotpCode(user.totpSecret, req.body.code)) {
      sendError(res, 401, 'INVALID_TOTP', 'That 6-digit authenticator code did not match.');
      return;
    }
    const { plain, hashes } = generateRecoveryCodes(8);
    user.totpEnabled = true;
    user.totpRecoveryCodeHashes = hashes;
    saveState();
    emitAudit(
      user,
      'TOTP_ENABLED',
      'User',
      user.id,
      `${user.fullName} enabled authenticator TOTP 2FA and generated recovery codes.`,
      { recoveryCodeCount: hashes.length },
      req.ip
    );
    res.json({
      ok: true,
      totpEnabled: true,
      recoveryCodes: plain,
      user: stripPassword(user),
    });
  }
);

const totpDisableSchema = z.object({
  code: z.string().trim().min(6).max(32),
});

authRouter.post(
  '/totp/disable',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  validateBody(totpDisableSchema),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.totpEnabled || !user.totpSecret) {
      sendError(res, 400, 'TOTP_NOT_ENABLED', 'Authenticator 2FA is not enabled.');
      return;
    }
    const submitted = req.body.code.trim();
    const okTotp = /^\d{6}$/.test(submitted) && verifyTotpCode(user.totpSecret, submitted);
    const okRecovery = !okTotp && consumeRecoveryCode(user.totpRecoveryCodeHashes, submitted).valid;
    if (!okTotp && !okRecovery) {
      sendError(res, 401, 'INVALID_TOTP', 'Provide a valid authenticator code or recovery code.');
      return;
    }
    user.totpEnabled = false;
    user.totpSecret = null;
    user.totpRecoveryCodeHashes = [];
    saveState();
    emitAudit(user, 'TOTP_DISABLED', 'User', user.id, `${user.fullName} disabled authenticator TOTP 2FA.`, {}, req.ip);
    res.json({ ok: true, totpEnabled: false, user: stripPassword(user) });
  }
);

authRouter.post(
  '/totp/recovery-codes',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  validateBody(totpEnableSchema),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.totpEnabled || !user.totpSecret) {
      sendError(res, 400, 'TOTP_NOT_ENABLED', 'Enable authenticator 2FA first.');
      return;
    }
    if (!verifyTotpCode(user.totpSecret, req.body.code)) {
      sendError(res, 401, 'INVALID_TOTP', 'Invalid authenticator code.');
      return;
    }
    const { plain, hashes } = generateRecoveryCodes(8);
    user.totpRecoveryCodeHashes = hashes;
    saveState();
    emitAudit(user, 'TOTP_RECOVERY_CODES_ROTATED', 'User', user.id, `${user.fullName} regenerated recovery codes.`, {}, req.ip);
    res.json({ ok: true, recoveryCodes: plain });
  }
);

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(60),
  lastName: z.string().trim().min(1, 'Last name is required.').max(60),
  email: z.string().trim().email('Enter a valid email address.').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  role: z.enum(['student', 'teacher', 'admin', 'super_admin']).optional(),
  institutionId: z.string().max(80).optional(),
  departmentId: z.string().max(80).optional(),
  telegramUsername: z.string().trim().max(60).optional(),
});

authRouter.post('/register', registerLimiter, validateBody(registerSchema), (req, res) => {
  const state = getState();
  if (state.globalSettings.publicRegistrationEnabled === false) {
    sendError(
      res,
      403,
      'REGISTRATION_DISABLED',
      'Public account registration is currently disabled by an administrator.'
    );
    return;
  }

  // Public self-registration creates STUDENT accounts only.
  // Teachers, admins, and super admins must be provisioned by an authorized administrator.
  if (req.body.role && req.body.role !== 'student') {
    sendError(
      res,
      403,
      'ROLE_NOT_ALLOWED',
      'Public signup is for students only. Teacher accounts are created by an institution administrator.'
    );
    return;
  }

  const policy = validatePasswordPolicy(req.body.password);
  if (!policy.ok) {
    sendError(res, 400, 'WEAK_PASSWORD', policy.message);
    return;
  }
  const email = req.body.email.toLowerCase();
  if (state.users.some((u) => u.email.toLowerCase() === email)) {
    sendError(res, 409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    return;
  }

  // Validate supplied institutionId and departmentId strictly against active records
  let resolvedInstitutionId = '';
  let resolvedDepartmentId: string | null = null;

  if (req.body.institutionId) {
    const inst = state.institutions.find((i) => i.id === req.body.institutionId && i.isActive);
    if (!inst) {
      sendError(res, 400, 'INVALID_INSTITUTION', 'Selected institution is invalid or inactive.');
      return;
    }
    resolvedInstitutionId = inst.id;
  } else if (state.institutions.length === 1 && state.institutions[0].isActive) {
    resolvedInstitutionId = state.institutions[0].id;
  }

  if (req.body.departmentId) {
    const dept = state.departments.find((d) => d.id === req.body.departmentId && d.isActive);
    if (!dept) {
      sendError(res, 400, 'INVALID_DEPARTMENT', 'Selected department is invalid or inactive.');
      return;
    }
    if (resolvedInstitutionId && dept.institutionId !== resolvedInstitutionId) {
      sendError(res, 400, 'DEPARTMENT_MISMATCH', 'Selected department does not belong to that institution.');
      return;
    }
    resolvedInstitutionId = dept.institutionId || resolvedInstitutionId;
    resolvedDepartmentId = dept.id;
  }

  const role: UserRole = 'student';
  const institutionalId = nextInstitutionalId(role);
  const user: UserRecord = {
    id: newId('usr-student'),
    firstName: req.body.firstName,
    lastName: req.body.lastName,
    fullName: `${req.body.firstName} ${req.body.lastName}`,
    email,
    passwordHash: bcrypt.hashSync(req.body.password, 10),
    role,
    institutionalId,
    institutionId: resolvedInstitutionId,
    departmentId: resolvedDepartmentId,
    assignedDepartmentIds: resolvedDepartmentId ? [resolvedDepartmentId] : [],
    status: 'active',
    mustChangePassword: false,
    isDemoAccount: false,
    telegramUsername: req.body.telegramUsername || '',
    avatarKey: 'student',
    totpSecret: null,
    totpEnabled: false,
    totpRecoveryCodeHashes: [],
    lastLoginAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  state.users.push(user);
  saveState();
  const { token, expiresAt } = issueToken(user.id);
  emitAudit(
    user,
    'USER_REGISTERED',
    'User',
    user.id,
    `New student registered: ${user.fullName} (${institutionalId}).`,
    { departmentId: user.departmentId },
    req.ip,
    { institutionId: user.institutionId || null, departmentId: user.departmentId }
  );
  emitNotification({
    targetRole: 'admin',
    institutionId: user.institutionId || null,
    departmentId: user.departmentId,
    title: 'New Student Registered',
    message: `${user.fullName} (${institutionalId}) joined as student.`,
    severity: 'info',
  });
  broadcastEvent(
    'STATE_INVALIDATED',
    { scope: 'users' },
    {
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: user.institutionId || null,
      targetDepartmentId: user.departmentId,
    }
  );
  res.status(201).json({ token, expiresAt, user: stripPassword(user), ...buildPublicState(user) });
});

const changePasswordSchema = z.object({
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

authRouter.post('/change-password', writeLimiter, requireAuth, validateBody(changePasswordSchema), (req: AuthedRequest, res) => {
  const policy = validatePasswordPolicy(req.body.newPassword);
  if (!policy.ok) {
    sendError(res, 400, 'WEAK_PASSWORD', policy.message);
    return;
  }
  req.user!.passwordHash = bcrypt.hashSync(req.body.newPassword, 10);
  req.user!.mustChangePassword = false;
  saveState();
  const revokedCount = revokeOtherTokensForUser(req.user!.id, req.token);
  emitAudit(
    req.user!,
    'PASSWORD_CHANGED',
    'User',
    req.user!.id,
    `${req.user!.fullName} updated account password (revoked ${revokedCount} other session${revokedCount === 1 ? '' : 's'}).`,
    { revokedOtherSessions: revokedCount },
    req.ip
  );
  res.json({ ok: true, revokedOtherSessions: revokedCount, user: stripPassword(req.user!) });
});

/** Rotates the current valid bearer token for a fresh expiring token (up to 7d max session lifetime). */
authRouter.post('/refresh', writeLimiter, requireAuth, (req: AuthedRequest, res) => {
  const rotated = refreshAuthToken(req.token);
  if (!rotated) {
    sendError(res, 401, 'SESSION_EXPIRED', 'Session has expired and cannot be refreshed. Please sign in again.');
    return;
  }
  res.json({
    token: rotated.token,
    expiresAt: rotated.expiresAt,
    user: stripPassword(rotated.user),
  });
});

const resetRequestSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(120),
  reason: z.string().trim().min(5).max(400).optional(),
});

authRouter.post('/request-admin-reset', loginLimiter, validateBody(resetRequestSchema), (req, res) => {
  const state = getState();
  const adminEmail = req.body.email.toLowerCase();
  const reason = req.body.reason || 'Password recovery requested via portal.';
  const user = state.users.find((u) => u.email.toLowerCase() === adminEmail);
  const emailAllowed = canSendRealEmail(user);
  const requestItem = {
    id: newId('pwr'),
    adminEmail,
    adminName: user?.fullName || adminEmail.split('@')[0],
    institutionId: user?.institutionId || state.institutions[0]?.id || '',
    reason,
    status: 'pending' as const,
    tempCode: null,
    tempCodeHash: null,
    tempCodeExpiresAt: null,
    tempCodeRedeemedAt: null,
    reviewedBy: null,
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  };
  state.passwordResetRequests.unshift(requestItem);
  saveState();
  emitAudit(
    user || null,
    'ADMIN_RESET_REQUESTED',
    'PasswordResetRequest',
    requestItem.id,
    `Password reset requested for ${adminEmail}.`,
    { emailSuppressed: !emailAllowed },
    req.ip,
    { institutionId: requestItem.institutionId || null }
  );
  emitNotification({
    targetRole: 'super_admin',
    title: 'Password Reset Requested',
    message: `${requestItem.adminName} requested a temporary reset code.`,
    severity: 'warning',
  });
  broadcastEvent('STATE_INVALIDATED', { scope: 'passwordResetRequests' }, { targetRoles: ['super_admin'] });
  res.status(201).json({ request: sanitizeResetRequestForState(requestItem), emailDispatched: false });
});

const redeemResetCodeSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(120),
  tempCode: z.string().trim().min(4, 'Enter the temporary reset code.').max(32),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

authRouter.post('/redeem-reset-code', loginLimiter, validateBody(redeemResetCodeSchema), (req, res) => {
  const email = req.body.email.toLowerCase();
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';

  const lockout = checkLoginLockout(email, clientIp);
  if (lockout.locked) {
    res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
    sendError(
      res,
      429,
      'ACCOUNT_LOCKED',
      `Too many failed attempts. Please wait ${lockout.retryAfterSeconds} second${lockout.retryAfterSeconds === 1 ? '' : 's'} and try again.`
    );
    return;
  }

  const policy = validatePasswordPolicy(req.body.newPassword);
  if (!policy.ok) {
    sendError(res, 400, 'WEAK_PASSWORD', policy.message);
    return;
  }

  const state = getState();
  const nowMs = Date.now();
  const user = state.users.find((u) => u.email.toLowerCase() === email && u.status !== 'suspended');
  const matchingRequest = state.passwordResetRequests.find(
    (r) =>
      r.adminEmail.toLowerCase() === email &&
      r.status === 'approved' &&
      Boolean(r.tempCodeHash) &&
      !r.tempCodeRedeemedAt &&
      (!r.tempCodeExpiresAt || Date.parse(r.tempCodeExpiresAt) > nowMs) &&
      verifyHashedOneTimeCode(req.body.tempCode, r.tempCodeHash)
  );

  if (!user || !matchingRequest) {
    recordLoginFailure(email, clientIp);
    sendError(res, 401, 'INVALID_RESET_CODE', 'Invalid email or expired reset code.');
    return;
  }

  clearLoginFailures(email, clientIp);
  user.passwordHash = bcrypt.hashSync(req.body.newPassword, 10);
  user.mustChangePassword = false;
  // Single-use atomic invalidation: clear hash immediately
  matchingRequest.tempCode = null;
  matchingRequest.tempCodeHash = null;
  matchingRequest.tempCodeRedeemedAt = new Date(nowMs).toISOString();
  matchingRequest.reviewedBy = matchingRequest.reviewedBy?.includes('Redeemed')
    ? matchingRequest.reviewedBy
    : `${matchingRequest.reviewedBy || 'Super Admin'} · Redeemed`;
  matchingRequest.reviewedAt = new Date(nowMs).toISOString();
  saveState();

  const revokedSessions = revokeAllTokensForUser(user.id);
  emitAudit(
    user,
    'PASSWORD_RESET_REDEEMED',
    'PasswordResetRequest',
    matchingRequest.id,
    `${user.fullName} redeemed an approved temporary reset code and updated password (${revokedSessions} session${revokedSessions === 1 ? '' : 's'} revoked).`,
    { revokedSessions },
    req.ip,
    { institutionId: user.institutionId || null }
  );
  broadcastEvent('STATE_INVALIDATED', { scope: 'passwordResetRequests' }, { targetRoles: ['super_admin'] });
  res.json({
    ok: true,
    revokedSessions,
    message: 'Password updated successfully. You can now sign in with your new password.',
  });
});

authRouter.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  revokeToken(req.token);
  res.json({ ok: true });
});

/** Revokes every active bearer token and pending SSE ticket for the signed-in user. */
authRouter.post('/logout-all', requireAuth, (req: AuthedRequest, res) => {
  const revokedCount = revokeAllTokensForUser(req.user!.id);
  emitAudit(
    req.user!,
    'AUTH_LOGOUT_ALL',
    'User',
    req.user!.id,
    `${req.user!.fullName} signed out of all devices (${revokedCount} session${revokedCount === 1 ? '' : 's'} revoked).`,
    { revokedCount },
    req.ip
  );
  res.json({ ok: true, revokedCount });
});
