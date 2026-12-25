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
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent } from '../realtime.ts';
import { buildPublicState, emitAudit, emitNotification } from '../services/events.ts';
import { checkLoginLockout, clearLoginFailures, recordLoginFailure } from '../services/lockout.ts';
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
    sendError(
      res,
      404,
      'DEMO_DISABLED',
      'No demo account is available for this role.'
    );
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
  broadcastEvent('STATE_INVALIDATED', { scope: 'users' });
  res.status(201).json({ token, expiresAt, user: stripPassword(user), ...buildPublicState(user) });
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid institutional email address.').max(120),
  password: z.string().min(1, 'Password is required.').max(128),
  requireOtp: z.boolean().optional(),
});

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
  // Constant-time-style check: always run bcrypt.compareSync even when account does not exist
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

  if (user.role === 'super_admin' && req.body.requireOtp !== false) {
    const challenge = issueSuperAdminOtp(user.id);
    const emailAllowed = canSendRealEmail(user);
    if (!isProduction() || !emailAllowed) {
      logger.info('super_admin_otp_issued', {
        email: user.email,
        challengeId: challenge.challengeId,
        emailSuppressed: !emailAllowed,
        note: !emailAllowed
          ? 'Demo accounts never send real email; OTP surfaced in preview response.'
          : 'SMTP not configured; OTP returned in non-production preview response.',
      });
    }
    res.json({
      requiresOtp: true,
      challengeId: challenge.challengeId,
      ...(!isProduction() || !emailAllowed ? { previewCode: challenge.previewCode } : {}),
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
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit verification code.'),
});

authRouter.post('/verify-otp', loginLimiter, validateBody(verifyOtpSchema), (req, res) => {
  const userId = verifySuperAdminOtp(req.body.challengeId, req.body.code);
  if (!userId) {
    sendError(res, 401, 'INVALID_OTP', 'Invalid or expired 6-digit verification code.');
    return;
  }
  const user = getState().users.find((u) => u.id === userId);
  if (!user) {
    sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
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

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(60),
  lastName: z.string().trim().min(1, 'Last name is required.').max(60),
  email: z.string().trim().email('Enter a valid email address.').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  role: z.enum(['student', 'teacher']).optional(),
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
  const role: UserRole = req.body.role || 'student';
  const requestedInstitution = req.body.institutionId
    ? state.institutions.find((i) => i.id === req.body.institutionId) || null
    : null;
  const dept = req.body.departmentId
    ? state.departments.find(
        (d) =>
          d.id === req.body.departmentId &&
          (!requestedInstitution || d.institutionId === requestedInstitution.id)
      ) || null
    : null;
  const institutionId = dept?.institutionId || requestedInstitution?.id || state.institutions[0]?.id || '';
  const institutionalId = nextInstitutionalId(role);
  const avatarKey: UserRecord['avatarKey'] = role;
  const user: UserRecord = {
    id: newId(`usr-${role}`),
    firstName: req.body.firstName,
    lastName: req.body.lastName,
    fullName: `${req.body.firstName} ${req.body.lastName}`,
    email,
    passwordHash: bcrypt.hashSync(req.body.password, 10),
    role,
    institutionalId,
    institutionId,
    departmentId: dept?.id || null,
    assignedDepartmentIds: dept ? [dept.id] : [],
    status: 'active',
    mustChangePassword: false,
    isDemoAccount: false,
    telegramUsername: req.body.telegramUsername || '',
    avatarKey,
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
    `New ${role.replace('_', ' ')} registered: ${user.fullName} (${institutionalId}).`,
    { departmentId: user.departmentId },
    req.ip
  );
  emitNotification({
    targetRole: 'admin',
    title: 'New Account Registered',
    message: `${user.fullName} (${institutionalId}) joined as ${role.replace('_', ' ')}.`,
    severity: 'info',
  });
  broadcastEvent('STATE_INVALIDATED', { scope: 'users' });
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
  // Revoke all other active sessions on password change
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
    req.ip
  );
  emitNotification({
    targetRole: 'super_admin',
    title: 'Admin Password Reset Requested',
    message: `${requestItem.adminName} requested a temporary reset code.`,
    severity: 'warning',
  });
  broadcastEvent('STATE_INVALIDATED', { scope: 'passwordResetRequests' });
  res.status(201).json({ request: requestItem, emailDispatched: false });
});

const redeemResetCodeSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(120),
  tempCode: z.string().trim().min(4, 'Enter the temporary reset code.').max(32),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

function constantTimeCodeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim().toUpperCase(), 'utf8');
  const b = Buffer.from(expected.trim().toUpperCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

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
  const user = state.users.find((u) => u.email.toLowerCase() === email && u.status !== 'suspended');
  const matchingRequest = state.passwordResetRequests.find(
    (r) =>
      r.adminEmail.toLowerCase() === email &&
      r.status === 'approved' &&
      Boolean(r.tempCode) &&
      constantTimeCodeMatch(req.body.tempCode, r.tempCode!)
  );

  if (!user || !matchingRequest) {
    recordLoginFailure(email, clientIp);
    sendError(res, 401, 'INVALID_RESET_CODE', 'Invalid email or expired reset code.');
    return;
  }

  clearLoginFailures(email, clientIp);
  user.passwordHash = bcrypt.hashSync(req.body.newPassword, 10);
  user.mustChangePassword = false;
  matchingRequest.tempCode = null;
  matchingRequest.reviewedBy = matchingRequest.reviewedBy?.includes('Redeemed')
    ? matchingRequest.reviewedBy
    : `${matchingRequest.reviewedBy || 'Super Admin'} · Redeemed`;
  matchingRequest.reviewedAt = new Date().toISOString();
  saveState();

  const revokedSessions = revokeAllTokensForUser(user.id);
  emitAudit(
    user,
    'PASSWORD_RESET_REDEEMED',
    'PasswordResetRequest',
    matchingRequest.id,
    `${user.fullName} redeemed an approved temporary reset code and updated password (${revokedSessions} session${revokedSessions === 1 ? '' : 's'} revoked).`,
    { revokedSessions },
    req.ip
  );
  broadcastEvent('STATE_INVALIDATED', { scope: 'passwordResetRequests' });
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
