import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sendError } from '../middleware/errors.ts';
import { writeLimiter } from '../middleware/rateLimit.ts';
import { requireRole } from '../middleware/rbac.ts';
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent } from '../realtime.ts';
import { emitAudit, emitNotification } from '../services/events.ts';
import {
  getState,
  newId,
  nextInstitutionalId,
  revokeAllTokensForUser,
  saveState,
  stripPassword,
} from '../store.ts';
import type { UserRecord, UserRole } from '../types.ts';

export const adminRouter = Router();

const patchTicketSchema = z.object({
  status: z.enum(['open', 'in_review', 'resolved']).optional(),
  resolutionNote: z.string().trim().max(1000).optional(),
});

adminRouter.patch(
  '/tickets/:id',
  writeLimiter,
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(patchTicketSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const ticket = state.tickets.find((t) => t.id === String(req.params.id));
    if (!ticket) {
      sendError(res, 404, 'TICKET_NOT_FOUND', 'Support ticket not found.');
      return;
    }
    if (req.body.status) ticket.status = req.body.status;
    if (req.body.resolutionNote !== undefined) ticket.resolutionNote = req.body.resolutionNote;
    ticket.updatedAt = new Date().toISOString();
    if (ticket.status === 'resolved') ticket.resolvedBy = req.user!.fullName;
    saveState();
    emitNotification({
      targetRole: 'all',
      targetUserId: ticket.requesterId,
      title: `Ticket ${ticket.ticketCode} Updated`,
      message: `Status changed to ${ticket.status.replace('_', ' ')}. ${ticket.resolutionNote}`.trim(),
      severity: ticket.status === 'resolved' ? 'success' : 'info',
    });
    emitAudit(req.user!, 'TICKET_UPDATED', 'SupportTicket', ticket.id, `Updated ${ticket.ticketCode} to ${ticket.status}.`, {}, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'tickets' });
    res.json({ ticket });
  }
);

const createUserSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128).optional(),
  role: z.enum(['student', 'teacher', 'admin']).optional(),
  departmentId: z.string().max(80).optional(),
  assignedDepartmentIds: z.array(z.string().max(80)).max(50).optional(),
  mustChangePassword: z.boolean().optional(),
  telegramUsername: z.string().trim().max(60).optional(),
});

function generateTemporaryPassword(): string {
  // Cryptographically random temporary password satisfying letters + numbers policy
  return `${crypto.randomBytes(9).toString('base64url')}A1!`;
}

adminRouter.post(
  '/admin/users',
  writeLimiter,
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(createUserSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const email = req.body.email.toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email)) {
      sendError(res, 409, 'EMAIL_EXISTS', 'Email already registered.');
      return;
    }
    const role: UserRole =
      req.user!.role === 'super_admin' && req.body.role
        ? req.body.role
        : req.body.role === 'teacher'
          ? 'teacher'
          : 'student';
    const departmentId = req.body.departmentId || state.departments[0]?.id || null;
    const dept = departmentId ? state.departments.find((d) => d.id === departmentId) : null;
    const generatedTemp = !req.body.password;
    const temporaryPassword = req.body.password || generateTemporaryPassword();
    const user: UserRecord = {
      id: newId(`usr-${role}`),
      firstName: req.body.firstName,
      lastName: req.body.lastName,
      fullName: `${req.body.firstName} ${req.body.lastName}`,
      email,
      passwordHash: bcrypt.hashSync(temporaryPassword, 10),
      role,
      institutionalId: nextInstitutionalId(role),
      institutionId: dept?.institutionId || state.institutions[0]?.id || '',
      departmentId,
      assignedDepartmentIds: req.body.assignedDepartmentIds || (departmentId ? [departmentId] : []),
      status: 'active',
      // Admin-created accounts must always change password on first login
      mustChangePassword: generatedTemp ? true : (req.body.mustChangePassword ?? true),
      isDemoAccount: false,
      telegramUsername: req.body.telegramUsername || '',
      avatarKey: role === 'teacher' ? 'teacher' : role === 'admin' ? 'admin' : null,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };
    state.users.push(user);
    saveState();
    emitAudit(req.user!, 'USER_CREATED', 'User', user.id, `Provisioned ${role} ${user.fullName} (${user.institutionalId}).`, {}, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'users' });
    res.status(201).json({
      user: stripPassword(user),
      ...(generatedTemp ? { temporaryPassword } : {}),
    });
  }
);

const patchUserSchema = z.object({
  status: z.enum(['active', 'pending', 'suspended']).optional(),
  mustChangePassword: z.boolean().optional(),
  departmentId: z.string().max(80).optional(),
  assignedDepartmentIds: z.array(z.string().max(80)).max(50).optional(),
});

adminRouter.patch(
  '/admin/users/:id',
  writeLimiter,
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(patchUserSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const user = state.users.find((u) => u.id === String(req.params.id));
    if (!user) {
      sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return;
    }
    if (req.body.status) {
      user.status = req.body.status;
      if (req.body.status === 'suspended') {
        revokeAllTokensForUser(user.id);
      }
    }
    if (req.body.mustChangePassword !== undefined) user.mustChangePassword = req.body.mustChangePassword;
    if (req.body.departmentId) user.departmentId = req.body.departmentId;
    if (req.body.assignedDepartmentIds) user.assignedDepartmentIds = req.body.assignedDepartmentIds;
    saveState();
    emitAudit(
      req.user!,
      'USER_UPDATED',
      'User',
      user.id,
      `Updated account settings for ${user.fullName} (${user.status}).`,
      { mustChangePassword: user.mustChangePassword },
      req.ip
    );
    broadcastEvent('STATE_INVALIDATED', { scope: 'users' });
    res.json({ user: stripPassword(user) });
  }
);

adminRouter.delete(
  '/admin/users/:id',
  writeLimiter,
  requireAuth,
  requireRole('admin', 'super_admin'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const target = state.users.find((u) => u.id === String(req.params.id));
    if (!target || target.role === 'super_admin') {
      sendError(res, 400, 'PROTECTED_ACCOUNT', 'Cannot delete this account.');
      return;
    }
    revokeAllTokensForUser(target.id);
    state.users = state.users.filter((u) => u.id !== target.id);
    saveState();
    emitAudit(req.user!, 'USER_DELETED', 'User', target.id, `Removed user ${target.fullName} (${target.institutionalId}).`, {}, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'users' });
    res.json({ ok: true });
  }
);

const policySchema = z.object({
  maxTabSwitches: z.number().int().min(1).max(10).optional(),
  framePollIntervalSeconds: z.number().int().min(5).max(60).optional(),
  mandatoryFullscreen: z.boolean().optional(),
  requireAccessCode: z.boolean().optional(),
  requireProctorHandshake: z.boolean().optional(),
  autoSubmitOnViolationLimit: z.boolean().optional(),
});

adminRouter.patch(
  '/policy',
  writeLimiter,
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(policySchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    Object.assign(state.policy, req.body);
    saveState();
    emitAudit(req.user!, 'SECURITY_POLICY_UPDATED', 'SecurityPolicy', 'global', 'Updated institutional exam security policy.', { ...state.policy }, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'policy' });
    res.json({ policy: state.policy });
  }
);
