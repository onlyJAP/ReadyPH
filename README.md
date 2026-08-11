# ReadyPH

A household disaster-preparedness assessment and monitoring web app for local DRRMOs, built from the *ReadyPH* project proposal (Chan, Garcia, Petrola).

Residents complete a digital preparedness survey (household info, emergency plan, emergency kit). The system scores each household, gives personalized recommendations, and gives DRRMO staff/admins a live dashboard, searchable household records, and exportable reports — replacing the paper-form workflow described in the proposal.

## Tech stack

- **Node.js + Express** — server and routing
- **EJS** — server-rendered views
- **better-sqlite3** — embedded database (single file, no separate DB server needed)
- **express-session + connect-flash** — login sessions and one-time messages
- **bcryptjs** — password hashing

No external network calls or CDNs are used — it runs fully offline once installed.


| Role      | Username   | Password    |
|-----------|-----------|-------------|
| Resident  | resident1 | resident123 |
| DRRMO Staff | staff1  | staff123    |
| DRRMO Admin | admin   | admin123    |


## Features implemented

- **User registration & authentication** — residents self-register; DRRMO admins create staff/admin accounts. Passwords are hashed with bcrypt; sessions via `express-session`.
- **Digital household preparedness assessment** — 3-step survey: household info → emergency plan → emergency kit checklist (matches the wireframes in the proposal).
- **Centralized database** — SQLite tables for `users`, `households`, and `assessments`.
- **Preparedness scoring** — each submission is scored 0–100 (50% emergency-plan completeness, 50% kit completeness) and mapped to a PAGASA-style "signal" level (0–4), the app's visual signature.
- **Personalized recommendations** — generated from whatever's missing in a household's plan or kit.
- **Preparedness dashboard** (staff/admin) — registered households, completed assessments, average score, households needing assistance, per-barangay breakdown, community-wide trend.
- **Search & filtering** — by household/head/address text, barangay, survey status, and preparedness level.
- **Report generation** — summary stats page plus a one-click CSV export of every household's status and score.
- **Profile updating** — residents can edit their household record any time.
- **User management** (admin only) — create, edit (name/username/password/role), and remove staff and admin accounts.
- **Survey builder** (admin only) — add, reorder, hide, or delete items on the Emergency Kit checklist that residents fill out; scoring and recommendations update automatically. The Emergency Plan question set is still fixed.
- **Update history / audit trail** — every household-info edit, emergency-plan edit, and assessment submission is logged (who, what changed, when) in an `audit_log` table. Staff/admins see a per-household "Update history" timeline on the household detail page, plus a community-wide "Recent activity" feed on the dashboard.
- **Notification/reminder system** — flash-message banners confirm actions; the resident dashboard always surfaces current survey status as a nudge to complete or update it.

## Project structure

```
server.js            App entry point
db.js                SQLite schema + demo data seed
utils/scoring.js      Preparedness scoring + recommendation logic
middleware/auth.js    Login/role-based route protection
routes/               auth.js, resident.js, admin.js
views/                EJS templates (auth/, resident/, admin/, partials/)
public/css/style.css  Design system (PAGASA-signal color scale, civic styling)
```
