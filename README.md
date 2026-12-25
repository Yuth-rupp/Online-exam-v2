# ExamShield Pro

A full-stack, real-time **online examination and live proctoring platform** built with React 19, TypeScript, Vite, Tailwind CSS 4, Express 5, native SQLite (`node:sqlite`), Server-Sent Events (SSE), and optional Gemini API rubric-assisted grading.

ExamShield Pro supports four role-scoped portals (**Student**, **Teacher**, **Institution Admin**, and **Super Admin**) with a clean light-first institutional UI, per-user persisted settings, server-enforced exam timers, single-use SSE stream tickets, downloadable SHA-256 verified `.sqlite` backups, and structured audit logging.

---

## Problem Statement

Remote institutional assessments require three guarantees simultaneously: reliable low-latency proctoring visibility for faculty, distraction-free resilient exam rooms for students (even during brief network drops), and strict server-side enforcement so timers, permissions, settings, and grading integrity cannot be bypassed from the browser.

ExamShield Pro upgrades a legacy examination prototype into a modular, strictly typed TypeScript full-stack platform designed for security hygiene, real-time resilience, and clean empty-start persistence.

---

## Roles & Permissions Matrix

| Capability | Student | Teacher | Admin | Super Admin |
| :--- | :---: | :---: | :---: | :---: |
| Take proctored exams & autosave answers (offline queue) | Yes | — | — | — |
| Register proctor handshake key | Yes | — | — | — |
| Approve handshake keys, warn, or force-end sessions | — | Yes | Yes | Yes |
| Create courses, exams, rubrics, CSV/image attachments, & questions | — | Yes | Yes | Yes |
| Run AI rubric-assisted grading suggestions (faculty confirms) | — | Yes | Yes | Yes |
| Manage personal Account & Preferences (theme, notifications, avatar, password) | Yes | Yes | Yes | Yes |
| Manage campus users, departments & institution proctoring policy | — | — | Yes | Yes |
| Resolve support tickets | Submit | Submit | Yes | Yes |
| Manage institutions & global platform settings | — | — | — | Yes |
| Inspect audit logs (expandable JSON + CSV export) | — | — | — | Yes |
| Trigger, verify, download & delete real `.sqlite` backups | — | — | — | Yes |
| 6-digit OTP verification on password login | — | — | — | Yes |

---

## Key Features

- **Clean Light-First Institutional UI & Per-User Settings:** Crisp white surfaces, soft slate canvas, royal indigo accents, tabular numerals for timers/IDs/KPIs, and an optional Dark Mode persisted per authenticated user in SQLite (`user_settings` table keyed by `user_id` with `ON DELETE CASCADE`). Reachable from both the sidebar and top profile menu across all four roles, keeping personal preferences cleanly separated from Admin Proctoring Policy and Super Admin Global Settings.
- **Strict Empty-Start Persistence:** Normal server startup never auto-seeds sample data—every table starts at **0 rows** on a fresh database. First-time visitors are routed to the **Initial System Setup** flow to provision the first Super Admin account. Public Student/Teacher registration respects the `publicRegistrationEnabled` toggle in Global Settings.
- **Server-Authoritative Exam Room:** Countdown synced against server clock (`serverNow` + `expiresAt`), debounced autosave with offline retry queue (`Saved` / `Saving...` / `Offline — queued for sync`), HTTP `410 EXAM_EXPIRED` handling with 15 s network grace period, keyboard navigation (`←` / `→`), question flagging, CSV dataset previews, student accessibility preferences (font scale, high-contrast mode, reduced motion), and printable submission receipts.
- **Live Proctoring & Monitoring Wall:** Real-time presence dots (`online`, `in_exam`, `idle`, `disconnected`), handshake key approval, SVG `ProgressRing` risk score, severity-filtered live event feed, one-click proctor warning modal, and confirmed session force-end.
- **Course & Question Bank Studio:** Modular studio for courses, exam scheduling (respecting teacher default duration preferences), auto-summing essay rubric builder, CSV upload parser, image attachment previews, and live exam previews.
- **Rubric & AI-Assisted Grading (Suggestion Only):** Server-side `@google/genai` integration (`server/gemini.ts`) suggests rubric scores and feedback with a deterministic local rubric fallback when `GEMINI_API_KEY` is absent. Final grades always require faculty confirmation.
- **Resilient Real-Time Sync (`useRealtimeSync`):** Express SSE stream using **single-use 60 s tickets** (never bearer tokens in query strings), monotonic sequence IDs, bounded 200-event replay buffer (`Last-Event-ID`), exponential backoff with jitter, 25 s heartbeat pings (`POST /api/realtime/ping`), header connection badge (`Live Connected` / `Reconnecting...` / `Offline`), automatic state resync on reconnect, and `BroadcastChannel` multi-tab sync.
- **Real SQLite Backup Archives & Audit Console:** Super Admins can trigger standalone `.sqlite` snapshot files written via `VACUUM INTO` (with SHA-256 checksums, live SSE progress stages, and path-confined authenticated downloads at `GET /api/backups/:id/download`) plus inspect expandable JSON audit logs with CSV export.
- **Mobile-Responsive & Print-Ready:** Responsive card/table layouts down to `375px` with sticky primary columns, `44px` minimum mobile touch targets, `viewport-fit=cover` safe-area padding, lightweight inline SVG assets (zero heavy stock images), and clean `@media print` layouts for exam receipts and support slips.

