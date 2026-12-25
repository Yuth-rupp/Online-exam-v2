# ExamShield Pro — Demo Guide

This guide walks employers, reviewers, or evaluators through the platform in under two minutes using the built-in zero-friction demo switcher.

## Demo Personas

The app includes four pre-seeded demo roles (available via the Landing Page cards or the top role switcher strip). Seeded accounts have `mustChangePassword: true` for password logins and are never shown with hardcoded shared passwords in the UI.

| Role | Default Home | Best Features to Inspect |
| :--- | :--- | :--- |
| **Student** | `#/student/dashboard` | Exams Catalog & Handshake Lobby, Live Exam Room (server timer, offline autosave indicator, keyboard nav, rubric checklist) |
| **Teacher** | `#/teacher/dashboard` | Live Proctoring Wall (presence dots, risk rings, severity-filtered live event feed, warn/force-end), Question Bank with tags & CSV preview, AI Rubric Grading Workspace |
| **Institution Admin** | `#/admin/dashboard` | Live online student counter, User Provisioning, Security Policy Thresholds, Support Ticket Queue |
| **Super Admin** | `#/superadmin/dashboard` | Storage driver health (`SQLITE`), Audit Log Console, Multi-Institution Hub, Backup & Restore Verification Drills |

> **Note:** To sign in via password directly against your local instance, set `SEED_DEMO_PASSWORD` in `.env` before running `npm run seed`.

---

## Optional: Simulated Live Activity

In a second terminal while the dev server is running (`npm run dev`), run:

```bash
npm run simulate
```

This dispatches periodic simulated student handshakes, heartbeats, and integrity flags so the Live Monitoring Wall updates continuously during a demo or recording.

---

## 2-Minute Portfolio Walkthrough Script

1. **0:00 – 0:20 | Architecture & Landing (`#/login`)**
   - Open two browser windows side by side (one as **Student**, one as **Teacher**).
   - Briefly point out the clean role-scoped portals, dark mode toggle, and `Ctrl/Cmd+K` Command Palette.
2. **0:20 – 0:50 | Handshake Unlock (Real-Time SSE)**
   - In the **Student** window, open **Exams & Lobby**, enter an access code, and request a proctor handshake key.
   - Show it appearing instantly in the **Teacher → Live Monitoring Wall** with a live presence dot.
   - Click **Approve Key** — the Student window unlocks immediately with a server-authoritative countdown timer.
3. **0:50 – 1:20 | Exam Room & Integrity Signals**
   - In the **Student** exam room, answer an MCQ, flag a question, navigate with `←` / `→` keys, and point out the `Saved` autosave indicator.
   - Click **Simulate Integrity Flag (Test)** (or switch tabs) — show the severity-tagged event arriving instantaneously in the Teacher's Live Event Feed and updating the SVG **Risk Ring**.
4. **1:20 – 1:45 | Proctor Intervention**
   - From the Teacher window, send a live **Warn** toast to the student and verify it renders as an alert banner in the exam room.
   - Optionally trigger **Force End** and show the student's session locking automatically with a printable submission receipt.
5. **1:45 – 2:00 | Security & Oversight**
   - Switch to **Super Admin → Dashboard** to highlight `Storage (SQLITE)`, live audit stream, and `/api/health`.
   - Mention that `/api/events?token=...` is blocked with HTTP `400` in favor of single-use 60 s SSE stream tickets.
