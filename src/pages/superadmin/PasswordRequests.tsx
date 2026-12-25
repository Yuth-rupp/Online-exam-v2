import { CheckCircle2, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Button } from '../../components/ui';

export function PasswordRequests() {
  const { data, token, pushToast, refreshState } = useApp();

  const handleDecision = async (id: string, status: 'approved' | 'rejected') => {
    try {
      const res = await apiRequest<{ request: { tempCode: string | null } }>(
        `/api/password-requests/${id}`,
        { method: 'PATCH', body: JSON.stringify({ status }) },
        token
      );
      await refreshState();
      pushToast({
        title: status === 'approved' ? 'Reset Approved' : 'Reset Rejected',
        message: status === 'approved' ? `One-time code issued: ${res.request.tempCode}` : 'Request closed.',
        severity: status === 'approved' ? 'success' : 'warning',
      });
    } catch {
      pushToast({ title: 'Error', message: 'Unable to process request.', severity: 'critical' });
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
          Approve or reject recovery requests from Institution Admins with logged temporary reset codes.
        </p>
      </div>

      {data.passwordResetRequests.length === 0 ? (
        <EmptyState
          title="No pending requests"
          description="Admin recovery requests submitted from the Sign In page appear here."
        />
      ) : (
        <div className="space-y-3">
          {data.passwordResetRequests.map((req) => (
            <div
              key={req.id}
              className="soft-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-[var(--ink)]">{req.adminName}</span>
                  <span className="font-mono text-[var(--muted)]">({req.adminEmail})</span>
                  <StatusText
                    tone={req.status === 'approved' ? 'emerald' : req.status === 'rejected' ? 'rose' : 'amber'}
                  >
                    {req.status.toUpperCase()}
                  </StatusText>
                </div>
                <p className="text-xs text-[var(--muted)]">{req.reason}</p>
                <p className="text-[11px] font-mono text-[var(--muted)]">
                  Requested {formatDateTime(req.createdAt)}
                </p>
                {req.tempCode && (
                  <p className="text-xs font-mono font-bold text-[#047857] dark:text-[#34D399] pt-1">
                    Issued One-Time Code: {req.tempCode}
                  </p>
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
          ))}
        </div>
      )}
    </div>
  );
}
