/**
 * Simulated Real-Time Activity Generator (`npm run simulate`)
 * Posts live student heartbeats, answer progress, and occasional integrity signals
 * against a running ExamShield Pro server for portfolio recordings and live demos.
 */

const BASE_URL = (process.env.APP_URL?.trim() || 'http://127.0.0.1:3000').replace(/\/$/, '');
const INTERVAL_MS = Number(process.env.SIMULATE_INTERVAL_MS || 4500);

const FLAG_SCENARIOS = [
  { type: 'window_blur', message: 'Simulated demo signal: browser window lost focus briefly.' },
  { type: 'fullscreen_exit', message: 'Simulated demo signal: exited fullscreen examination mode.' },
  { type: 'tab_switch', message: 'Simulated demo signal: switched away from exam tab.' },
  { type: 'clipboard_attempt', message: 'Simulated demo signal: clipboard copy shortcut detected.' },
] as const;

async function apiJson<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${path} failed (${res.status}): ${text}`);
  }
  return res.json() as Promise<T>;
}

async function run() {
  console.log(`[simulate] Connecting to ${BASE_URL} (every ${INTERVAL_MS}ms). Press Ctrl+C to stop.`);

  const auth = await apiJson<{
    token: string;
    sessions: Array<{ id: string; status: string; totalQuestions: number; answeredCount: number; handshakeKey: string }>;
  }>('/api/auth/demo-switch', {
    method: 'POST',
    body: JSON.stringify({ role: 'teacher' }),
  });

  const token = auth.token;
  let tick = 0;

  const step = async () => {
    tick += 1;
    const state = await apiJson<{
      sessions: Array<{ id: string; status: string; totalQuestions: number; answeredCount: number; handshakeKey: string }>;
    }>('/api/state', {}, token);

    const active = state.sessions.filter((s) => s.status === 'in_progress' || s.status === 'flagged');
    if (active.length === 0) {
      console.log('[simulate] No active sessions found. Start a session in the UI to stream activity.');
      return;
    }

    const target = active[tick % active.length];

    await apiJson(
      `/api/sessions/${target.id}/heartbeat`,
      {
        method: 'POST',
        body: JSON.stringify({
          cameraActive: true,
          frameLabel: tick % 3 === 0 ? 'Camera heartbeat nominal · Face centered' : 'Camera feed verified · Focus steady',
        }),
      },
      token
    );

    if (tick % 2 === 0 && target.answeredCount < target.totalQuestions) {
      const nextIdx = Math.min(target.totalQuestions - 1, target.answeredCount);
      await apiJson(
        `/api/sessions/${target.id}/progress`,
        {
          method: 'POST',
          body: JSON.stringify({ currentQuestionIndex: nextIdx }),
        },
        token
      );
      console.log(`[simulate] Progress ping -> session ${target.handshakeKey} (Q${nextIdx + 1}/${target.totalQuestions})`);
    } else if (tick % 3 === 0) {
      const scenario = FLAG_SCENARIOS[tick % FLAG_SCENARIOS.length];
      await apiJson(
        `/api/sessions/${target.id}/flag`,
        {
          method: 'POST',
          body: JSON.stringify(scenario),
        },
        token
      );
      console.log(`[simulate] Flag event -> session ${target.handshakeKey} (${scenario.type})`);
    } else {
      console.log(`[simulate] Heartbeat -> session ${target.handshakeKey}`);
    }
  };

  await step();
  setInterval(() => {
    void step().catch((err) => console.warn('[simulate] Tick error:', err.message));
  }, INTERVAL_MS);
}

run().catch((err) => {
  console.error('[simulate] Fatal:', err);
  process.exit(1);
});
