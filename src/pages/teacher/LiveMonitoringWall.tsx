import React, { useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Clock,
  MessageSquareWarning,
  OctagonX,
  Search,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { resolveAvatar } from '../../lib/assets';
import { formatCountdown, relativeTime } from '../../lib/utils';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Avatar, Badge, Button, Modal, ProgressRing } from '../../components/ui';
import { SessionSnapshotStrip } from '../../components/proctor/SessionSnapshotStrip';
import type { ExamSession, FlagSeverity } from '../../types';

type SessionFilter = 'all' | 'in_progress' | 'flagged' | 'waiting_handshake' | 'submitted' | 'offline';

const FILTER_OPTIONS: Array<{ id: SessionFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'flagged', label: 'Flagged' },
  { id: 'waiting_handshake', label: 'Handshakes' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'offline', label: 'Offline' },
];

export function LiveMonitoringWall() {
  const { data, token, globalSearch, presenceMap, getServerNowMs, pushToast, refreshState } = useApp();
  const [filter, setFilter] = useState<SessionFilter>('all');
  const [localQuery, setLocalQuery] = useState('');
  const [eventSeverity, setEventSeverity] = useState<'all' | FlagSeverity>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [forceEndTarget, setForceEndTarget] = useState<ExamSession | null>(null);
  const [warningTarget, setWarningTarget] = useState<ExamSession | null>(null);
  const [warningMsg, setWarningMsg] = useState('Please keep your exam window in fullscreen focus.');

  const getPresenceStatus = (session: ExamSession) => {
    return (
      presenceMap[session.studentId]?.status ||
      (session.status === 'in_progress' || session.status === 'flagged' ? 'in_exam' : 'disconnected')
    );
  };

  const counts = useMemo(() => {
    const result: Record<SessionFilter, number> = {
      all: 0,
      in_progress: 0,
      flagged: 0,
      waiting_handshake: 0,
      submitted: 0,
      offline: 0,
    };
    if (!data) return result;
    result.all = data.sessions.length;
    for (const s of data.sessions) {
      if (s.status === 'in_progress') result.in_progress += 1;
      if (s.status === 'flagged') result.flagged += 1;
      if (s.status === 'waiting_handshake') result.waiting_handshake += 1;
      if (s.status === 'submitted' || s.status === 'force_ended') result.submitted += 1;
      const presence =
        presenceMap[s.studentId]?.status ||
        (s.status === 'in_progress' || s.status === 'flagged' ? 'in_exam' : 'disconnected');
      if (presence === 'disconnected') result.offline += 1;
    }
    return result;
  }, [data, presenceMap]);

  const sessions = useMemo(() => {
    if (!data) return [];
    const q = (localQuery || globalSearch).trim().toLowerCase();
    const statusPriority: Record<string, number> = {
      flagged: 0,
      waiting_handshake: 1,
      in_progress: 2,
      submitted: 3,
      force_ended: 4,
    };
    const riskOf = (s: ExamSession) =>
      typeof s.riskScore === 'number' ? s.riskScore : Math.max(0, 100 - s.trustScore);

    return data.sessions
      .filter((s) => {
        if (filter === 'in_progress' && s.status !== 'in_progress') return false;
        if (filter === 'flagged' && s.status !== 'flagged') return false;
        if (filter === 'waiting_handshake' && s.status !== 'waiting_handshake') return false;
        if (filter === 'submitted' && s.status !== 'submitted' && s.status !== 'force_ended') return false;
        if (filter === 'offline') {
          const presence =
            presenceMap[s.studentId]?.status ||
            (s.status === 'in_progress' || s.status === 'flagged' ? 'in_exam' : 'disconnected');
          if (presence !== 'disconnected') return false;
        }
        if (!q) return true;
        const student = data.users.find((u) => u.id === s.studentId);
        const exam = data.exams.find((e) => e.id === s.examId);
        return (
          student?.fullName.toLowerCase().includes(q) ||
          student?.institutionalId.toLowerCase().includes(q) ||
          s.handshakeKey.toLowerCase().includes(q) ||
          exam?.title.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const riskDiff = riskOf(b) - riskOf(a);
        const pa = statusPriority[a.status] ?? 5;
        const pb = statusPriority[b.status] ?? 5;
        if (pa !== pb) return pa - pb;
        if (riskDiff !== 0) return riskDiff;
        return b.flags.length - a.flags.length;
      });
  }, [data, filter, localQuery, globalSearch, presenceMap]);

  const liveFeed = useMemo(() => {
    if (!data) return [];
    const events: Array<{
      id: string;
      studentName: string;
      examTitle: string;
      severity: FlagSeverity;
      message: string;
      type: string;
      timestamp: string;
    }> = [];
    for (const s of data.sessions) {
      const student = data.users.find((u) => u.id === s.studentId);
      const exam = data.exams.find((e) => e.id === s.examId);
      for (const f of s.flags) {
        if (eventSeverity !== 'all' && f.severity !== eventSeverity) continue;
        events.push({
          id: `${s.id}-${f.id}`,
          studentName: student?.fullName || 'Student',
          examTitle: exam?.title || 'Assessment',
          severity: f.severity || 'warning',
          message: f.message,
          type: f.type,
          timestamp: f.timestamp,
        });
      }
    }
    return events.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 20);
  }, [data, eventSeverity]);

  const handleApprove = async (session: ExamSession) => {
    setBusyId(session.id);
    try {
      await apiRequest(`/api/sessions/${session.id}/approve-key`, { method: 'POST', body: JSON.stringify({}) }, token);
      await refreshState();
      pushToast({
        title: 'Handshake Approved',
        message: `Key ${session.handshakeKey} unlocked immediately.`,
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Approval Failed',
        message: err instanceof Error ? err.message : 'Unable to approve.',
        severity: 'critical',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendWarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warningTarget) return;
    setBusyId(warningTarget.id);
    try {
      await apiRequest(
        `/api/sessions/${warningTarget.id}/warn`,
        { method: 'POST', body: JSON.stringify({ message: warningMsg }) },
        token
      );
      setWarningTarget(null);
      await refreshState();
      pushToast({ title: 'Warning Delivered', message: 'Live proctor alert sent to student.', severity: 'warning' });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Could not send warning.',
        severity: 'critical',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleForceEnd = async () => {
    if (!forceEndTarget) return;
    setBusyId(forceEndTarget.id);
    try {
      await apiRequest(
        `/api/sessions/${forceEndTarget.id}/force-end`,
        { method: 'POST', body: JSON.stringify({ reason: 'Terminated by live proctor from monitoring wall.' }) },
        token
      );
      setForceEndTarget(null);
      await refreshState();
      pushToast({ title: 'Session Force-Ended', message: 'Student session locked and submitted.', severity: 'critical' });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Could not terminate session.',
        severity: 'critical',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (!data) return null;

  const computeRemaining = (s: ExamSession) => {
    if (s.expiresAt) {
      const ms = Date.parse(s.expiresAt);
      if (!Number.isNaN(ms)) return Math.max(0, Math.floor((ms - getServerNowMs()) / 1000));
    }
    return s.timeRemainingSeconds;
  };

  const onlineStudents = Object.values(presenceMap).filter(
    (p) => p.role === 'student' && (p.status === 'online' || p.status === 'in_exam')
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Badge variant="lime" dot>
                Live · {onlineStudents} online
              </Badge>
              {counts.flagged > 0 && (
                <Badge variant="rose" icon={<ShieldAlert className="w-3 h-3" aria-hidden="true" />}>
                  {counts.flagged} Flagged
                </Badge>
              )}
              {counts.waiting_handshake > 0 && (
                <Badge variant="amber" icon={<Clock className="w-3 h-3" aria-hidden="true" />}>
                  {counts.waiting_handshake} Waiting Handshake
                </Badge>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--ink)]">
              Live Monitoring Wall
            </h1>
              <p className="text-sm text-[var(--muted)] mt-1">
              Sorted by risk and waiting requests so urgent rooms stay at the top.
            </p>
          </div>
        </div>

        {/* Filter Bar + Search */}
        <div className="soft-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter exam sessions">
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-md ${
                      active ? 'bg-black/15 text-current' : 'bg-[var(--surface)] text-[var(--muted)]'
                    }`}
                  >
                    {counts[opt.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72 shrink-0">
            <Search
              className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Search student, ID, key, exam..."
              aria-label="Filter monitoring sessions"
              className="field-input pl-9 pr-9 py-2 text-xs"
            />
            {localQuery && (
              <button
                type="button"
                onClick={() => setLocalQuery('')}
                aria-label="Clear session search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-5 items-start">
        <div className="2xl:col-span-8 space-y-4">
          {sessions.length === 0 ? (
            <EmptyState
              illustration="clean_audit"
              title="No sessions match this filter"
              description="Active student exam sessions and incoming handshake requests stream here automatically."
              action={
                filter !== 'all' || localQuery ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setFilter('all');
                      setLocalQuery('');
                    }}
                  >
                    Reset Filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {sessions.map((session) => {
                const student = data.users.find((u) => u.id === session.studentId);
                const exam = data.exams.find((e) => e.id === session.examId);
                const avatar = resolveAvatar(student);
                const presence = getPresenceStatus(session);
                const isOffline = presence === 'disconnected';
                const progressPct =
                  session.totalQuestions > 0 ? Math.round((session.answeredCount / session.totalQuestions) * 100) : 0;
                const riskScore =
                  typeof session.riskScore === 'number' ? session.riskScore : Math.max(0, 100 - session.trustScore);
                const riskTone = riskScore >= 50 ? 'rose' : riskScore >= 20 ? 'amber' : 'emerald';
                const statusBadge =
                  session.status === 'flagged' ? (
                    <Badge variant="rose" icon={<ShieldAlert className="w-3 h-3" aria-hidden="true" />}>
                      Flagged
                    </Badge>
                  ) : session.status === 'waiting_handshake' ? (
                    <Badge variant="amber" icon={<Clock className="w-3 h-3" aria-hidden="true" />}>
                      Handshake
                    </Badge>
                  ) : session.status === 'in_progress' ? (
                    <Badge variant="emerald">
                      In progress
                    </Badge>
                  ) : (
                    <Badge variant="slate" icon={<CheckCircle2 className="w-3 h-3" aria-hidden="true" />}>
                      {session.status.replace('_', ' ')}
                    </Badge>
                  );
                const canAct = ['waiting_handshake', 'in_progress', 'flagged'].includes(session.status);

                return (
                  <article
                    key={session.id}
                    className={`bento-card p-5 flex flex-col justify-between gap-4 transition-colors ${
                      session.status === 'flagged' ? 'border-[var(--coral-border)]' : ''
                    }`}
                  >
                    <div className="space-y-4">
                      {/* Identity & Presence */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={avatar} name={student?.fullName || 'Student'} presence={presence} size="md" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[var(--ink)] truncate">
                              {student?.fullName || 'Student'}
                            </p>
                            <p className="text-[11px] font-mono text-[var(--muted)] tabular-nums truncate">
                              {student?.institutionalId} · Key {session.handshakeKey}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {statusBadge}
                          {isOffline && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--muted)]">
                              <WifiOff className="w-3 h-3" aria-hidden="true" />
                              Offline
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Exam + Heartbeat */}
                      <div className="p-3 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border)] space-y-1">
                        <p className="text-xs font-semibold text-[var(--ink)] truncate">
                          {exam?.title || 'Assessment'}
                        </p>
                        <p className="text-[11px] text-[var(--muted)] flex items-center gap-1.5">
                          <Camera
                            className={`w-3.5 h-3.5 shrink-0 ${session.cameraActive ? 'text-[#10B981]' : 'text-[var(--muted)]'}`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{session.lastFrameLabel}</span>
                        </p>
                        <p className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                          Seen {relativeTime(session.lastHeartbeatAt)} · Left {formatCountdown(computeRemaining(session))}
                        </p>
                      </div>

                      {canAct && (
                        <SessionSnapshotStrip
                          session={session}
                          studentName={student?.fullName || 'Student'}
                          token={token || ''}
                        />
                      )}

                      {/* Progress + Risk Ring */}
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--muted)]">
                              Progress{' '}
                              <span className="font-mono font-semibold text-[var(--ink)] tabular-nums">
                                {session.answeredCount}/{session.totalQuestions}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                              Trust {session.trustScore}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                            <div
                              className="h-full bg-[var(--brand)] rounded-full transition-all"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                        <div className="text-center shrink-0">
                          <ProgressRing value={riskScore} size={40} stroke={4} tone={riskTone} label={`Risk score ${riskScore}%`} />
                          <p className="text-[10px] font-medium text-[var(--muted)] mt-0.5">Risk</p>
                        </div>
                      </div>

                      {/* Latest Flags */}
                      {session.flags.length > 0 && (
                        <div className="space-y-1.5 p-3 rounded-xl border border-[var(--coral-border)] bg-[var(--coral-soft)]">
                          <p className="text-[11px] font-semibold text-[var(--coral-ink)] flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                            Integrity events ({session.flags.length})
                          </p>
                          <div className="max-h-24 overflow-y-auto space-y-1 pr-1">
                            {session.flags.slice(0, 3).map((flag) => (
                              <p key={flag.id} className="text-[11px] text-[var(--muted)] leading-snug">
                                <span className="font-mono text-[var(--ink)]">{relativeTime(flag.timestamp)}:</span> {flag.message}
                              </p>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    {canAct && (
                      <div className="pt-3 border-t border-[var(--border)] flex flex-wrap gap-2">
                        {session.status === 'waiting_handshake' && (
                          <Button
                            variant="primary"
                            size="sm"
                            loading={busyId === session.id}
                            onClick={() => void handleApprove(session)}
                            className="flex-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Approve Key
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busyId === session.id}
                          onClick={() => {
                            setWarningTarget(session);
                            setWarningMsg('Please return focus immediately to the examination window.');
                          }}
                        >
                          <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden="true" />
                          Warn
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busyId === session.id}
                          onClick={() => setForceEndTarget(session)}
                        >
                          <OctagonX className="w-3.5 h-3.5" aria-hidden="true" />
                          Force End
                        </Button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Event Feed Panel */}
        <aside className="2xl:col-span-4 soft-card overflow-hidden" aria-label="Live proctoring event feed">
          <div className="p-4 border-b border-[var(--border)] bg-[var(--surface)] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--coral-ink)]" aria-hidden="true" />
                Live event feed
              </h2>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">{liveFeed.length} events</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter events by severity">
              {(['all', 'critical', 'warning', 'info'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setEventSeverity(sev)}
                  className={`px-2.5 min-h-[36px] sm:min-h-[30px] rounded-lg text-[11px] font-semibold capitalize cursor-pointer transition-colors ${
                    eventSeverity === sev
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[540px] overflow-y-auto divide-y divide-[var(--border)]">
            {liveFeed.length === 0 ? (
              <p className="p-6 text-center text-xs text-[var(--muted)]">No integrity events match this filter.</p>
            ) : (
              liveFeed.map((ev) => (
                <div key={ev.id} className="px-4 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink)] truncate">{ev.studentName}</span>
                    <StatusText tone={ev.severity === 'critical' ? 'rose' : ev.severity === 'warning' ? 'amber' : 'sky'}>
                      {ev.severity.toUpperCase()}
                    </StatusText>
                  </div>
                  <p className="text-[var(--muted)] leading-snug">{ev.message}</p>
                  <p className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                    {ev.examTitle} · {relativeTime(ev.timestamp)}
                  </p>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Warning Modal */}
      <Modal
        open={Boolean(warningTarget)}
        title="Send Live Proctor Warning"
        subtitle="Delivered immediately as a banner inside the student’s exam room."
        onClose={() => setWarningTarget(null)}
        size="sm"
      >
        <form onSubmit={handleSendWarning} className="space-y-4">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Quick Presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Keep eyes on screen', text: 'Please keep your eyes centered on the exam screen.' },
                { label: 'Return to fullscreen', text: 'Please return immediately to fullscreen exam focus.' },
                { label: 'Final tab warning', text: 'Final warning: leaving this tab again may auto-submit your exam.' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setWarningMsg(preset.text)}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--surface-2)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--brand)]/50 hover:text-[var(--brand)] transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="proctor-warning-text" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
              Warning Message
            </label>
            <textarea
              id="proctor-warning-text"
              required
              rows={3}
              value={warningMsg}
              onChange={(e) => setWarningMsg(e.target.value)}
              className="field-input px-3.5 py-2.5 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setWarningTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={Boolean(warningTarget && busyId === warningTarget.id)}>
              Send Warning
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(forceEndTarget)}
        title="Force End Student Session?"
        description="This immediately locks the examinee’s room, saves their current draft answers, and generates a final submission receipt."
        confirmLabel="Terminate & Submit"
        danger
        busy={Boolean(forceEndTarget && busyId === forceEndTarget.id)}
        onCancel={() => setForceEndTarget(null)}
        onConfirm={() => void handleForceEnd()}
      />
    </div>
  );
}

export default LiveMonitoringWall;
