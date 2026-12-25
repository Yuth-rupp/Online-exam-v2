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
import {
  canAdminAccessDepartment,
  canAdminAccessInstitution,
  canAdminAccessUser,
  canManageTicket,
  getInstitutionIdForTicket,
  getPolicyForInstitution,
} from '../services/access.ts';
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
    if (!canManageTicket(state, req.user!, ticket)) {
      sendError(res, 403, 'FORBIDDEN', 'You cannot manage tickets outside your institution or department scope.');
      return;
    }
    const instId = getInstitutionIdForTicket(state, ticket);
    if (req.body.status) ticket.status = req.body.status;
    if (req.body.resolutionNote !== undefined) ticket.resolutionNote = req.body.resolutionNote;
    ticket.updatedAt = new Date().toISOString();
    if (ticket.status === 'resolved') ticket.resolvedBy = req.user!.fullName;
    saveState();
    emitNotification({
      targetRole: 'all',
      targetUserId: ticket.requesterId,
      institutionId: instId || null,
      title: `Ticket ${ticket.ticketCode} Updated`,
      message: `Status changed to ${ticket.status.replace('_', ' ')}. ${ticket.resolutionNote}`.trim(),
      severity: ticket.status === 'resolved' ? 'success' : 'info',
    });
    emitAudit(
      req.user!,
      'TICKET_UPDATED',
      'SupportTicket',
      ticket.id,
      `Updated ${ticket.ticketCode} to ${ticket.status}.`,
      {},
      req.ip,
      { institutionId: instId || null }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'tickets' },
      {
        targetUserId: ticket.requesterId,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
      }
    );
    res.json({ ticket });
  }
);

const createUserSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128).optional(),
  role: z.enum(['student', 'teacher', 'admin']).optional(),
  institutionId: z.string().max(80).optional(),
  departmentId: z.string().max(80).optional(),
  assignedDepartmentIds: z.array(z.string().max(80)).max(50).optional(),
  mustChangePassword: z.boolean().optional(),
  telegramUsername: z.string().trim().max(60).optional(),
});

function generateTemporaryPassword(): string {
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
    const actor = req.user!;
    const email = req.body.email.toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email)) {
      sendError(res, 409, 'EMAIL_EXISTS', 'Email already registered.');
      return;
    }

    // Only super_admin may create another admin
    if (actor.role === 'admin' && req.body.role === 'admin') {
      sendError(res, 403, 'FORBIDDEN', 'Only a Super Admin can create administrator accounts.');
      return;
    }

    const role: UserRole =
      actor.role === 'super_admin' && req.body.role
        ? req.body.role
        : req.body.role === 'teacher'
          ? 'teacher'
          : 'student';

    // Validate institution scope
    let institutionId = actor.role === 'admin' ? actor.institutionId : (req.body.institutionId || '');
    if (actor.role === 'admin' && req.body.institutionId && req.body.institutionId !== actor.institutionId) {
      sendError(res, 403, 'FORBIDDEN', 'Admins can only create users inside their own institution.');
      return;
    }

    let departmentId: string | null = null;
    if (req.body.departmentId) {
      const dept = state.departments.find((d) => d.id === req.body.departmentId);
      if (!dept) {
        sendError(res, 400, 'INVALID_DEPARTMENT', 'Selected department does not exist.');
        return;
      }
      if (actor.role === 'admin' && !canAdminAccessDepartment(state, actor, dept.id)) {
        sendError(res, 403, 'FORBIDDEN', 'Department is outside your assigned scope.');
        return;
      }
      if (institutionId && dept.institutionId && dept.institutionId !== institutionId) {
        sendError(res, 400, 'DEPARTMENT_MISMATCH', 'Department does not belong to the selected institution.');
        return;
      }
      departmentId = dept.id;
      institutionId = dept.institutionId || institutionId;
    } else if (!institutionId && state.institutions.length === 1) {
      institutionId = state.institutions[0].id;
    }

    const assignedDepartmentIds = req.body.assignedDepartmentIds
      ? req.body.assignedDepartmentIds.filter((dId: string) =>
          actor.role === 'super_admin' ? state.departments.some((d) => d.id === dId) : canAdminAccessDepartment(state, actor, dId)
        )
      : (departmentId ? [departmentId] : []);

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
      institutionId,
      departmentId,
      assignedDepartmentIds,
      status: 'active',
      mustChangePassword: generatedTemp ? true : (req.body.mustChangePassword ?? true),
      isDemoAccount: false,
      telegramUsername: req.body.telegramUsername || '',
      avatarKey: role === 'teacher' ? 'teacher' : role === 'admin' ? 'admin' : null,
      totpSecret: null,
      totpEnabled: false,
      totpRecoveryCodeHashes: [],
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };
    state.users.push(user);
    saveState();
    emitAudit(
      actor,
      'USER_CREATED',
      'User',
      user.id,
      `Provisioned ${role} ${user.fullName} (${user.institutionalId}).`,
      {},
      req.ip,
      { institutionId: institutionId || null, departmentId }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'users' },
      {
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: institutionId || null,
        targetDepartmentId: departmentId,
      }
    );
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
    const actor = req.user!;
    const user = state.users.find((u) => u.id === String(req.params.id));
    if (!user) {
      sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return;
    }
    if (!canAdminAccessUser(state, actor, user)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to modify this user.');
      return;
    }
    if (req.body.departmentId) {
      const dept = state.departments.find((d) => d.id === req.body.departmentId);
      if (!dept || (actor.role === 'admin' && !canAdminAccessDepartment(state, actor, dept.id))) {
        sendError(res, 403, 'FORBIDDEN', 'Department is outside your assigned institution or scope.');
        return;
      }
      user.departmentId = dept.id;
    }
    if (req.body.assignedDepartmentIds) {
      for (const dId of req.body.assignedDepartmentIds) {
        if (actor.role === 'admin' && !canAdminAccessDepartment(state, actor, dId)) {
          sendError(res, 403, 'FORBIDDEN', 'One or more assigned departments are outside your scope.');
          return;
        }
      }
      user.assignedDepartmentIds = req.body.assignedDepartmentIds;
    }
    if (req.body.status) {
      user.status = req.body.status;
      if (req.body.status === 'suspended') {
        revokeAllTokensForUser(user.id);
      }
    }
    if (req.body.mustChangePassword !== undefined) user.mustChangePassword = req.body.mustChangePassword;
    saveState();
    emitAudit(
      actor,
      'USER_UPDATED',
      'User',
      user.id,
      `Updated account settings for ${user.fullName} (${user.status}).`,
      { mustChangePassword: user.mustChangePassword },
      req.ip,
      { institutionId: user.institutionId || null, departmentId: user.departmentId }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'users' },
      {
        targetUserId: user.id,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: user.institutionId || null,
        targetDepartmentId: user.departmentId,
      }
    );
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
    const actor = req.user!;
    const target = state.users.find((u) => u.id === String(req.params.id));
    if (!target) {
      sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return;
    }
    if (!canAdminAccessUser(state, actor, target)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to delete this user.');
      return;
    }
    if (target.role === 'super_admin') {
      sendError(res, 400, 'PROTECTED_ACCOUNT', 'Cannot delete this account.');
      return;
    }
    revokeAllTokensForUser(target.id);
    state.users = state.users.filter((u) => u.id !== target.id);
    saveState();
    emitAudit(
      actor,
      'USER_DELETED',
      'User',
      target.id,
      `Removed user ${target.fullName} (${target.institutionalId}).`,
      {},
      req.ip,
      { institutionId: target.institutionId || null, departmentId: target.departmentId }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'users' },
      {
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: target.institutionId || null,
        targetDepartmentId: target.departmentId,
      }
    );
    res.json({ ok: true });
  }
);

