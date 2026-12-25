# Security Policy & Threat Model

## Overview

ExamShield Pro is an online examination and live proctoring platform with four roles (`student`, `teacher`, `admin`, `super_admin`), server-verified authentication, role-based access control (RBAC), real-time Server-Sent Events (SSE), and SQLite persistence.

This document states honestly what the current architecture protects against, what it does **not** protect against, and what must be configured when deploying to production.

---

## Threat Model

### Primary Assets
1. User credentials (bcrypt password hashes) and active bearer session tokens.
2. Exam questions, answer keys, and grading rubrics.
3. Student exam submissions, grades, and integrity flag histories.
4. Institutional audit logs and backup snapshots.
5. Server-side secrets (such as `GEMINI_API_KEY`).

### Trust Boundaries
- **Browser client <-> Express API (`/api/*`):** All client input is treated as untrusted. Authentication, role checks, ownership checks, exam timers, grading calculations, and request validation run server-side.
- **Embedded preview <-> Standalone production:** When `NODE_ENV !== 'production'` (or `ALLOW_AI_STUDIO_EMBED=true`), `frame-ancestors` relaxes slightly for the AI Studio preview iframe. In production deployments, `ALLOW_AI_STUDIO_EMBED` defaults to `false` so framing is restricted to `'self'`.
- **Express server <-> SQLite storage:** State is persisted through the repository interface using parameterized SQL statements.
- **Express server <-> Gemini API:** Any AI grading or cohort summary call happens strictly on the server with an automatic local rubric fallback if `GEMINI_API_KEY` is unset. No AI keys are ever sent to the browser.

---

## What Is Protected

- **Strict CORS allowlist:** Cross-origin responses only emit `Access-Control-Allow-Origin` and `Access-Control-Allow-Credentials: true` for origins explicitly listed in `ALLOWED_ORIGINS` (comma-separated). Wildcards (`*`) are ignored and never combined with credentials. Unlisted preflight requests receive `403`.
- **Content Security Policy & browser headers:**
  - Production defaults enforce `default-src 'self'`, `script-src 'self'` (no `'unsafe-inline'` scripts, no `'unsafe-eval'`), `connect-src 'self'`, `img-src 'self' data: blob:`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security`.
  - When `ALLOW_AI_STUDIO_EMBED=true` (default only when `NODE_ENV !== 'production'`), `frame-ancestors` permits `'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com` and `X-Frame-Options` is omitted to stay consistent with CSP.
- **Authentication & session hardening:**
  - Passwords hashed with `bcryptjs` (cost 10) and verified against a precomputed dummy hash for unknown emails to avoid fast-fail email timing differences.
  - Progressive login lockout tracked independently per account and per IP (1 min at 5 failures, 5 min at 6, 15 min at 7, 60 min at 8+), plus sliding-window rate limiting on login, register, write, and AI endpoints.
  - Short-lived bearer access tokens (2-hour TTL, 7-day absolute max session lifetime) with rotation via `POST /api/auth/refresh`.
  - `POST /api/auth/logout-all` revokes every active token and pending SSE ticket for the user.
  - Changing a password revokes all other active sessions; suspending or deleting a user immediately revokes their sessions.
  - Admin-created accounts generate cryptographically random temporary passwords (never hardcoded) and enforce `mustChangePassword: true` on the server until updated via `POST /api/auth/change-password`.
  - Super Admin 6-digit OTP preview codes are never returned or logged when `NODE_ENV === 'production'`.
- **No tokens in URLs or logs:**
  - Any request to `/api/*` carrying `?token=` or `?access_token=` is rejected with `400 QUERY_TOKEN_FORBIDDEN`.
  - SSE streams authenticate with a single-use, 60-second ticket issued via `POST /api/realtime/ticket`.
  - Structured logger redacts credentials, tokens, OTPs, temporary passwords, cookies, answers, and raw media payloads, and scrubs query-string/Bearer patterns from logged strings.
- **Server-side authorization & ownership checks:**
  - Protected routes enforce `requireAuth`, `requireRole(...)`, and ownership verification (including exam session heartbeat, autosave progress, integrity flag recording, and submission).
- **Input & upload validation:**
  - Request bodies validated with Zod schemas and capped (`1mb` globally, `3mb` exclusively on `/api/questions` for image uploads).
  - Uploaded base64 images are checked against an allowlist of MIME types, 2 MB max size, and decoded file magic bytes (PNG, JPEG, GIF, WEBP).
  - Plain `http://` image URLs are rejected in production.
  - CSV attachments are restricted to `.csv`, sanitized filenames, and 512 KB max size.
- **Server-authoritative exam integrity engine:**
  - Deadlines (`expiresAt`) and remaining seconds are computed on the server.
  - Integrity flags are classified and deduplicated server-side.

---

## What Is NOT Protected (Known Limitations)

- **Physical/OS-level exam cheating:** Browser visibility, blur, fullscreen, and clipboard events are helpful *signals*, not proof. A student using a second device, external monitor, VM, or modified browser can bypass client-side telemetry.
- **In-memory tokens, lockouts, and rate limits:** Session tokens, SSE tickets, OTP challenges, login lockouts, and rate-limit buckets are stored in process memory. They reset on server restart and are not shared across multiple horizontal server instances (use Redis or a shared store before scaling horizontally).
- **Email / SMS / Telegram delivery:** Outbound SMTP/OTP/notification delivery is not wired yet. In production (`NODE_ENV=production`), Super Admin OTP preview codes are intentionally omitted from API responses and logs.
- **Object storage & media scanning:** Uploaded attachments are currently stored inline in the SQLite state payload (no S3/GCS bucket or antivirus scanning).
- **Dedicated WAF / DDoS protection:** Deploy behind a reverse proxy or CDN (e.g., Cloudflare, Railway, Render) with TLS termination and edge rate limiting.
- **Ephemeral default database path:** If `DATABASE_PATH` is unset, it defaults to `/tmp/examshield.sqlite`, which is ephemeral on most cloud hosts. Always configure a persistent volume for production.

---

## Production Deployment Checklist

1. Set `NODE_ENV=production`.
2. Leave `ALLOW_AI_STUDIO_EMBED` unset or set `ALLOW_AI_STUDIO_EMBED=false`.
3. Set `ALLOWED_ORIGINS` only if a separate frontend origin needs cross-origin access (e.g., `ALLOWED_ORIGINS=https://examshield.example.edu`). Leave empty for same-origin deployments.
4. Set `DATABASE_PATH` to a file on a persistent volume (never `/tmp`).
5. Serve over HTTPS so `Strict-Transport-Security` and camera permissions function properly.
6. Set `GEMINI_API_KEY` server-side only (optional; local rubric fallback remains active without it).

---

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

- **Security contact:** TODO — add a real maintainer security email address before public deployment.
- Include reproduction steps, affected endpoint or component, and any relevant headers/status codes (never include real user passwords or tokens).