---

## Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["React 19 + TypeScript (Vite Code-Split)"]
    UI["Role Portals & Modular Components\n(exam/, teacher/, landing/, AccountSettingsPanel)"]
    Ctx["AppContext + useRealtimeSync\n(SSE Backoff, Heartbeat, BroadcastChannel)"]
    Router["Hash Router + Role Guards + Ctrl/Cmd+K"]
  end

  subgraph Server["Express 5 Modular API"]
    MW["Security Headers / CORS / Rate Limit / Lockout / Zod / Bearer Auth / RBAC"]
    Routes["routes/{auth,me,realtime,student,teacher,admin,superadmin}"]
    Engine["examEngine (Server Timer, Risk Score, Dedup)"]
    SSE["Realtime Hub (Ring Buffer, Replay, Presence, Ping)"]
    AI["server/gemini.ts (Interactions API + Local Rubric Fallback)"]
  end

  subgraph Storage["SQLite Persistence (node:sqlite, WAL, FK ON)"]
    AppState[("app_state\n(Core Domain State)")]
    UsersRef[("users_ref → user_settings\n(ON DELETE CASCADE)")]
    Backups[("backups/*.sqlite\n(VACUUM INTO + SHA-256)")]
  end

  UI --> Ctx
  Ctx --> Router
  Ctx -- "REST + Authorization: Bearer" --> MW
  Ctx -- "POST /api/realtime/ticket → GET /api/events?ticket=..." --> SSE
  Ctx -- "POST /api/realtime/ping (25s heartbeat)" --> SSE
  MW --> Routes
  Routes --> Engine
  Routes --> SSE
  Routes --> AI
  Routes -- "GET/PATCH /api/me/settings" --> UsersRef
  Routes -- "VACUUM INTO / download" --> Backups
  Engine --> AppState
  Routes --> AppState
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS 4, Lucide React, Recharts
- **Backend:** Express 5, TypeScript (`tsx` in dev, `esbuild` bundle in prod), Zod 4 validation, bcryptjs password hashing
- **Persistence:** Native Node 22 `node:sqlite` (`DatabaseSync`) with WAL mode, `PRAGMA foreign_keys = ON`, normalized `user_settings` table with `ON DELETE CASCADE`, and standalone `.sqlite` backup snapshots
- **Real-Time:** Server-Sent Events (SSE) with single-use tickets, replay buffer, heartbeat pings, exponential backoff with jitter, and `BroadcastChannel`
- **AI Integration:** `@google/genai` server-side proxy with deterministic local rubric fallback
- **Testing & Tooling:** Vitest, Supertest, React Testing Library, jsdom, Prettier

---

## Security Model

- **Rotating Bearer Sessions & Lockout:** Access tokens expire after **2 hours**, rotate on `POST /api/auth/refresh` (7-day absolute session lifetime), and support global revocation via `POST /api/auth/logout-all`. Query-string tokens (`?token=...`, `?access_token=...`) are rejected across all `/api` routes with HTTP `400 QUERY_TOKEN_FORBIDDEN`. Repeated failed logins trigger progressive per-account lockout (`429 ACCOUNT_LOCKED` with `Retry-After`) and uniform error messages for unknown emails.
- **Single-Use SSE Tickets:** Clients exchange a bearer token via `POST /api/realtime/ticket` for a 60-second single-use ticket before opening `EventSource`.
- **Strict Per-User Settings Isolation:** `GET /api/me/settings` and `PATCH /api/me/settings` always scope queries and updates to the authenticated session user (`req.user.id`). Client-supplied `userId`, `id`, or `role` fields are stripped by Zod validation, and `avatarUrl` values are sanitized against invalid or non-image URIs.
- **Password Policy & Forced Rotation:** Minimum 8 characters with letters and numbers. Admin-created users receive cryptographically random temporary passwords with `mustChangePassword: true` and are blocked from mutations until rotated.
- **Rate Limiting:** In-memory sliding window per IP returning HTTP `429` with `Retry-After`.
- **CORS & Security Headers:** Strict origin allowlist (`ALLOWED_ORIGINS`, never reflecting arbitrary origins or combining `*` with credentials). Production enables HSTS, `X-Frame-Options: SAMEORIGIN`, and strict CSP (`frame-ancestors 'self'`). Setting `ALLOW_AI_STUDIO_EMBED=true` explicitly allows embedding by `https://aistudio.google.com` without relaxing CORS.
- **Upload & Path Traversal Hygiene:** Magic-byte validation on image uploads (rejecting spoofed MIME headers), size caps on JSON payloads, and strict `path.resolve` + `path.sep` confinement with regex ID validation on `.sqlite` backup downloads.
- **Redacted Structured Logging:** Server logs strip tokens, passwords, OTP codes, and exam answer payloads.
- **Data Hygiene:** Database files, WAL/SHM journals, backups, and uploads are excluded from version control.

