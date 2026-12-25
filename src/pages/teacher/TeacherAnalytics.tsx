import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Award, BookOpen, Download, ShieldAlert, Sparkles, TrendingUp } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { downloadCsv } from '../../lib/csv';
import { EmptyState, KpiCard } from '../../components/StateCards';
import { Badge, Button } from '../../components/ui';

interface CohortSummary {
  source: 'gemini' | 'local-fallback';
  model: string;
  notice?: string;
  headline: string;
  strengths: string[];
  risks: string[];
  recommendations: string[];
}

export function TeacherAnalytics() {
  const { data, token, darkMode, pushToast } = useApp();
  const [aiBusy, setAiBusy] = useState(false);
  const [summary, setSummary] = useState<CohortSummary | null>(null);
  const gridColor = darkMode ? 'rgba(255,255,255,0.09)' : '#E4E7F0';
  const tickColor = darkMode ? '#94A3B8' : '#5B6478';
  const barColor = darkMode ? '#8B6BFF' : '#6C3BFF';
  const tooltipStyle = {
    backgroundColor: darkMode ? '#131622' : '#FFFFFF',
    borderColor: darkMode ? 'rgba(255,255,255,0.12)' : '#E4E7F0',
    borderRadius: '12px',
    color: darkMode ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
  };

  const metrics = useMemo(() => {
    if (!data) return null;
    const subs = data.submissions;
    const avgScore = subs.length > 0 ? Math.round(subs.reduce((s, x) => s + x.percentage, 0) / subs.length) : 0;
    const passCount = subs.filter((x) => x.passed).length;
    const passRate = subs.length > 0 ? Math.round((passCount / subs.length) * 100) : 0;
    const avgFlags = subs.length > 0 ? Math.round((subs.reduce((s, x) => s + x.flagCount, 0) / subs.length) * 10) / 10 : 0;

    const histogram = [
      { range: '0-59%', count: subs.filter((s) => s.percentage < 60).length },
      { range: '60-69%', count: subs.filter((s) => s.percentage >= 60 && s.percentage < 70).length },
      { range: '70-79%', count: subs.filter((s) => s.percentage >= 70 && s.percentage < 80).length },
      { range: '80-89%', count: subs.filter((s) => s.percentage >= 80 && s.percentage < 90).length },
      { range: '90-100%', count: subs.filter((s) => s.percentage >= 90).length },
    ];

    const courseBreakdown = data.courses.map((c) => {
      const courseExamIds = new Set(data.exams.filter((e) => e.courseId === c.id).map((e) => e.id));
      const cSubs = subs.filter((s) => courseExamIds.has(s.examId));
      return {
        course: c.code,
        Passed: cSubs.filter((s) => s.passed).length,
        Review: cSubs.filter((s) => !s.passed).length,
      };
    });

    const difficultyData = ['Easy', 'Medium', 'Hard'].map((diff) => {
      const qs = data.questions.filter((q) => q.difficulty === diff && q.type === 'mcq');
      let correct = 0;
      let attempts = 0;
      for (const q of qs) {
        for (const sub of subs) {
          if (sub.answers && q.id in sub.answers) {
            attempts += 1;
            if (q.correctAnswer !== undefined && String(sub.answers[q.id] || '').trim() === q.correctAnswer.trim()) {
              correct += 1;
            }
          }
        }
      }
      const accuracy = attempts > 0 ? Math.round((correct / attempts) * 100) : 0;
      return { difficulty: diff, accuracy, items: data.questions.filter((q) => q.difficulty === diff).length };
    });

    const scatterData = subs.map((s) => ({
      flags: s.flagCount,
      score: s.percentage,
      label: s.receiptCode,
    }));

    return { avgScore, passRate, avgFlags, totalSubs: subs.length, histogram, courseBreakdown, difficultyData, scatterData };
  }, [data]);

  const handleExportCsv = () => {
    if (!data) return;
    downloadCsv(
      'examshield-cohort-analytics.csv',
      ['Receipt', 'Student', 'Exam', 'Score', 'Max', 'Percent', 'Passed', 'Flags', 'Status'],
      data.submissions.map((s) => [
        s.receiptCode,
        data.users.find((u) => u.id === s.studentId)?.fullName || s.studentId,
        data.exams.find((e) => e.id === s.examId)?.title || s.examId,
        s.totalScore,
        s.maxScore,
        s.percentage,
        s.passed,
        s.flagCount,
        s.status,
      ])
    );
    pushToast({ title: 'CSV Exported', message: 'Cohort analytics downloaded.', severity: 'success' });
  };

  const handleGenerateSummary = async () => {
    if (!metrics) return;
    setAiBusy(true);
    try {
      const res = await apiRequest<CohortSummary>(
        '/api/ai/cohort-summary',
        {
          method: 'POST',
          body: JSON.stringify({
            metrics: {
              avgScore: metrics.avgScore,
              passRate: metrics.passRate,
              avgFlags: metrics.avgFlags,
              totalSubmissions: metrics.totalSubs,
              histogram: metrics.histogram,
              courseBreakdown: metrics.courseBreakdown,
              difficultyBreakdown: metrics.difficultyData,
            },
          }),
        },
        token
      );
      setSummary(res);
      pushToast({
        title: res.source === 'gemini' ? 'AI Summary Ready' : 'Local Summary Ready',
        message: 'Executive cohort briefing updated.',
        severity: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Error',
        message: err instanceof Error ? err.message : 'Unable to generate summary.',
        severity: 'critical',
      });
    } finally {
      setAiBusy(false);
    }
  };

  if (!data || !metrics) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
            Cohort Analytics
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Track score distributions, course pass rates, and proctoring integrity trends.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Button size="sm" loading={aiBusy} onClick={() => void handleGenerateSummary()}>
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {aiBusy ? 'Analyzing...' : 'Generate AI Summary'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Cohort Average"
          value={`${metrics.avgScore}%`}
          detail={`${metrics.totalSubs} submissions`}
          tone="indigo"
          icon={<TrendingUp className="w-4 h-4" />}
        />
        <KpiCard
          label="Pass Rate"
          value={`${metrics.passRate}%`}
          detail="Meets course threshold"
          tone="emerald"
          icon={<Award className="w-4 h-4" />}
        />
        <KpiCard
          label="Avg Flags / Exam"
          value={metrics.avgFlags}
          detail="Integrity events recorded"
          tone={metrics.avgFlags > 1 ? 'amber' : 'emerald'}
          icon={<ShieldAlert className="w-4 h-4" />}
        />
        <KpiCard
          label="Question Bank"
          value={data.questions.length}
          detail={`Across ${data.courses.length} courses`}
          icon={<BookOpen className="w-4 h-4" />}
        />
      </div>

      {summary && (
        <div className="bento-card border-[var(--brand)]/35 ambient-glow p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="brand" icon={<Sparkles className="w-3 h-3" aria-hidden="true" />}>
              AI Cohort Briefing (Draft)
            </Badge>
            {summary.source === 'local-fallback' && summary.notice && (
              <p className="text-[11px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                {summary.notice}
              </p>
            )}
          </div>
          <h2 className="text-base font-bold font-display text-[var(--ink)]">{summary.headline}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border)]">
              <p className="font-bold text-[#047857] dark:text-[#34D399] mb-2">Strengths</p>
              <ul className="space-y-1.5 text-[var(--muted)] list-disc list-inside">
                {summary.strengths.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
            <div className="p-4 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border)]">
              <p className="font-bold text-[#B45309] dark:text-[#FBBF24] mb-2">Risks to Watch</p>
              <ul className="space-y-1.5 text-[var(--muted)] list-disc list-inside">
                {summary.risks.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
            <div className="p-4 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border)]">
              <p className="font-bold text-[var(--brand)] mb-2">Recommendations</p>
              <ul className="space-y-1.5 text-[var(--muted)] list-disc list-inside">
                {summary.recommendations.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {metrics.totalSubs === 0 ? (
        <EmptyState
          illustration="no_exams"
          title="No analytics data yet"
          description="Publish and grade an exam to populate score distributions, course pass rates, and integrity charts."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bento-card p-5">
            <h3 className="font-display text-sm font-bold text-[var(--ink)] mb-4">
              Score Distribution Histogram
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.histogram}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="range" tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" fill={barColor} radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bento-card p-5">
            <h3 className="font-display text-sm font-bold text-[var(--ink)] mb-4">
              Pass vs Review by Course
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.courseBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="course" tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="Passed" stackId="a" fill="#10B981" />
                  <Bar dataKey="Review" stackId="a" fill="#F59E0B" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bento-card p-5">
            <h3 className="font-display text-sm font-bold text-[var(--ink)] mb-4">
              Difficulty vs Accuracy (%)
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.difficultyData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="difficulty" tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="accuracy" fill={darkMode ? '#C8F560' : barColor} radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bento-card p-5">
            <h3 className="font-display text-sm font-bold text-[var(--ink)] mb-4">
              Integrity Flags vs Score (%)
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis type="number" dataKey="flags" name="Flags" allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <YAxis type="number" dataKey="score" name="Score %" domain={[0, 100]} tick={{ fontSize: 11, fill: tickColor }} stroke={gridColor} />
                  <Tooltip cursor={{ strokeDasharray: '3 3' }} contentStyle={tooltipStyle} />
                  <Scatter data={metrics.scatterData} fill="#F43F5E" />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
