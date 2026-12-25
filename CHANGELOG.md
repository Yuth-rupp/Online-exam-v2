# Changelog

## 2.0.0 — Portfolio Architecture, Security & Real-Time Upgrade

### Added
- **Modular Express 5 backend:** Split monolithic `server.ts` into `server/routes/{auth,realtime,student,teacher,admin,superadmin}.ts`, `server/middleware/{auth,rbac,rateLimit,validate,errors,security}.ts`, and `server/services/{examEngine,events}.ts`.
- **SQLite Persistence:** Replaced single-file JSON persistence with native Node 22 `node:sqlite` (`WAL` mode, atomic upserts, automatic one-time migration from legacy `data/examshield-state.json`).
- **Single-Use SSE Tickets:** Added `POST /api/realtime/ticket` (60 s single-use ticket) and blocked `?token=` query strings with HTTP `400 QUERY_TOKEN_FORBIDDEN`.
- **Real-Time Presence & Replay:** Added monotonic SSE sequence IDs, 200-event replay buffer via `Last-Event-ID`, 20 s heartbeats, exponential backoff with jitter, and live presence map (`online`, `in_exam`, `idle`, `disconnected`).
- **Server-Authoritative Exam Engine:** Added `expiresAt` deadlines with 15 s grace period, HTTP `410 EXAM_EXPIRED` handling, weighted risk/trust scoring, and 3 s burst deduplication for integrity flags.
- **Security Hardening:** Added sliding-window rate limits (429 + `Retry-After`), Zod schema validation, standardized `{ error: { code, message } }` errors, CSP/security headers, upload MIME/size validation, 24 h expiring tokens with logout revocation, password policy, OTP attempt cap, and secret-redacted structured logging.
- **Hash Routing & UI System:** Added bookmarkable `#/...` routes with role guards, `Ctrl/Cmd+K` Command Palette, `LandingPage`, reusable accessible UI kit (`src/components/ui/`), sortable/filterable `DataTable`, and offline-tolerant autosave queue in `LiveExamRoom`.
- **Code Splitting:** Applied `React.lazy` + `Suspense` across every portal page and custom Rollup `manualChunks` (`index` main chunk reduced from `921 kB` to `95 kB` / `20 kB` gzip).
- **Tests & CI:** Added Vitest + Supertest API/security tests, React Testing Library component tests, Prettier config, and GitHub Actions workflow (`.github/workflows/ci.yml`).
- **Documentation & Tooling:** Replaced leftover Laravel README with full portfolio README, added `DEMO_GUIDE.md`, `CHANGELOG.md`, `scripts/seed.ts`, and `scripts/simulate.ts`.

### Removed
- Removed unused Laravel-era dependencies (`laravel-echo`, `pusher-js`, `laravel-vite-plugin`, `axios`, `concurrently`, `ejs`).
- Removed shared default password strings from user-facing UI components.

---

## Architecture Decisions

1. **Native `node:sqlite` over external database for single-node demo:** Zero native build steps, transactional WAL durability, clean `StateRepository` abstraction so PostgreSQL can replace it later without touching routes.
2. **SSE + Single-Use Tickets over WebSockets:** Matches the platform's unidirectional push pattern (state/notifications/telemetry -> client; mutations -> REST), works reliably through reverse proxies, and prevents bearer tokens from appearing in server access logs or browser history.
3. **Hash routing (`#/`) over History API:** Works reliably inside static previews, iframes, and sub-path deployments without extra server fallback complexity while supporting browser back/forward and deep links.
4. **Honest AI Grading Boundary:** Gemini API (`ai.interactions.create` with `gemini-helium`) provides rubric suggestions only; faculty always approve final scores. A deterministic local rubric evaluator guarantees the app functions cleanly even without an API key.