---

## Honest Anti-Cheat Limitations

Browser-based proctoring cannot prevent a determined student from using a second physical device, virtual machine, or OS-level screen capture tool. ExamShield Pro treats browser events (`visibilitychange`, `blur`, `fullscreenchange`, clipboard copy/paste) as **advisory integrity signals** paired with:
- Server-side flag deduplication (3-second burst window) and inactive-session rejection.
- Weighted risk/trust scoring to help human proctors prioritize review.
- **Server-authoritative exam deadlines** (`expiresAt` + 15 s grace period) enforced on every heartbeat, autosave, and submission request.

---

## Getting Started

### Prerequisites
- Node.js **22+** (required for built-in `node:sqlite`)
- npm 10+

### Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

| Variable | Description | Required |
| :--- | :--- | :---: |
| `DATABASE_PATH` | Path to SQLite database file (safe fallback: `/tmp/examshield.sqlite`) | No |
| `SEED_DEMO_PASSWORD` | Password applied only when running the opt-in `npm run seed` CLI script | No |
| `APP_URL` | Public base URL of the deployment | No |
| `ALLOWED_ORIGINS` | Comma-separated CORS origin allowlist for cross-origin deployments | No |
| `ALLOW_AI_STUDIO_EMBED` | Set to `true` only when embedding inside AI Studio preview frames | No |
| `GEMINI_API_KEY` | Enables live Gemini AI rubric suggestions (falls back to local rubric mode if unset) | No |

### Empty-Start First Run (Default)

ExamShield Pro starts with **zero pre-seeded records** on a fresh database:

1. Start the app (`npm run dev` or `npm start`).
2. Open the app in your browser—because `users.length === 0`, the **Initial System Setup** screen appears automatically.
3. Create the first **Super Admin** account along with your initial institution and department.
4. From there, invite or provision faculty/students, or leave `publicRegistrationEnabled` enabled so Students and Teachers can self-register.

### Optional Opt-In Sample Seeding

`server/seedData.ts` is **never** imported at normal runtime startup. If you explicitly want sample data for local evaluation, run the standalone CLI script:

```bash
npm run seed
```

### Available Scripts

```bash
npm install        # Install dependencies
npm run dev        # Start Express + Vite dev server on 0.0.0.0:3000
npm run seed       # Opt-in: populate SQLite with sample data (never runs automatically)
npm run simulate   # Trigger live simulated student/proctor events against running server
npm run typecheck  # Run tsc --noEmit
npm run lint       # Run tsc --noEmit
npm test           # Run Vitest backend, security, settings & component tests
npm run format     # Format code with Prettier
npm run build      # Build code-split client (dist/) + server bundle (dist-server/server.mjs)
npm start          # Run production server (node dist-server/server.mjs)
```

---

## Deployment (Railway / Render / Fly.io)

1. Build with `npm run build` and start with `npm start` on Node 22+.
2. Mount a **persistent volume** (e.g., `/data`) and set `DATABASE_PATH=/data/examshield.sqlite`. Both the main database and the `backups/*.sqlite` archive directory live on this volume.
3. Configure `NODE_ENV=production`, `APP_URL`, `ALLOWED_ORIGINS` (your production domain), and optionally `GEMINI_API_KEY` in the platform's secret manager. Keep `ALLOW_AI_STUDIO_EMBED` unset in standalone production deployments.
4. Confirm `GET /api/health` returns `{ "status": "ok", "storageDriver": "sqlite" }`.
5. Complete the **Initial System Setup** form in the browser to create your real Super Admin account.

---

## Operational Notes & Architecture Limits

- **Single-Instance Rate Limiting & SSE:** The in-memory sliding-window rate limiter, SSE event replay buffer, and presence map are process-local. Multi-replica deployments require Redis for shared rate limits and Pub/Sub fan-out.
- **Notification Delivery:** In-app notifications, sound alerts, and notification preferences are fully persisted in SQLite. External SMTP email and Telegram Bot webhook transport require connecting your institution's provider credentials before rollout.
- **Media Storage:** Uploaded avatars and question diagrams are validated server-side and stored inline as data URIs or locally; high-volume deployments should offload binary assets to S3/GCS with signed URLs.
- **Accessibility Baseline:** Keyboard shortcuts, focus rings, ARIA labels, modal Escape handling, skip links, reduced-motion mode, and high-contrast exam options are built in.
