import React, { useMemo, useState } from 'react';
import { Printer, Send } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Button, Modal } from '../../components/ui';
import type { SupportTicket } from '../../types';

export function StudentSupport() {
  const { data, user, token, pushToast, refreshState } = useApp();
  const [category, setCategory] = useState<'Technical' | 'Exam Access' | 'Grading Dispute' | 'Account'>('Exam Access');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<SupportTicket | null>(null);

  const myTickets = useMemo(
    () => (data && user ? data.tickets.filter((t) => t.requesterId === user.id) : []),
    [data, user]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(
        '/api/tickets',
        {
          method: 'POST',
          body: JSON.stringify({ category, subject, message }),
        },
        token
      );
      setSubject('');
      setMessage('');
      await refreshState();
      pushToast({ title: 'Ticket Submitted', message: 'Your support team has been notified.', severity: 'success' });
    } catch (err) {
      pushToast({
        title: 'Submission Failed',
        message: err instanceof Error ? err.message : 'Unable to send ticket.',
        severity: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  if (!data || !user) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold font-display tracking-tight text-[var(--ink)]">
          Support Center
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Ask about exam access, technical glitches, or grading reviews.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <form onSubmit={handleSubmit} className="lg:col-span-2 soft-card p-6 space-y-4 self-start">
          <h2 className="text-sm font-bold font-display text-[var(--ink)]">New Support Ticket</h2>
          <div>
            <label htmlFor="ticket-cat" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
              Category
            </label>
            <select
              id="ticket-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as 'Technical' | 'Exam Access' | 'Grading Dispute' | 'Account')}
              className="field-input px-3.5 py-2.5 text-xs"
            >
              <option>Exam Access</option>
              <option>Technical</option>
              <option>Grading Dispute</option>
              <option>Account</option>
            </select>
          </div>
          <div>
            <label htmlFor="ticket-subject" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
              Subject
            </label>
            <input
              id="ticket-subject"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of the issue"
              className="field-input px-3.5 py-2.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="ticket-details" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
              Details
            </label>
            <textarea
              id="ticket-details"
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Include exam code, timestamp, or what happened..."
              className="field-input px-3.5 py-2.5 text-xs"
            />
          </div>
          <Button type="submit" disabled={busy} className="w-full">
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {busy ? 'Submitting...' : 'Submit Ticket'}
          </Button>
        </form>

        <div className="lg:col-span-3 space-y-3">
          <h2 className="text-sm font-bold font-display text-[var(--ink)]">
            My Tickets ({myTickets.length})
          </h2>
          {myTickets.length === 0 ? (
            <EmptyState
              illustration="clean_audit"
              title="No tickets yet"
              description="Use the form on the left whenever you need help with an exam."
            />
          ) : (
            <div className="space-y-3">
              {myTickets.map((t) => {
                const accent =
                  t.status === 'resolved'
                    ? 'bg-[#10B981]'
                    : t.status === 'in_review'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[var(--brand)]';
                return (
                  <div
                    key={t.id}
                    className="bento-card p-4 pl-5 relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <span className={`absolute left-0 top-0 bottom-0 w-1 ${accent}`} aria-hidden="true" />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--muted)]">
                        <span className="font-semibold text-[var(--ink)]">{t.ticketCode}</span>
                        <span>· {t.category}</span>
                        <span>· {formatDateTime(t.createdAt)}</span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--ink)]">{t.subject}</p>
                      {t.resolutionNote && (
                        <p className="text-xs text-[#047857] dark:text-[#34D399]">
                          Resolution: {t.resolutionNote}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <StatusText
                        tone={t.status === 'resolved' ? 'emerald' : t.status === 'in_review' ? 'amber' : 'indigo'}
                      >
                        {t.status.replace('_', ' ').toUpperCase()}
                      </StatusText>
                      <button
                        type="button"
                        onClick={() => setSelected(t)}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        Receipt
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.ticketCode || 'Ticket Receipt'}
        subtitle={selected ? `${selected.category} · ${formatDateTime(selected.updatedAt)}` : undefined}
        size="sm"
        footer={
          selected ? (
            <div className="no-print flex items-center justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print
              </Button>
              <Button size="sm" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
          ) : undefined
        }
      >
        {selected && (
          <div className="print-card space-y-3 text-xs">
            <p className="font-semibold text-sm text-[var(--ink)]">{selected.subject}</p>
            <p className="text-[var(--muted)] leading-relaxed">{selected.message}</p>
            <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between">
              <span className="text-[var(--muted)]">Status</span>
              <StatusText
                tone={selected.status === 'resolved' ? 'emerald' : selected.status === 'in_review' ? 'amber' : 'indigo'}
              >
                {selected.status.replace('_', ' ').toUpperCase()}
              </StatusText>
            </div>
            {selected.resolutionNote && (
              <p className="p-3 rounded-xl bg-[#10B981]/10 border border-[#10B981]/25 text-[#047857] dark:text-[#34D399]">
                Resolution: {selected.resolutionNote}
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
