import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sendError } from '../middleware/errors.ts';
import { writeLimiter } from '../middleware/rateLimit.ts';
import { sanitizeImageUrl } from '../middleware/security.ts';
import { validateBody } from '../middleware/validate.ts';
import { emitAudit } from '../services/events.ts';
import { getUserSettings, stripPassword, updateUserSettings } from '../store.ts';

export const meRouter = Router();

const rolePreferencesSchema = z
  .object({
    examFontSize: z.enum(['normal', 'large']).optional(),
    highContrastExamMode: z.boolean().optional(),
    reducedMotion: z.boolean().optional(),
    defaultExamDurationMinutes: z.number().int().min(10).max(300).optional(),
    proctorAlertChime: z.boolean().optional(),
    aiRubricAutoSuggest: z.boolean().optional(),
    compactTables: z.boolean().optional(),
  })
  .strip();

// Strict allowlist schema; strips any client-supplied userId/id/role fields so a user
// can NEVER read or mutate another user's preferences.
const updateSettingsSchema = z
  .object({
    theme: z.enum(['light', 'dark']).optional(),
    notifyInApp: z.boolean().optional(),
    notifySound: z.boolean().optional(),
    telegramUsername: z.string().trim().max(60).optional(),
    avatarUrl: z.string().max(3_000_000).nullable().optional(),
    rolePreferences: rolePreferencesSchema.optional(),
  })
  .strip();

meRouter.get('/me/settings', requireAuth, (req: AuthedRequest, res) => {
  const settings = getUserSettings(req.user!);
  res.json({ settings });
});

meRouter.patch(
  '/me/settings',
  writeLimiter,
  requireAuth,
  validateBody(updateSettingsSchema),
  (req: AuthedRequest, res) => {
    const patch: {
      theme?: 'light' | 'dark';
      notifyInApp?: boolean;
      notifySound?: boolean;
      telegramUsername?: string;
      avatarUrl?: string | null;
      rolePreferences?: z.infer<typeof rolePreferencesSchema>;
    } = {};

    if (req.body.theme !== undefined) patch.theme = req.body.theme;
    if (req.body.notifyInApp !== undefined) patch.notifyInApp = req.body.notifyInApp;
    if (req.body.notifySound !== undefined) patch.notifySound = req.body.notifySound;
    if (req.body.telegramUsername !== undefined) {
      patch.telegramUsername = req.body.telegramUsername;
    }
    if (req.body.avatarUrl !== undefined) {
      if (req.body.avatarUrl === null || req.body.avatarUrl === '') {
        patch.avatarUrl = null;
      } else {
        const sanitized = sanitizeImageUrl(req.body.avatarUrl);
        if (!sanitized) {
          sendError(
            res,
            400,
            'INVALID_AVATAR',
            'Avatar must be a valid PNG, JPG, WEBP, or GIF image (max 2 MB) or HTTPS URL.'
          );
          return;
        }
        patch.avatarUrl = sanitized;
      }
    }
    if (req.body.rolePreferences !== undefined) {
      patch.rolePreferences = req.body.rolePreferences;
    }

    const updated = updateUserSettings(req.user!, patch);
    emitAudit(
      req.user!,
      'USER_SETTINGS_UPDATED',
      'UserSettings',
      req.user!.id,
      `${req.user!.fullName} updated personal account preferences.`,
      { theme: updated.theme, notifyInApp: updated.notifyInApp, notifySound: updated.notifySound },
      req.ip
    );
    res.json({ settings: updated, user: stripPassword(req.user!) });
  }
);
