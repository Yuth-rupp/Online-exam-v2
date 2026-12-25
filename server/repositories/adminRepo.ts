import type { DatabaseSync } from 'node:sqlite';
import type {
  AppState,
  AuditLog,
  BackupSnapshot,
  Department,
  GlobalSettings,
  Institution,
  NotificationItem,
  PasswordResetRequest,
  SecurityPolicy,
  SupportTicket,
} from '../types.ts';
import { safeParseJson } from './schema.ts';

export function loadInstitutions(db: DatabaseSync): Institution[] {
  return (db.prepare('SELECT * FROM institutions').all() as Array<Record<string, unknown>>).map(
    (r): Institution => ({
      id: String(r.id),
      name: String(r.name),
      code: String(r.code),
      domain: String(r.domain),
      location: String(r.location || ''),
      isActive: Boolean(r.is_active),
      createdAt: String(r.created_at),
    })
  );
}

export function saveInstitutions(db: DatabaseSync, institutions: Institution[]): void {
  const stmt = db.prepare(`
    INSERT INTO institutions (id, name, code, domain, location, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      code = excluded.code,
      domain = excluded.domain,
      location = excluded.location,
      is_active = excluded.is_active,
      created_at = excluded.created_at
  `);
  for (const inst of institutions) {
    stmt.run(inst.id, inst.name, inst.code, inst.domain, inst.location || '', inst.isActive ? 1 : 0, inst.createdAt);
  }
}

export function loadDepartments(db: DatabaseSync): Department[] {
  return (db.prepare('SELECT * FROM departments').all() as Array<Record<string, unknown>>).map(
    (r): Department => ({
      id: String(r.id),
      institutionId: r.institution_id ? String(r.institution_id) : '',
      name: String(r.name),
      code: String(r.code),
      headName: String(r.head_name || ''),
      description: String(r.description || ''),
      isActive: Boolean(r.is_active),
    })
  );
}

export function saveDepartments(
  db: DatabaseSync,
  departments: Department[],
  instIdSet: Set<string>
): void {
  const stmt = db.prepare(`
    INSERT INTO departments (id, institution_id, name, code, head_name, description, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      institution_id = excluded.institution_id,
      name = excluded.name,
      code = excluded.code,
      head_name = excluded.head_name,
      description = excluded.description,
      is_active = excluded.is_active
  `);
  for (const d of departments) {
    const instFk = d.institutionId && instIdSet.has(d.institutionId) ? d.institutionId : null;
    stmt.run(d.id, instFk, d.name, d.code, d.headName || '', d.description || '', d.isActive ? 1 : 0);
  }
}

