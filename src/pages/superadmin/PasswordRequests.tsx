import { useState } from 'react';
import { Check, CheckCircle2, Copy, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Badge, Button } from '../../components/ui';

export function PasswordRequests() {
  const { data, token, pushToast, refreshState } = useApp();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // One-time codes are never persisted or returned in /api/state; hold them in memory only for the approver's current view.
  const [oneTimeCodes, setOneTimeCodes] = useState<Record<string, { code: string; expiresAt: string | null }>>({});

  const handleDecision = async (id: string, status: 'approved' | 'rejected') => {
    try {
      const res = await apiRequest<{ issuedCode: string | null; expiresAt: string | null }>(
        `/api/password-requests/${id}`,
        { method: 'PATCH', body: JSON.stringify({ status }) },
        token
      );
      if (status === 'approved' && res.issuedCode) {
        setOneTimeCodes((prev) => ({
          ...prev,
          [id]: { code: res.issuedCode!, expiresAt: res.expiresAt ?? null },
        }));
      }
      await refreshState();
      pushToast({
        title: status === 'approved' ? 'Reset Approved' : 'Reset Rejected',
        message:
          status === 'approved' && res.issuedCode
            ? `One-time code issued (shown once below, expires in 15 min): ${res.issuedCode}`
            : 'Request closed.',
        severity: status === 'approved' ? 'success' : 'warning',
      });
    } catch (err) {
      pushToast({
        title: 'Error',
        message: err instanceof Error ? err.message : 'Unable to process request.',
        severity: 'critical',
      });
    }
  };

  const handleCopyCode = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      pushToast({ title: 'Code Copied', message: `Copied ${code} to clipboard.`, severity: 'success' });
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      pushToast({ title: 'Copy Failed', message: 'Select and copy the code manually.', severity: 'warning' });
    }
  };

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
          Admin Password Reset Requests
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Approve or reject recovery requests. Issued codes are hashed on the server, expire after 15 minutes, and are shown once.
        </p>
      </div>

      {data.passwordResetRequests.length === 0 ? (
        <EmptyState
          illustration="clean_audit"
          title="No pending requests"
          description="Admin recovery requests submitted from the Sign In page appear here."
        />
      ) : (
        <div className="space-y-3">
          {data.passwordResetRequests.map((req) => {
            const issued = oneTimeCodes[req.id];
            const isRedeemed = Boolean(req.tempCodeRedeemedAt);
            const isActiveHashed = req.status === 'approved' && req.hasActiveCode && !isRedeemed;
            return (
              <div
                key={req.id}
                className="bento-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-[var(--ink)]">{req.adminName}</span>
                    <span className="font-mono text-[var(--muted)]">({req.adminEmail})</span>
                    <StatusText
                      tone={req.status === 'approved' ? 'emerald' : req.status === 'rejected' ? 'rose' : 'amber'}
                    >
                      {req.status.toUpperCase()}
                    </StatusText>
                    {isRedeemed && (
                      <Badge variant="emerald" icon={<CheckCircle2 className="w-3 h-3" aria-hidden="true" />}>
                        Redeemed
                      </Badge>
                    )}
                    {isActiveHashed && !issued && (
                      <Badge variant="brand">Code Issued (Hidden)</Badge>
                    )}
                  </div>
                  <p className="text-xs text-[var(--muted)]">{req.reason}</p>
                  <p className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                    Requested {formatDateTime(req.createdAt)}
                    {req.reviewedBy ? ` · Reviewed by ${req.reviewedBy}` : ''}
                    {isActiveHashed && req.tempCodeExpiresAt ? ` · Expires ${formatDateTime(req.tempCodeExpiresAt)}` : ''}
                  </p>
                  {issued && !isRedeemed && (
                    <div className="inline-flex items-center gap-2 mt-1.5 px-3 py-1.5 rounded-xl bg-[#10B981]/10 border border-[#10B981]/25">
                      <span className="text-xs font-mono font-bold text-[#047857] dark:text-[#34D399] tabular-nums">
                        Shown Once: {issued.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(req.id, issued.code)}
                        aria-label={`Copy reset code ${issued.code}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--brand)]/50 transition-colors cursor-pointer"
                      >
                        {copiedId === req.id ? (
                          <>
                            <Check className="w-3 h-3 text-[#10B981]" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {req.status === 'pending' && (
                  <div className="flex gap-2 shrink-0">
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void handleDecision(req.id, 'rejected')}
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Reject
                    </Button>
                    <Button size="sm" onClick={() => void handleDecision(req.id, 'approved')}>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve &amp; Issue Code
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