const policySchema = z.object({
  institutionId: z.string().max(80).optional(),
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
    const actor = req.user!;
    const { institutionId: requestedInstitutionId, ...policyPatch } = req.body;

    if (actor.role === 'admin') {
      if (requestedInstitutionId && !canAdminAccessInstitution(actor, requestedInstitutionId)) {
        sendError(res, 403, 'FORBIDDEN', 'Admins cannot modify another institution security policy.');
        return;
      }
      if (!actor.institutionId) {
        sendError(res, 403, 'NO_INSTITUTION', 'Your admin account is not assigned to an institution.');
        return;
      }
      const existing = { ...getPolicyForInstitution(state, actor.institutionId) };
      const updated = { ...existing, ...policyPatch };
      if (!state.policiesByInstitution) state.policiesByInstitution = {};
      state.policiesByInstitution[actor.institutionId] = updated;
      saveState();
      emitAudit(
        actor,
        'SECURITY_POLICY_UPDATED',
        'SecurityPolicy',
        actor.institutionId,
        'Updated institutional exam security policy.',
        { ...updated },
        req.ip,
        { institutionId: actor.institutionId }
      );
      broadcastEvent(
        'STATE_INVALIDATED',
        { scope: 'policy' },
        {
          targetRoles: ['student', 'teacher', 'admin', 'super_admin'],
          targetInstitutionId: actor.institutionId,
        }
      );
      res.json({ policy: updated, institutionId: actor.institutionId });
      return;
    }

    // super_admin: update a specific institution if requestedInstitutionId is provided, else default global template
    if (requestedInstitutionId) {
      if (!state.institutions.some((i) => i.id === requestedInstitutionId)) {
        sendError(res, 404, 'INSTITUTION_NOT_FOUND', 'Institution not found.');
        return;
      }
      const existing = { ...getPolicyForInstitution(state, requestedInstitutionId) };
      const updated = { ...existing, ...policyPatch };
      if (!state.policiesByInstitution) state.policiesByInstitution = {};
      state.policiesByInstitution[requestedInstitutionId] = updated;
      saveState();
      emitAudit(
        actor,
        'SECURITY_POLICY_UPDATED',
        'SecurityPolicy',
        requestedInstitutionId,
        `Updated security policy for institution ${requestedInstitutionId}.`,
        { ...updated },
        req.ip,
        { institutionId: requestedInstitutionId }
      );
      broadcastEvent(
        'STATE_INVALIDATED',
        { scope: 'policy' },
        {
          targetRoles: ['student', 'teacher', 'admin', 'super_admin'],
          targetInstitutionId: requestedInstitutionId,
        }
      );
      res.json({ policy: updated, institutionId: requestedInstitutionId });
      return;
    }

    Object.assign(state.policy, policyPatch);
    saveState();
    emitAudit(
      actor,
      'SECURITY_POLICY_UPDATED',
      'SecurityPolicy',
      'global',
      'Updated default exam security policy.',
      { ...state.policy },
      req.ip
    );
    broadcastEvent('STATE_INVALIDATED', { scope: 'policy' }, { broadcastAllAuthenticated: true });
    res.json({ policy: state.policy });
  }
);
