import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Building2, LifeBuoy, Radio, Users } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { EmptyState, KpiCard, StatusText } from '../../components/StateCards';
import { Badge } from '../../components/ui';

export function AdminDashboard() {
  const { data, user, darkMode, presenceMap, setActivePage } = useApp();

  if (!data || !user) return null;

  const students = data.users.filter((u) => u.role === 'student').length;
  const teachers = data.users.filter((u) => u.role === 'teacher').length;
  const openTickets = data.tickets.filter((t) => t.status !== 'resolved');
  const activeExams = data.exams.filter((e) => e.status === 'live');
  const onlineStudents = Object.values(presenceMap).filter(
    (p) => p.role === 'student' && (p.status === 'online' || p.status === 'in_exam')
  ).length;

  const footprintData = [
    { label: 'Students', count: students },
    { label: 'Teachers', count: teachers },
    { label: 'Depts', count: data.departments.length },
    { label: 'Courses', count: data.courses.length },
    { label: 'Exams', count: data.exams.length },
    { label: 'Submissions', count: data.submissions.length },
  ];
  const hasFootprint = footprintData.some((d) => d.count > 0);

  const gridColor = darkMode ? 'rgba(255,255,255,0.09)' : '#E4E7F0';
  const tickColor = darkMode ? '#94A3B8' : '#5B6478';
  const barColor = darkMode ? '#8B6BFF' : '#6C3BFF';

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-mono font-semibold text-[var(--brand)]">
            Institution Admin · {user.institutionalId}
          </p>
          {activeExams.length > 0 && (
            <Badge variant="lime" dot>
              {activeExams.length} Live Now
            </Badge>
          )}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--ink)] mt-1">
          Institutional Oversight
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Manage campus rosters, department assignments, proctoring rules, and support tickets.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Students"
          value={students}
          detail={`${teachers} faculty · ${onlineStudents} online`}
          tone="purple"
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Departments"
          value={data.departments.length}
          detail={`${data.courses.length} active courses`}
          icon={<Building2 className="w-4 h-4" />}
        />
        <KpiCard
          label="Live Exams"
          value={activeExams.length}
          detail={`${data.policy.maxTabSwitches} max tab switches`}
          tone="lime"
          icon={<Radio className="w-4 h-4" />}
        />
        <KpiCard
          label="Open Tickets"
          value={openTickets.length}
          detail="Awaiting admin reply"
          tone={openTickets.length > 0 ? 'amber' : 'emerald'}
          icon={<LifeBuoy className="w-4 h-4" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bento-card p-5">
          <h2 className="font-display text-sm font-bold text-[var(--ink)] mb-4">
            Institutional Footprint
          </h2>
          {!hasFootprint ? (
            <EmptyState
              illustration="no_exams"
              title="No institutional records yet"
              description="Provision students, faculty, departments, and exams to populate your live footprint."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={footprintData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: darkMode ? '#131622' : '#FFFFFF',
                      borderColor: gridColor,
                      borderRadius: '12px',
                      color: darkMode ? '#F8FAFC' : '#0F172A',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" fill={barColor} radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bento-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">Support Queue</h2>
            <button
              type="button"
              onClick={() => setActivePage('admin-support')}
              className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          {data.tickets.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--muted)]">
              No support tickets submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {data.tickets.slice(0, 4).map((t) => (
                <div key={t.id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[var(--ink)]">{t.ticketCode}</span>
                    <StatusText tone={t.status === 'resolved' ? 'emerald' : t.status === 'in_review' ? 'amber' : 'sky'}>
                      {t.status.replace('_', ' ').toUpperCase()}
                    </StatusText>
                  </div>
                  <p className="text-[var(--muted)] truncate">{t.subject}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