export function loadNotifications(db: DatabaseSync): NotificationItem[] {
  return (
    db.prepare('SELECT * FROM notifications ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>
  ).map(
    (r): NotificationItem => ({
      id: String(r.id),
      targetRole: String(r.target_role) as NotificationItem['targetRole'],
      targetUserId: r.target_user_id ? String(r.target_user_id) : null,
      institutionId: r.institution_id ? String(r.institution_id) : null,
      title: String(r.title),
      message: String(r.message),
      severity: String(r.severity) as NotificationItem['severity'],
      readByUserIds: safeParseJson<string[]>(r.read_by_user_ids_json as string, []),
      createdAt: String(r.created_at),
    })
  );
}

export function saveNotifications(db: DatabaseSync, notifications: NotificationItem[]): void {
  const stmt = db.prepare(`
    INSERT INTO notifications (id, target_role, target_user_id, institution_id, title, message, severity, read_by_user_ids_json, created_at, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      target_role = excluded.target_role,
      target_user_id = excluded.target_user_id,
      institution_id = excluded.institution_id,
      title = excluded.title,
      message = excluded.message,
      severity = excluded.severity,
      read_by_user_ids_json = excluded.read_by_user_ids_json,
      created_at = excluded.created_at,
      sort_order = excluded.sort_order
  `);
  notifications.forEach((n, idx) => {
    stmt.run(
      n.id,
      n.targetRole,
      n.targetUserId || null,
      n.institutionId || null,
      n.title,
      n.message,
      n.severity,
      JSON.stringify(n.readByUserIds || []),
      n.createdAt,
      idx
    );
  });
}

export function loadTickets(db: DatabaseSync): SupportTicket[] {
  return (db.prepare('SELECT * FROM tickets ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>).map(
    (r): SupportTicket => ({
      id: String(r.id),
      ticketCode: String(r.ticket_code),
      requesterId: String(r.requester_id),
      category: String(r.category) as SupportTicket['category'],
      subject: String(r.subject),
      message: String(r.message),
      status: String(r.status) as SupportTicket['status'],
      resolutionNote: String(r.resolution_note || ''),
      resolvedBy: r.resolved_by ? String(r.resolved_by) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })
  );
}

export function saveTickets(db: DatabaseSync, tickets: SupportTicket[]): void {
  const stmt = db.prepare(`
    INSERT INTO tickets (
      id, ticket_code, requester_id, category, subject, message,
      status, resolution_note, resolved_by, created_at, updated_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      ticket_code = excluded.ticket_code,
      requester_id = excluded.requester_id,
      category = excluded.category,
      subject = excluded.subject,
      message = excluded.message,
      status = excluded.status,
      resolution_note = excluded.resolution_note,
      resolved_by = excluded.resolved_by,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      sort_order = excluded.sort_order
  `);
  tickets.forEach((t, idx) => {
    stmt.run(
      t.id,
      t.ticketCode,
      t.requesterId,
      t.category,
      t.subject,
      t.message,
      t.status,
      t.resolutionNote || '',
      t.resolvedBy || null,
      t.createdAt,
      t.updatedAt,
      idx
    );
  });
}

export function loadPasswordResetRequests(db: DatabaseSync): PasswordResetRequest[] {
  return (
    db.prepare('SELECT * FROM password_reset_requests ORDER BY sort_order ASC').all() as Array<
      Record<string, unknown>
    >
  ).map(
    (r): PasswordResetRequest => ({
      id: String(r.id),
      adminEmail: String(r.admin_email),
      adminName: String(r.admin_name),
      institutionId: String(r.institution_id || ''),
      reason: String(r.reason || ''),
      status: String(r.status) as PasswordResetRequest['status'],
      // Never load plaintext temp_code into active state; use temp_code_hash only
      tempCode: null,
      tempCodeHash: r.temp_code_hash ? String(r.temp_code_hash) : null,
      tempCodeExpiresAt: r.temp_code_expires_at ? String(r.temp_code_expires_at) : null,
      tempCodeRedeemedAt: r.temp_code_redeemed_at ? String(r.temp_code_redeemed_at) : null,
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      createdAt: String(r.created_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    })
  );
}

export function savePasswordResetRequests(
  db: DatabaseSync,
  requests: PasswordResetRequest[]
): void {
  const stmt = db.prepare(`
    INSERT INTO password_reset_requests (
      id, admin_email, admin_name, institution_id, reason, status,
      temp_code, temp_code_hash, temp_code_expires_at, temp_code_redeemed_at,
      reviewed_by, created_at, reviewed_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      admin_email = excluded.admin_email,
      admin_name = excluded.admin_name,
      institution_id = excluded.institution_id,
      reason = excluded.reason,
      status = excluded.status,
      temp_code = NULL,
      temp_code_hash = excluded.temp_code_hash,
      temp_code_expires_at = excluded.temp_code_expires_at,
      temp_code_redeemed_at = excluded.temp_code_redeemed_at,
      reviewed_by = excluded.reviewed_by,
      created_at = excluded.created_at,
      reviewed_at = excluded.reviewed_at,
      sort_order = excluded.sort_order
  `);
  requests.forEach((r, idx) => {
    stmt.run(
      r.id,
      r.adminEmail,
      r.adminName,
      r.institutionId || '',
      r.reason || '',
      r.status,
      r.tempCodeHash || null,
      r.tempCodeExpiresAt || null,
      r.tempCodeRedeemedAt || null,
      r.reviewedBy || null,
      r.createdAt,
      r.reviewedAt || null,
      idx
    );
  });
}

export function loadAuditLogs(db: DatabaseSync): AuditLog[] {
  return (
    db.prepare('SELECT * FROM audit_logs ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>
  ).map(
    (r): AuditLog => ({
      id: String(r.id),
      actorId: r.actor_id ? String(r.actor_id) : null,
      actorName: String(r.actor_name),
      role: String(r.role) as AuditLog['role'],
      institutionId: r.institution_id ? String(r.institution_id) : null,
      action: String(r.action),
      targetModel: String(r.target_model),
      targetId: String(r.target_id),
      summary: String(r.summary),
      ipAddress: String(r.ip_address),
      payload: safeParseJson<Record<string, unknown>>(r.payload_json as string, {}),
      createdAt: String(r.created_at),
    })
  );
}

export function saveAuditLogs(
  db: DatabaseSync,
  auditLogs: AuditLog[],
  userIdSet: Set<string>
): void {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (
      id, actor_id, actor_name, role, institution_id, action, target_model, target_id,
      summary, ip_address, payload_json, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      actor_id = excluded.actor_id,
      actor_name = excluded.actor_name,
      role = excluded.role,
      institution_id = excluded.institution_id,
      action = excluded.action,
      target_model = excluded.target_model,
      target_id = excluded.target_id,
      summary = excluded.summary,
      ip_address = excluded.ip_address,
      payload_json = excluded.payload_json,
      created_at = excluded.created_at,
      sort_order = excluded.sort_order
  `);
  auditLogs.forEach((a, idx) => {
    const actorFk = a.actorId && userIdSet.has(a.actorId) ? a.actorId : null;
    stmt.run(
      a.id,
      actorFk,
      a.actorName,
      a.role,
      a.institutionId || null,
      a.action,
      a.targetModel,
      a.targetId,
      a.summary,
      a.ipAddress,
      JSON.stringify(a.payload || {}),
      a.createdAt,
      idx
    );
  });
}

export function loadBackups(db: DatabaseSync): BackupSnapshot[] {
  return (db.prepare('SELECT * FROM backups ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>).map(
    (r): BackupSnapshot => ({
      id: String(r.id),
      label: String(r.label),
      sizeMb: Number(r.size_mb || 0),
      checksum: String(r.checksum),
      status: String(r.status) as BackupSnapshot['status'],
      tablesCount: Number(r.tables_count || 0),
      ...(r.backup_file ? { backupFile: String(r.backup_file) } : {}),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
    })
  );
}

export function saveBackups(db: DatabaseSync, backups: BackupSnapshot[]): void {
  const stmt = db.prepare(`
    INSERT INTO backups (
      id, label, size_mb, checksum, status, tables_count, backup_file, created_by, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      size_mb = excluded.size_mb,
      checksum = excluded.checksum,
      status = excluded.status,
      tables_count = excluded.tables_count,
      backup_file = excluded.backup_file,
      created_by = excluded.created_by,
      created_at = excluded.created_at,
      sort_order = excluded.sort_order
  `);
  backups.forEach((b, idx) => {
    stmt.run(
      b.id,
      b.label,
      b.sizeMb || 0,
      b.checksum,
      b.status,
      b.tablesCount || 0,
      b.backupFile || null,
      b.createdBy,
      b.createdAt,
      idx
    );
  });
}

export function loadPolicy(db: DatabaseSync, fallback: SecurityPolicy): SecurityPolicy {
  const row = db.prepare('SELECT * FROM security_policy WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  if (!row) return fallback;
  return {
    maxTabSwitches: Number(row.max_tab_switches),
    framePollIntervalSeconds: Number(row.frame_poll_interval_seconds),
    mandatoryFullscreen: Boolean(row.mandatory_fullscreen),
    requireAccessCode: Boolean(row.require_access_code),
    requireProctorHandshake: Boolean(row.require_proctor_handshake),
    autoSubmitOnViolationLimit: Boolean(row.auto_submit_on_violation_limit),
  };
}

export function savePolicy(db: DatabaseSync, policy: SecurityPolicy): void {
  db.prepare(`
    INSERT INTO security_policy (
      id, max_tab_switches, frame_poll_interval_seconds, mandatory_fullscreen,
      require_access_code, require_proctor_handshake, auto_submit_on_violation_limit
    ) VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      max_tab_switches = excluded.max_tab_switches,
      frame_poll_interval_seconds = excluded.frame_poll_interval_seconds,
      mandatory_fullscreen = excluded.mandatory_fullscreen,
      require_access_code = excluded.require_access_code,
      require_proctor_handshake = excluded.require_proctor_handshake,
      auto_submit_on_violation_limit = excluded.auto_submit_on_violation_limit
  `).run(
    policy.maxTabSwitches,
    policy.framePollIntervalSeconds,
    policy.mandatoryFullscreen ? 1 : 0,
    policy.requireAccessCode ? 1 : 0,
    policy.requireProctorHandshake ? 1 : 0,
    policy.autoSubmitOnViolationLimit ? 1 : 0
  );
}

export function loadPoliciesByInstitution(db: DatabaseSync): Record<string, SecurityPolicy> {
  const rows = db.prepare('SELECT * FROM institution_security_policies').all() as Array<Record<string, unknown>>;
  const map: Record<string, SecurityPolicy> = {};
  for (const row of rows) {
    map[String(row.institution_id)] = {
      maxTabSwitches: Number(row.max_tab_switches),
      framePollIntervalSeconds: Number(row.frame_poll_interval_seconds),
      mandatoryFullscreen: Boolean(row.mandatory_fullscreen),
      requireAccessCode: Boolean(row.require_access_code),
      requireProctorHandshake: Boolean(row.require_proctor_handshake),
      autoSubmitOnViolationLimit: Boolean(row.auto_submit_on_violation_limit),
    };
  }
  return map;
}

export function savePoliciesByInstitution(
  db: DatabaseSync,
  policies: Record<string, SecurityPolicy> | undefined
): void {
  db.exec('DELETE FROM institution_security_policies');
  if (!policies) return;
  const stmt = db.prepare(`
    INSERT INTO institution_security_policies (
      institution_id, max_tab_switches, frame_poll_interval_seconds, mandatory_fullscreen,
      require_access_code, require_proctor_handshake, auto_submit_on_violation_limit
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const [institutionId, policy] of Object.entries(policies)) {
    if (!institutionId) continue;
    stmt.run(
      institutionId,
      policy.maxTabSwitches,
      policy.framePollIntervalSeconds,
      policy.mandatoryFullscreen ? 1 : 0,
      policy.requireAccessCode ? 1 : 0,
      policy.requireProctorHandshake ? 1 : 0,
      policy.autoSubmitOnViolationLimit ? 1 : 0
    );
  }
}

export function loadGlobalSettings(db: DatabaseSync, fallback: GlobalSettings): GlobalSettings {
  const row = db.prepare('SELECT * FROM global_settings WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  if (!row) return fallback;
  return {
    platformName: String(row.platform_name),
    maintenanceMode: Boolean(row.maintenance_mode),
    publicRegistrationEnabled: Boolean(row.public_registration_enabled),
    defaultPassingPercent: Number(row.default_passing_percent),
    defaultTabSwitchLimit: Number(row.default_tab_switch_limit),
    defaultFramePollSeconds: Number(row.default_frame_poll_seconds),
    emailAlertsEnabled: Boolean(row.email_alerts_enabled),
    telegramAlertsEnabled: Boolean(row.telegram_alerts_enabled),
    webhookAlertsEnabled: Boolean(row.webhook_alerts_enabled),
  };
}

export function saveGlobalSettings(db: DatabaseSync, globalSettings: GlobalSettings): void {
  db.prepare(`
    INSERT INTO global_settings (
      id, platform_name, maintenance_mode, public_registration_enabled,
      default_passing_percent, default_tab_switch_limit, default_frame_poll_seconds,
      email_alerts_enabled, telegram_alerts_enabled, webhook_alerts_enabled
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      platform_name = excluded.platform_name,
      maintenance_mode = excluded.maintenance_mode,
      public_registration_enabled = excluded.public_registration_enabled,
      default_passing_percent = excluded.default_passing_percent,
      default_tab_switch_limit = excluded.default_tab_switch_limit,
      default_frame_poll_seconds = excluded.default_frame_poll_seconds,
      email_alerts_enabled = excluded.email_alerts_enabled,
      telegram_alerts_enabled = excluded.telegram_alerts_enabled,
      webhook_alerts_enabled = excluded.webhook_alerts_enabled
  `).run(
    globalSettings.platformName,
    globalSettings.maintenanceMode ? 1 : 0,
    globalSettings.publicRegistrationEnabled !== false ? 1 : 0,
    globalSettings.defaultPassingPercent,
    globalSettings.defaultTabSwitchLimit,
    globalSettings.defaultFramePollSeconds,
    globalSettings.emailAlertsEnabled ? 1 : 0,
    globalSettings.telegramAlertsEnabled ? 1 : 0,
    globalSettings.webhookAlertsEnabled ? 1 : 0
  );
}

export function loadIdCounters(
  db: DatabaseSync,
  fallback: AppState['idCounters']
): AppState['idCounters'] {
  const row = db.prepare('SELECT * FROM id_counters WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  if (!row) return fallback;
  return {
    student: Number(row.student || 0),
    teacher: Number(row.teacher || 0),
    admin: Number(row.admin || 0),
    super_admin: Number(row.super_admin || 0),
    ticket: Number(row.ticket || 0),
    receipt: Number(row.receipt || 0),
  };
}

export function saveIdCounters(db: DatabaseSync, idCounters: AppState['idCounters']): void {
  db.prepare(`
    INSERT INTO id_counters (id, student, teacher, admin, super_admin, ticket, receipt)
    VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      student = excluded.student,
      teacher = excluded.teacher,
      admin = excluded.admin,
      super_admin = excluded.super_admin,
      ticket = excluded.ticket,
      receipt = excluded.receipt
  `).run(
    idCounters.student || 0,
    idCounters.teacher || 0,
    idCounters.admin || 0,
    idCounters.super_admin || 0,
    idCounters.ticket || 0,
    idCounters.receipt || 0
  );
}

export function insertAuditLogRow(
  db: DatabaseSync,
  log: AuditLog,
  actorExists: boolean,
  maxKeep = 300
): void {
  db.prepare(`
    INSERT INTO audit_logs (
      id, actor_id, actor_name, role, institution_id, action, target_model, target_id,
      summary, ip_address, payload_json, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      summary = excluded.summary,
      payload_json = excluded.payload_json
  `).run(
    log.id,
    actorExists ? log.actorId : null,
    log.actorName,
    log.role,
    log.institutionId || null,
    log.action,
    log.targetModel,
    log.targetId,
    log.summary,
    log.ipAddress,
    JSON.stringify(log.payload || {}),
    log.createdAt,
    -Date.now()
  );
  if (maxKeep > 0) {
    db.prepare(`
      DELETE FROM audit_logs
      WHERE id NOT IN (
        SELECT id FROM audit_logs ORDER BY created_at DESC, sort_order ASC LIMIT ?
      )
    `).run(maxKeep);
  }
}

export function insertNotificationRow(
  db: DatabaseSync,
  n: NotificationItem,
  maxKeep = 150
): void {
  db.prepare(`
    INSERT INTO notifications (
      id, target_role, target_user_id, institution_id, title, message,
      severity, read_by_user_ids_json, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      read_by_user_ids_json = excluded.read_by_user_ids_json
  `).run(
    n.id,
    n.targetRole,
    n.targetUserId || null,
    n.institutionId || null,
    n.title,
    n.message,
    n.severity,
    JSON.stringify(n.readByUserIds || []),
    n.createdAt,
    -Date.now()
  );
  if (maxKeep > 0) {
    db.prepare(`
      DELETE FROM notifications
      WHERE id NOT IN (
        SELECT id FROM notifications ORDER BY created_at DESC, sort_order ASC LIMIT ?
      )
    `).run(maxKeep);
  }
}

export function upsertBackupRow(db: DatabaseSync, b: BackupSnapshot): void {
  db.prepare(`
    INSERT INTO backups (
      id, label, size_mb, checksum, status, tables_count, backup_file, created_by, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      size_mb = excluded.size_mb,
      checksum = excluded.checksum,
      status = excluded.status,
      tables_count = excluded.tables_count,
      backup_file = excluded.backup_file,
      created_by = excluded.created_by,
      created_at = excluded.created_at
  `).run(
    b.id,
    b.label,
    b.sizeMb,
    b.checksum,
    b.status,
    b.tablesCount,
    b.backupFile || null,
    b.createdBy,
    b.createdAt,
    -Date.now()
  );
}

export function deleteBackupRow(db: DatabaseSync, backupId: string): void {
  db.prepare('DELETE FROM backups WHERE id = ?').run(backupId);
}

export function updateReceiptCounter(db: DatabaseSync, receiptCounter: number): void {
  const result = db
    .prepare('UPDATE id_counters SET receipt = MAX(receipt, ?) WHERE id = 1')
    .run(receiptCounter);
  if (Number(result.changes || 0) === 0) {
    db.prepare(`
      INSERT INTO id_counters (id, student, teacher, admin, super_admin, ticket, receipt)
      VALUES (1, 0, 0, 0, 0, 0, ?)
    `).run(receiptCounter);
  }
}

