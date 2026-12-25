import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Button } from '../../components/ui';

export function AdminSupport() {
  const { data, token, pushToast, refreshState } = useApp();
  const [notes, setNotes] = useState<Record<string, string>>({});

  const updateTicket = async (id: string, status: 'open' | 'in_review' | 'resolved') => {
    try {
      await apiRequest(
        `/api/tickets/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status, resolutionNote: notes[id] || '' }),
        },
        token
      );
      await refreshState();
      pushToast({ title: 'Ticket Updated', message: `Marked as ${status.replace('_', ' ')}.`, severity: 'success' });
    } catch (err) {
      pushToast({
        title: 'Error',
        message: err instanceof Error ? err.message : 'Unable to update ticket.',
        severity: 'critical',
      });
    }
  };

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
          Support Ticket Queue
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Respond to student and faculty inquiries with live status updates.
        </p>
      </div>

      {data.tickets.length === 0 ? (
        <EmptyState title="Inbox zero" description="No support tickets are currently in the queue." />
      ) : (
        <div className="space-y-3">
          {data.tickets.map((t) => {
            const requester = data.users.find((u) => u.id === t.requesterId);
            return (
              <div key={t.id} className="soft-card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-mono text-[var(--muted)]">
                      <span className="font-semibold text-[var(--ink)]">{t.ticketCode}</span> · {t.category} ·{' '}
                      {requester?.fullName || 'User'} · {formatDateTime(t.createdAt)}
                    </p>
                    <h3 className="text-sm font-bold text-[var(--ink)] mt-1">{t.subject}</h3>
                  </div>
                  <StatusText
                    tone={t.status === 'resolved' ? 'emerald' : t.status === 'in_review' ? 'amber' : 'indigo'}
                  >
                    {t.status.replace('_', ' ').toUpperCase()}
                  </StatusText>
                </div>

                <p className="text-xs text-[var(--muted)] leading-relaxed">{t.message}</p>

                {t.status !== 'resolved' ? (
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-3 border-t border-[var(--border)]">
                    <input
                      value={notes[t.id] ?? t.resolutionNote}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      placeholder="Add resolution note for requester..."
                      className="field-input flex-1 text-xs"
                    />
                    <Button variant="secondary" size="sm" onClick={() => void updateTicket(t.id, 'in_review')}>
                      In Review
                    </Button>
                    <Button size="sm" onClick={() => void updateTicket(t.id, 'resolved')}>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Resolve
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-[#047857] dark:text-[#34D399] pt-3 border-t border-[var(--border)]">
                    Resolved by {t.resolvedBy || 'Admin'}: {t.resolutionNote || 'Closed.'}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
