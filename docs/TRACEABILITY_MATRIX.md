# Campus Atlas · Requirements and acceptance traceability

**Four-role edition · BRD, SRS, SDD and API v1.0** · [Architecture contract and source fingerprints](ARCHITECTURE_CONTRACT.md)

This is a coverage map, not a pass report. BRD p. 2 defines 11 outcomes, SRS pp. 1–9 define the matching behaviors and SRS p. 10 fixes the 14 test links. SDD pp. 1, 3–7 assign the storage boundaries. API pp. 2–10 supply 90 method/path pairs. **Only `GET /api/v1/health` is implemented in Step 01.** It is a scaffold smoke check, not completion of T11 or T14. All T-scenarios below remain release targets.

## Business → functional → acceptance → code

Module names are relative to `src/modules/`. Handler families are relative to `src/app/api/v1/` and terminate in `route.ts`. Square brackets denote App Router path parameters. The [operation index](#operation-index) gives the exact HTTP methods and paths. A † marks a proposed path for an otherwise unspecified operation, **not** a v1.0 API promise.

| BRD | SRS | Required tests | Business outcome → behavior (SRS page)                                                                  | Target modules                                                 | Target handler families                                                                                                                 |
| --- | --- | -------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| B01 | F01 | T01, T12       | One identity → role-specific navigation, lifecycle, revocation, Staff scope (1)                         | `auth`, `users`, `staff`, `audit`                              | `auth/*`, `me`, `me/password-reset`, `staff/grants`, `staff/[id]/grants`, `registry/students`, `audit`, `users/*`†                      |
| B02 | F02 | T02            | Configurable academic structure → selectors, lifecycle and referential integrity (2)                    | `catalog`, `terms`, `users`                                    | `departments`, `programs`, `rooms`, `courses/*`, `terms/*`, `offerings/*`, `windows`, `policies`                                        |
| B03 | F03 | T03            | Prevent duplicate/conflicting registrations → atomic eligibility, enrollment and withdrawal by case (2) | `enrollment`, `catalog`, `terms`, `calendar`, `cases`          | `enrollments/*`, `my/enrollments`, `offerings/[id]/roster`, `windows`                                                                   |
| B04 | F04 | T04            | Show attendance risk → full sheets, corrections, exact threshold and crossing alerts (4)                | `attendance`, `enrollment`, `communications`, `reports`        | `attendance/*`, `reports/attendance`, `notifications`                                                                                   |
| B05 | F05 | T05            | Consistent classes and exams → scoped drafting, conflict checks, atomic publication (3)                 | `calendar`, `catalog`, `terms`, `enrollment`, `communications` | `calendar`, `calendar/slots/*`, `notifications`                                                                                         |
| B06 | F06 | T06, T13       | Replace manual grading → complete releases, transcript revisions, GPA and CGPA (5)                      | `assessments`, `results`, `terms`                              | `assessment-plans`, `offerings/[id]/assessment-plan`, `offerings/[id]/marks`, `offerings/[id]/results/publish`, `results/*`, `policies` |
| B07 | F07 | T07, T13       | Reconcile semester charges → immutable issue, receipt ledger and print (6)                              | `finance`, `reports`, `audit`                                  | `finance/templates`, `invoices/*`, `receipts/[id]/*`, `reports/finance`                                                                 |
| B08 | F08 | T08, T12       | Track service through decision → private triage, public timeline and atomic effects (7)                 | `cases`, `users`, `staff`, `enrollment`, `audit`               | `cases/*`, `enrollments/[id]/withdrawal`, `staff/[id]/grants`, `reports/cases`                                                          |
| B09 | F09 | T09            | Confidential course feedback → participation separate from ratings; minimum and close gate (7)          | `qa`, `reports`                                                | `reports/qa/[formId]`, `qa/forms/*`†                                                                                                    |
| B10 | F10 | T10            | Target notices and operations reports → scoped publication, inbox and formula-safe export (8)           | `communications`, `reports`, `audit`                           | `notices/*`, `notifications/*`, `reports/*`, `audit`                                                                                    |
| B11 | F11 | T11, T14       | Repeatable prototype → boot, responsive UI, accessibility, latency and restore (9)                      | All 16 modules, `src/lib/`, `src/workers/`, `scripts/`         | `health` (liveness only), all protected families, PDF/CSV handlers and the four portal roots                                            |

The `*` denotes a family including its collection endpoint where one exists, not an authorization wildcard. `src/app/(portal)/{admin,teacher,student,staff}` hosts the four workspaces. `src/components/{ui,portal}` owns shared presentation and `src/lib/{db,auth,decimal,time,print,http}` owns infrastructure. The `reports` module projects authorized records, not a separate store of totals.

## Acceptance register

These are the exact SRS p. 10 trace edges. Exercise each against a real disposable test database and the browser. Unit tests for pure functions supplement, rather than replace, the database and UI evidence. Record the test ID, fixture, expected value, actual result and sanitized evidence path under `docs/evidence/`.

| Test | SRS trace | Fixture, action and required observable outcome                                                                                               | Primary verification surface                                                |
| ---- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| T01  | F01       | Sign in once per role; verify the correct navigation. Suspend an account; the **next** protected request is denied.                           | Portal guards, session and current-user handlers                            |
| T02  | F02       | Create a program and offering; dependent selectors update. Attempt to archive a referenced course; reject without destructive change.         | Catalog forms, offering list and course PATCH                               |
| T03  | F03       | Accept at exact opening, reject at exact closing. Race two eligible students for one last seat; exactly one commit and one occupied seat.     | Window boundary unit tests, concurrent enrollment POST and roster read      |
| T04  | F04       | Save 3/4 (75.00%, no alert), then 3/5 (60.00%, one alert), correct to 4/5 (80.00%, cleared). Reject a blank sheet.                            | Ratio, complete-sheet PUT, own summary and inbox                            |
| T05  | F05       | Adjacent room slots pass; overlapping instructor slots fail. A failed replacement leaves the previous calendar live.                          | Local occurrence expansion, publish/replace and calendar GET                |
| T06  | F06       | Use the 79-point example → B+ / 3.30, GPA 3.58, CGPA 3.36. Unpublished changes leave the transcript unchanged.                                | Decimal engine, publish/reopen, transcript and student results              |
| T07  | F07       | Split PKR 50,000 into 20,000 + 30,000. Post 25,000, retry, settle, reverse once and print. Ledger, PDF and dashboard reconcile to 25,000 due. | Allocation, idempotent receipts, reversal, invoice PDF and finance report   |
| T08  | F08       | Forward a correction with an internal note. Approve; update the official field once. Student timeline excludes private notes.                 | Case claim, forward, decision, events and profile read                      |
| T09  | F09       | Suppress four responses without exact count. Fifth **and** closed window allow means at the default minimum. Reject a duplicate submission.   | Eligibility and submission transaction, QA report, Teacher view             |
| T10  | F10       | Publish to one section; no unrelated recipients. Mark read twice; unread count never becomes negative.                                        | Notice publication, outbox, own inbox and read mutation                     |
| T11  | F11       | Edit a fixture name and bootstrap twice. Counts remain unchanged and the edit survives. Replay the browser flow in both themes.               | Bootstrap/verification scripts, persistent database and browser             |
| T12  | F01, F08  | Remove a Staff grant; the queue disappears and open assignment returns to Admin. Other department remains inaccessible.                       | Grant replacement, session invalidation, queue lists, direct case lookup    |
| T13  | F06, F07  | Admin cannot enter marks. Teacher cannot read fees. Student cannot read peer results. Staff cannot issue an invoice.                          | Marks PUT, invoice GET/issue and transcript GET under disallowed principals |
| T14  | F11       | Run keyboard, print, performance and isolated restore checks. Retain logs free of sensitive data.                                             | 360/768/1440 px, themes, PDFs, warm p95, restore and `db:verify`            |

T12 belongs to **both F01 and F08**; T13 belongs to **both F06 and F07**. T14 belongs to F11. Extra coverage of shared code does not change these acceptance links.

## Operation index

Each method below uses base `/api/v1`. `:id` in the PDF maps to `[id]` in a handler directory: e.g. `POST /calendar/slots/:id/replace` → `src/app/api/v1/calendar/slots/[id]/replace/route.ts`. Methods sharing a path share one file. The CSV path `/reports/:name.csv` needs a dynamic filename segment such as `reports/[filename]/route.ts` with an allowlisted report name and validated `.csv` suffix. Never use a user-provided filesystem path.

**Step 01 addition:** `GET /health` → [`src/app/api/v1/health/route.ts`](../src/app/api/v1/health/route.ts) → [OpenAPI](openapi.yaml) and [unit smoke test](../tests/unit/health.test.ts). This probe is not one of the 90 product operations. Only implemented paths belong in the live OpenAPI document.

### Identity and administration · API pp. 2, 9

| Trace    | Module          | Method and relative path                                                                              | Boundary                                                                                                    |
| -------- | --------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| F01      | `auth`          | `GET /auth/session`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/password`, `GET /auth/csrf` | Public session/login with appropriate protections; current session for revoke, password and token refresh.  |
| F01      | `users`, `auth` | `GET /me`, `PATCH /me`, `POST /me/password-reset`                                                     | Minimal self projection. Require current password for self reset. No direct official student correction.    |
| F01, F08 | `staff`         | `GET /staff/grants`, `PUT /staff/:id/grants`, `GET /registry/students`                                | Own effective grants or Admin; Admin-only versioned replacement with reason. Scoped minimal student lookup. |
| F01, F10 | `audit`         | `GET /audit`                                                                                          | Admin only, sanitized records filtered by actor, action, entity and date.                                   |

### Academic structure, schedule and registration · API pp. 3–5

| Trace    | Module                | Method and relative path                                                                                        | Boundary                                                                                                          |
| -------- | --------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| F02      | `catalog`             | `GET /departments`, `POST /departments`, `GET /programs`, `POST /programs`, `GET /rooms`, `POST /rooms`         | Scoped options, active rooms, Admin writes.                                                                       |
| F02      | `catalog`             | `GET /courses`, `POST /courses`, `PATCH /courses/:id`                                                           | Scoped list, Admin create/edit or archive, never destructive delete.                                              |
| F02      | `terms`               | `GET /terms`, `POST /terms`, `POST /terms/:id/activate`, `POST /terms/:id/close`                                | Authenticated list; Admin lifecycle and closure checks.                                                           |
| F02, F06 | `terms`               | `GET /policies`, `POST /policies`                                                                               | Safe policy summaries; new Admin revision for future terms.                                                       |
| F02      | `catalog`             | `GET /offerings`, `POST /offerings`, `PATCH /offerings/:id`, `POST /offerings/:id/publish`                      | Scoped reads, Admin draft edit and validated publication.                                                         |
| F02, F03 | `terms`               | `GET /windows`, `POST /windows`                                                                                 | Eligible Student or Admin reads; Admin creates/updates.                                                           |
| F05      | `calendar`            | `GET /calendar`, `POST /calendar/slots`, `POST /calendar/slots/:id/publish`, `POST /calendar/slots/:id/replace` | Scoped view; Admin or `calendar.draft` drafts. Only Admin publishes/replaces.                                     |
| F03      | `enrollment`          | `GET /enrollments/eligible`, `POST /enrollments`, `GET /enrollments`, `GET /my/enrollments`                     | Student options, atomic enrollment and own list. General list by ownership, assignment, Admin or scoped registry. |
| F03, F08 | `enrollment`, `cases` | `POST /enrollments/:id/withdrawal`                                                                              | Opens a Student case, never a direct roster change.                                                               |
| F03      | `enrollment`          | `GET /offerings/:id/roster`                                                                                     | Assigned Teacher, Admin or scoped `registry.read`; safe identities only.                                          |

### Attendance, assessment and publication · API pp. 5–6

| Trace | Module        | Method and relative path                                                                                                    | Boundary                                                                                     |
| ----- | ------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| F04   | `attendance`  | `GET /attendance/sections`, `GET /attendance/meetings`, `POST /attendance/meetings`, `PUT /attendance/meetings/:id/entries` | Assigned Teacher writes full sheet. Admin meeting reports only.                              |
| F04   | `attendance`  | `GET /attendance/my`, `GET /attendance/sections/:id/report`                                                                 | Own Student history; assigned Teacher or Admin report.                                       |
| F06   | `assessments` | `GET /assessment-plans`, `PUT /offerings/:id/assessment-plan`, `PUT /offerings/:id/marks`                                   | Plan metadata may be reported to Admin. Only assigned Teacher writes or sees raw drafts.     |
| F06   | `results`     | `GET /results/my`, `GET /results`, `GET /results/transcript/:studentId`                                                     | Own published results, scoped published list, transcript for owner or Admin only.            |
| F06   | `results`     | `POST /offerings/:id/results/publish`, `POST /results/:id/reopen`                                                           | Assigned Teacher publishes complete roster. Admin reopens with reason without editing marks. |

### Finance and services · API pp. 7–8

| Trace | Module    | Method and relative path                                                                                                          | Boundary                                                                                                     |
| ----- | --------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| F07   | `finance` | `GET /finance/templates`, `POST /finance/templates`, `POST /invoices/drafts`, `PATCH /invoices/:id/draft`                         | Admin versions templates/edits; authorized Staff may read scoped templates and create drafts.                |
| F07   | `finance` | `POST /invoices/:id/issue`, `POST /invoices/:id/void`                                                                             | Admin only. No direct payment-state patches.                                                                 |
| F07   | `finance` | `GET /invoices`, `GET /invoices/:id`, `GET /invoices/:id/pdf`                                                                     | Owner or specifically authorized finance projection, never broader than grant.                               |
| F07   | `finance` | `POST /invoices/:id/receipts`, `POST /receipts/:id/reverse`, `GET /receipts/:id/pdf`                                              | Admin or `finance.post` records; Admin reverses once. Owner or authorized finance prints.                    |
| F08   | `cases`   | `POST /cases`, `GET /cases`, `GET /cases/:id`, `GET /cases/:id/events`                                                            | Student submission and own public timeline; Admin and eligible Staff see only role-projected queues/history. |
| F08   | `cases`   | `POST /cases/:id/claim`, `POST /cases/:id/assign`, `POST /cases/:id/notes`, `POST /cases/:id/forward`, `POST /cases/:id/decision` | Claim ordinary work, protect internal notes. Only Admin assigns complaints or makes final decisions.         |

### Messaging, QA and reporting · API pp. 9–10

| Trace                   | Module           | Method and relative path                                                                              | Boundary                                                                                     |
| ----------------------- | ---------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| F10                     | `communications` | `POST /notices/drafts`, `POST /notices/:id/publish`, `GET /notices`                                   | Scoped authors, `notices.draft` for Staff; publish by Admin or assigned Teacher only.        |
| F10                     | `communications` | `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`                 | Own inbox only; marking read is repeat-safe.                                                 |
| F04, F07, F03, F08, F10 | `reports`        | `GET /reports/attendance`, `GET /reports/finance`, `GET /reports/registrations`, `GET /reports/cases` | Apply role, assignment and department constraints to report queries and totals.              |
| F09, F10                | `qa`, `reports`  | `GET /reports/qa/:formId`                                                                             | Admin and assigned Teacher only, after close and minimum. Suppression includes counts.       |
| F10, F11                | `reports`        | `GET /reports/:name.csv`                                                                              | Same filters and authorization as report, with stricter export limits. No Staff bulk export. |

### Gaps in the supplied route tables

Do not treat a business requirement as implicit permission to add a public endpoint. Before implementing the following work, agree on the specific transport, align OpenAPI and add tests. These examples are planning targets only, excluded from the 90 operations:

- **F01, F02:** no explicit Admin directory/provisioning, suspension, temporary access, user semester advancement or settings endpoints. Possible targets: `src/app/api/v1/users/` and `src/app/api/v1/settings/`. The self endpoint is not a substitute. Resolve the public pre-login CSRF exchange before shipping login.
- **F05:** schedule cancellation is described but only draft, publish and replace are named. No silent delete.
- **F09:** the sole explicit QA endpoint is the aggregate report. Opening a form, checking eligibility, reading questions and submitting ratings need a separate contract, e.g. `src/app/api/v1/qa/forms/`. Never expose a raw-answer route.
- **F10, F11:** dashboards, active-people and published-GPA report paths, async job resource and readiness path are not individually enumerated. Use the same scoped services. The Step 01 process probe must not stand in for database, migration or worker readiness.

## Persistence trace · all 35 exact names

SDD pp. 3–6 supply 10 core + 9 teaching + 8 finance/service + 8 platform collections. Each name below has one primary owner. Other modules consume scoped services or projections. The [dictionary](ARCHITECTURE_CONTRACT.md#mongodb-dictionary--35-collections) locks indexes and invariants. `reports` is read-only across permitted sources; no report, dashboard, GPA or QA-join collection exists.

| Owner                     | Collections                                                | Main behavior                                                                       | SDD page |
| ------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------- |
| `users`                   | `users`, `settings`                                        | F01, F02, F08, F11                                                                  | 3        |
| `staff`                   | `staffGrants`                                              | F01, F08                                                                            | 3        |
| `auth`                    | `sessions`                                                 | F01                                                                                 | 3        |
| `catalog`                 | `departments`, `programs`, `rooms`, `courses`, `offerings` | F02, F03, F05                                                                       | 3–4      |
| `terms`                   | `policies`, `terms`, `windows`                             | F02, F03, F04, F06                                                                  | 3–4      |
| `enrollment`              | `enrollments`                                              | F03, F08                                                                            | 4        |
| `calendar`                | `slots`                                                    | F05, F03                                                                            | 4        |
| `attendance`              | `meetings`, `attendance`                                   | F04                                                                                 | 4        |
| `assessments`             | `plans`, `marks`                                           | F06                                                                                 | 4        |
| `results`                 | `results`                                                  | F06                                                                                 | 4        |
| `finance`                 | `feeTemplates`, `invoices`, `receipts`                     | F07                                                                                 | 5        |
| `cases`                   | `cases`, `caseEvents`                                      | F08                                                                                 | 5        |
| `qa`                      | `qaForms`, `qaParticipation`, `qaAnswers`                  | F09; marker separate from randomized UUID answers without timestamps or actor links | 5        |
| `communications`          | `announcements`, `notifications`                           | F10                                                                                 | 6        |
| `src/workers/`            | `outbox`                                                   | F03–F08, F10, F11                                                                   | 6–7      |
| `audit`                   | `audit`                                                    | F01–F08, F10, F11                                                                   | 6        |
| `src/lib/http/`           | `idempotency`                                              | F03, F04, F06, F07, F08                                                             | 6–7      |
| `src/lib/db/`, `scripts/` | `counters`, `locks`, `migrations`                          | F02–F08, F11                                                                        | 6–7      |

## Verification layers

- `tests/unit/`: calculations, comparisons, validation, projection and envelope tests. `tests/api/`: handler contracts and, for later workflows, real replica-set integration. `tests/e2e/`: Playwright against the running app, role journeys, both themes and print.
- API p. 12 adds negative and reliability coverage: session expiry/revocation/password gate, CSRF/origin, four-role scope checks, enrollment race and correction atomicity, receipt replay and reversal race, QA suppression, private-note and log redaction, unknown fields, pagination and date limits, safe CSV, transaction/outbox retry and interrupted bootstrap.
- Check OpenAPI 3.1 against implemented methods and mutation protections. Save sanitized commands, versions, fixture size, pass counts, actual results, screenshots and unresolved defects. No visual-only action, mocked totals or manual database setup count as release evidence. Privacy and ledger failures block release even if other tests pass.
