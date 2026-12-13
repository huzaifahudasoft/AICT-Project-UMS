# Campus Atlas · Architecture contract

**University Management System · Four-role edition · v1.0 baseline**

This is the implementation contract, not a report of completed features. Step 01 establishes the boundaries, toolchain and public liveness check. For the route inventory, owning modules and executable acceptance targets, see the [traceability matrix](TRACEABILITY_MATRIX.md). For what runs today, see the [README](../README.md).

## Authority and scope

All **38 pages** of the four supplied v1.0 documents were reviewed. Page references are physical PDF page numbers, including continuation pages. The fingerprints identify the reviewed copies without redistributing them.

| Source                                          | Pages reviewed and authority                                                       | SHA-256                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `Business_Requirements_Document.pdf` (BRD)      | 1–6: precedence, scope, decision rights, Staff, semester journey, delivery         | `cd13afaa5e36e1ac1c4018c61baf144da868ed69cba6470c180f3b2ce32e80d2` |
| `Software_Requirements_Specification.pdf` (SRS) | 1–10: observable workflows, calculations, interface quality and acceptance         | `935e490a8f791de622682100e20ff0df092e45ceef41f37b7306d5d8c1a9e5a9` |
| `System_Design_Document.pdf` (SDD)              | 1–10: architecture, startup, dictionary, transactions, UI, fixtures and operations | `ce955dd8466a71a0b3b54af59f1490ed5270f47030b9ca877b572cfdf259fc47` |
| `API_Documentation.pdf` (API)                   | 1–12: transport, operation tables, payloads, errors, OpenAPI and verification      | `f9eb125ab192b34e842eb78cc74a895ef8b95a1492a17a27ed8425b39f4614c6` |

BRD p. 1 governs **who** may act, SRS governs **outcomes**, SDD governs **persistence**, API governs **transport**. Deny and record any discrepancy that could disclose data. Otherwise take the narrower interpretation and record it. Change affected contracts, schemas, handlers, tests and OpenAPI together.

Campus Atlas is editable demo branding for one responsive English application and one live database. Store dates, fee templates, policies, service categories, branding and other typed configuration as data. Keep role definitions, allowed capabilities, algorithms, approval boundaries and privacy rules in versioned code. Never execute settings. This is a local academic prototype, not institutional deployment approval.

**Excluded** (BRD p. 2): payroll/salary, transport, hostels, library circulation/clearance, streaming, hosted quizzes, thesis supervision, Qarz-e-Hasna, online transfers, gateways, bank integration and card storage. Recording a verified offline payment is not processing a payment.

### Baseline and release gates

BRD p. 2 and SRS pp. 1–10 use matching numbers, even though the calendar chapter precedes attendance. The last three scenarios are cross-cutting, not new requirements.

| BRD | SRS | Required tests | Invariant to demonstrate                                                                   |
| --- | --- | -------------- | ------------------------------------------------------------------------------------------ |
| B01 | F01 | T01, T12       | One identity, correct portal, immediate suspension and grant revocation.                   |
| B02 | F02 | T02            | Data-driven academic structure, refreshed selectors, referenced course protected.          |
| B03 | F03 | T03            | Opening inclusive, closing exclusive; one winner for one seat.                             |
| B04 | F04 | T04            | Complete saved sheets only; alert once on crossing, clear on recovery.                     |
| B05 | F05 | T05            | Consistent class and exam times; failed replacement preserves the previous calendar.       |
| B06 | F06 | T06, T13       | Decimal marks and published snapshots only; deny unauthorized entry and peer reads.        |
| B07 | F07 | T07, T13       | Reconcile split charges, retries, reversal and print; no Teacher finance or Staff issue.   |
| B08 | F08 | T08, T12       | Decisions apply once, notes stay private and out-of-scope assignments return to Admin.     |
| B09 | F09 | T09            | One submission; suppress four, release means only after close and minimum.                 |
| B10 | F10 | T10            | Targeted, deduplicated delivery and authorized reports; repeated reads are safe.           |
| B11 | F11 | T11, T14       | Repeated bootstrap preserves edits; both themes, keyboard, print, performance and restore. |

## Runtime and dependency direction

**Browser -> Server Pages -> Route Handlers -> Domain Services -> Persistence -> Outbox Worker**

This is the logical flow (SDD p. 1), not a requirement to make internal HTTP calls or import the worker into a repository. Server pages and handlers are entry points to the **same** authorized services. Persistence hands committed events to the worker through the outbox, not an in-process callback.

| Boundary        | Contract                                                                                                                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser         | React, Tailwind CSS, typed same-origin fetch, TanStack Query for interactive server state, React Hook Form and shared strict Zod validators. Never ship DB models, secrets or authorization decisions.                                                                                          |
| Server Pages    | One Next.js App Router app. Resolve viewer before rendering, call services for initial data, serialize safe DTOs only. One shell with role-specific navigation in `src/app/(portal)/`.                                                                                                          |
| Route Handlers  | `src/app/api/v1/**/route.ts` in the **Node.js runtime**, not Edge. Parse transport, authenticate, check capability, validate DTO, call service and project a safe response. No direct database access.                                                                                          |
| Domain Services | `src/modules/<domain>/{schema,policy,service,repo,dto}.ts`. Recheck current scope, references, ownership, lifecycle and transitions. Use pure calculation helpers; coordinate short transactions, audit and outbox writes.                                                                      |
| Persistence     | Reuse the server-only Mongoose connection. Strict schemas, **explicit collection names** (no pluralization), scoped repositories and named indexes. Set `autoIndex: false` in production; migrations own index changes. Use a transaction-capable MongoDB replica set `rs0` via Docker Compose. |
| Outbox Worker   | Separate Node process in `src/workers/`. Claim committed jobs with a lease, deliver idempotently, retry and expose sanitized health. No direct browser access.                                                                                                                                  |

Use supported Node LTS, mutually compatible stable versions pinned exactly and `package-lock.json`. TypeScript is strict everywhere: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `@/*` → `src/*`. Shared infrastructure lives in `src/lib/{db,auth,decimal,time,print,http}`. UI primitives and the portal shell live in `src/components/{ui,portal}`. No parallel backend or second store of truth.

## Identity and authority

BRD pp. 3–4, SRS p. 1, API pp. 1–2, 9 and SDD pp. 7, 10:

- One active, immutable role per account. A different role needs a separate account. No self-registration, role picker or trusted client role. Sign in with normalized email or roll/employee ID plus password. Bcrypt cost **12**. Rate-limit by IP and normalized login; identical 401 for unknown, wrong or disabled accounts.
- Admin provisions temporary access. Require first-login password change before records. Users can change their own password and theme. Invalidate other sessions on password change. Admin can reset access and revoke sessions. Deactivate, never delete history. Never disable the last active Admin or leave an active teaching assignment unstaffed.
- Suspension is immediate. Check active status, session expiry and `authVersion` on every protected request, independent of TTL cleanup. On permission change increment `authVersion`, revoke sessions and requeue incompatible open work to Admin atomically. Check live grants again in services.
- Scope at query construction **and** projection, including counts, autocomplete, direct IDs, dashboards, exports and links. Never fetch broadly then filter in the browser. No full directory outside Admin. Deep links return only to authorized pages. Clear private caches on logout, 401, expiry or access loss.

| Role → landing         | May act                                                                                                                                                                                                  | Hard limits                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN` → `/admin`     | People, one-department Staff grants, catalog, policies, terms, windows, publish schedules, issue/void invoices, approve splits, post/reverse receipts, decide cases, publish notices, reports and audit. | Attendance reports and published grades only. May reopen with reason, never enter marks or attendance. QA aggregates only. |
| `TEACHER` → `/teacher` | Assigned sections, rosters, meetings, attendance, assessment plans, marks, publication, teaching calendar, section notices and permitted feedback summaries.                                             | Only the assigned Teacher writes raw academic records. No fees, cases, grants or unrelated sections.                       |
| `STUDENT` → `/student` | Eligible enrollment, own timetable, attendance, published results, invoices/print, services, QA submission and addressed messages.                                                                       | No peer access, direct withdrawal or direct official-record editing.                                                       |
| `STAFF` → `/staff`     | Profile, dashboard and addressed messages by default. Only granted, departmental desk work thereafter.                                                                                                   | No attendance, marks, QA, bulk export, granting, issuing, installment approval, reversal, publication or final decision.   |

### Six additive Staff grants, never another role

One matching department, zero or more of **only** these grants. Preview effective tools before saving. Admin replaces the set with an audit reason and a matching version; return the requeue count. With no grants, explain how to contact Admin.

| Grant            | Permitted projection/action and handoff                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry.read`  | Search departmental students by name or roll; minimal identity, program, term and registrations. No private contacts, edits, attendance, marks or finance. |
| `calendar.draft` | Draft weekly classes/exams for departmental offerings; see own department drafts and published entries. Admin resolves conflicts and publishes.            |
| `finance.draft`  | Prepare a proposal from an approved, scoped template and see own drafts. Only Admin edits for issue and approves the plan.                                 |
| `finance.post`   | Find issued departmental vouchers, record verified offline payments and print receipts. Never edit, erase or reverse a posting.                            |
| `cases.triage`   | Claim eligible ordinary cases, classify, privately note and forward. Complaints require explicit Admin assignment.                                         |
| `notices.draft`  | Draft department notices. Admin reviews and publishes.                                                                                                     |

## HTTP and validation contract

API pp. 1–2, 4–12. Base `/api/v1`; HTTPS outside localhost. JSON UTF-8 except document/export formats and health as specified. Statuses uppercase in business DTOs. ObjectId references are 24 hexadecimal characters unless explicitly excepted. Local dates are `YYYY-MM-DD`, instants ISO 8601 UTC. Decimal scores are strings; PKR values are integer minor units.

| Control           | Rule                                                                                                                                                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ums_session`     | Opaque random cookie only. Store only its hash server-side. HttpOnly, Secure in production, SameSite=Lax, Path=/, bounded expiry. Never return its value in JSON.                                                                                                                                              |
| `X-CSRF-Token`    | Synchronizer token and same-origin `Origin` check against `APP_ORIGIN` on POST, PUT, PATCH and DELETE, even on retries. Expose the token through session/refresh endpoints; keep it in browser memory only.                                                                                                    |
| `Idempotency-Key` | Client UUID mandatory for enrollment, attendance save, result publication, invoice issue, receipt post/reversal and case decision. Scope by actor + route + key. Hash normalized input. Same body replays the original safe response, changed body → 409 `IDEMPOTENCY_KEY_REUSED`. Never cache auth responses. |
| `If-Match`        | Optional version on ordinary editable single-record PATCH. Required on schedule replacement and attendance correction. Grant replacement requires equivalent version; release requires version. Missing precondition → 428; stale → 412 `STALE_VERSION` with safe version/refetch hint. Never silently merge.  |
| `X-Request-Id`    | Accept a valid opaque ID of at most 64 characters or generate one on the server. Echo in the response header and body. Liveness accepts visible ASCII without spaces and otherwise generates a UUID.                                                                                                           |

After cookie and active-user checks, validate CSRF on mutations, derive current capability/department, then validate route IDs, query and body **before** domain access. Strict Zod objects reject unknown fields with **422**; no silent stripping, direct Mongo binding or client-controlled derived fields. Never log secrets, private bodies or raw driver errors.

- Single success: `{data,meta:{requestId}}`; list: `{data,meta:{requestId,page,pageSize,total}}`. One-based pages, default 25, maximum 100. Allowlist sort/filter fields; stable `_id` tiebreaker. Convert inclusive campus date filters to UTC consistently.
- Failure: `{error:{code,message,fields?,requestId}}`. Provide safe field remediation, not private existence, session identifiers, stack traces or DB details. 400 malformed JSON/query, 401 unauthenticated, 403 forbidden, 404 missing/concealed, 409 business conflict, 412 stale, 413 oversized synchronous export, 422 validation, 428 missing precondition, 429 rate limit (`Retry-After`), 500 internal, 503 unavailable. Return 200 read/update, 201 create, 202 accepted where specified, 204 empty/logout with no body.
- Preserve stable codes: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `CONFLICT`, `PRECONDITION_REQUIRED`, `STALE_VERSION`, `WINDOW_CLOSED`, `CAPACITY_REACHED`, `SCHEDULE_CONFLICT`, `TERM_LOCKED`, `DUPLICATE`, `RATE_LIMITED`, `INTERNAL_ERROR`, `INCOMPLETE_MARKS`, `IDEMPOTENCY_KEY_REUSED`.
- `GET /api/v1/health` is the Step 01 public, uncached process probe: `{data:{status:"ok",service:"campus-atlas"},meta:{requestId}}`. No credentials, connection details or readiness claims. Database, migrations and worker heartbeat are separate readiness concerns.

## MongoDB dictionary · 35 collections

SDD pp. 3–6. These case-sensitive names are exhaustive. No feature, background job or report may introduce an implicit collection. Normal documents have ObjectId `_id`, UTC `createdAt`/`updatedAt` and integer `version` starting at 1. `Id` denotes an ObjectId reference unless a business identifier. `qaAnswers` is the ID/timestamp exception. **U** = unique, **I** = query index, **+** = compound keys in order. Name indexes from the collection and keys. Validate role, reference, lifecycle and department consistency within transactions.

### Core · SDD p. 3

| #   | Collection    | Keys and primary invariants                                                                                                                                                                                                                                |
| --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | `users`       | U `email`, U `rollOrEmpId`; I `departmentId+role+status`. Lowercase email; string business ID, password hash, immutable role, status, `mustChangePassword`, `theme`, `authVersion`. Student needs program and semester. No stored GPA or dashboard totals. |
| 02  | `staffGrants` | U `staffId`. One matching `departmentId`, explicit grant array, `grantedBy` and reason. Staff only.                                                                                                                                                        |
| 03  | `sessions`    | U `tokenHash`; I `userId`; TTL `expiresAt`. Persist `authVersion`, `lastSeenAt`; enforce expiry before cleanup. No clear token.                                                                                                                            |
| 04  | `departments` | U `code`; name and status. Uppercase business codes before validation. Archive, do not cascade.                                                                                                                                                            |
| 05  | `programs`    | U `code`; I `departmentId+status`. Department, name, total semesters and status constrain student and offering.                                                                                                                                            |
| 06  | `rooms`       | U `code`. Building, capacity, status; capacity must cover the published offering.                                                                                                                                                                          |
| 07  | `courses`     | U `code`; I `departmentId+status`. Single definition with title, department and integer `creditHours` 1–12. Preserve referenced courses.                                                                                                                   |
| 08  | `settings`    | U `key`. Typed values only for `branding`, `timezone`, `serviceCategories`, `contact`; record `changedBy`.                                                                                                                                                 |
| 09  | `policies`    | U `code+revision`. Threshold, credit cap, grade bands (`min`, `letter`, `points`) and QA minimum. Immutable once bound to active term.                                                                                                                     |
| 10  | `terms`       | U `code`; partial U `status` where active. Start ≤ end, one active term; freeze `timezone` and `policyId` on activation.                                                                                                                                   |

### Teaching · SDD p. 4

| #   | Collection    | Keys and primary invariants                                                                                                                                                                              |
| --- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11  | `offerings`   | U `termId+courseId+programId+section`; I `teacherId+termId`. Department and semester valid, active Teacher, frozen credits. `occupied` equals active enrollment count and cannot exceed capacity.        |
| 12  | `windows`     | U `termId+programId`. UTC `opensAt < closesAt`; closes no later than local term end.                                                                                                                     |
| 13  | `enrollments` | U `studentId+termId+courseId` even after withdrawal; I `offeringId+status`, I `studentId+termId`. `enrolledAt` and optional `withdrawnAt` define eligibility.                                            |
| 14  | `slots`       | I `termId+status+roomId`, I `offeringId+status`. Room, kind, local minute bounds, weekday **or** date, effective range, author and optional `replacesId`. Preserve history.                              |
| 15  | `meetings`    | U `slotId+date`; I `offeringId+date`. One published occurrence; assigned Teacher, submission time and correction reason.                                                                                 |
| 16  | `attendance`  | U `meetingId+enrollmentId`; I `enrollmentId+status`. Exactly one `PRESENT` or `ABSENT` per eligible student on a committed sheet.                                                                        |
| 17  | `plans`       | U `offeringId`. Keyed items with group, name, maximum and weight. Structure locks on first score; track status, `publicationNo` and reopen reason.                                                       |
| 18  | `marks`       | U `enrollmentId+itemKey`; I `offeringId+itemKey`. Bounded decimal `score`, `markedBy`; missing is not zero. Assigned Teacher only.                                                                       |
| 19  | `results`     | U `enrollmentId+publicationNo`; partial U `enrollmentId` where current; I `studentId+termId+current`. Published items/scores, total, letter, points, credits, policy and publication time are snapshots. |

### Finance, services and feedback · SDD p. 5

| #   | Collection        | Keys and primary invariants                                                                                                                                                                                                                       |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 20  | `feeTemplates`    | U `programId+termId+revision`. Labeled positive `amountMinor` lines. Latest revision applies only to new drafts.                                                                                                                                  |
| 21  | `invoices`        | Partial U `voucherNo` when string; partial U `studentId+termId` where live; I `departmentId+state`. `live` for draft/issued, false on void/discard. Snapshot issue data, lines, total, dated installments, issuer and number. Retain void reason. |
| 22  | `receipts`        | U `reference`, U `invoiceId+sequence`. Positive `amountMinor`, `paidOn`, poster and posting order. Reverse once with actor/time/reason; never delete or reuse the reference.                                                                      |
| 23  | `cases`           | U `caseNo`; I `assigneeId+status`, I `studentId+createdAt`. Student and department, type/category, subject, details, conditional enrollment or proposed changes, assignment, decision actor/time.                                                 |
| 24  | `caseEvents`      | I `caseId+createdAt`. Append-only actor, stage, visibility and text. Public timeline is a separate projection.                                                                                                                                    |
| 25  | `qaForms`         | U `offeringId`. Dated window, keyed questions, `minimum` ≥ 5. Freeze questions on first submission.                                                                                                                                               |
| 26  | `qaParticipation` | U `formId+studentId`. Marker visible only to the eligibility service; **no answer reference**.                                                                                                                                                    |
| 27  | `qaAnswers`       | I `formId`. Randomized UUID `_id` instead of ObjectId. Only form and keyed ratings as payload. **No individual timestamps**, `createdAt`, `updatedAt`, actor, student, participation or other linking ID. Never log a linking key or answer body. |

### Platform · SDD p. 6

| #   | Collection      | Keys and primary invariants                                                                                                                                                 |
| --- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 28  | `announcements` | I `status+publishedAt`, I `audience+targetId`. Authored title/body, audience, optional target/role and expiry. Only active permitted notices appear.                        |
| 29  | `notifications` | U `userId+eventKey`; I `userId+readAt+createdAt`. Per-user safe title, resource link and nullable read state. Recheck access before display.                                |
| 30  | `outbox`        | U `eventKey`; I `state+nextRunAt`. Kind, resource, deduplicated recipients, state, attempts, due time, lease and safe last error code. Enqueue in the business transaction. |
| 31  | `audit`         | I `entity+entityId+createdAt`, I `actorId+createdAt`. Append-only actor when applicable, action, entity, string request ID, reason and sanitized diff. Admin read only.     |
| 32  | `idempotency`   | U `actorId+route+key`; TTL `expiresAt`. Normalized body hash, result ID, response code and safe response only. No auth responses.                                           |
| 33  | `counters`      | U `namespace`. Atomic increments for case and voucher numbers; never reuse a number.                                                                                        |
| 34  | `locks`         | U `key`. Owner, lease expiry and `serial` for migration leases and term coordination. Only expired leases are reclaimable.                                                  |
| 35  | `migrations`    | U `versionCode`. Checksum and `appliedAt` only after verification; no automatic downgrade or changed history.                                                               |

## Transaction and business rules

SDD p. 7 applies to every multi-document write. Keep replica-set transactions short. Commit domain state, audit, idempotency and outbox records together as applicable. Render PDFs, deliver messages and do network work **after** commit. Bound transient retries with backoff. Check the idempotency record on uncertain commit before replay; return a retriable conflict after bounded contention. A timeout is not proof of failure.

### Structure, registration and calendars · SRS pp. 2–3

1. Admin sets up departments, programs, rooms, courses and policy before term, offerings and windows. Count dependencies before archive. Explicitly advance semester; deny student program/semester changes during active registration. Term **draft → active → closed**. Activation locks policy and zone; historical reads survive closure. Close only after all nonempty published sections have results and no withdrawal is pending. Lock academics, not finance or services.
2. Publish only with matching program/course department, valid semester, active assigned Teacher, positive capacity and a scheduled class. Freeze credits; never reduce capacity below roster. Display open/upcoming/closed windows, class and exam times, Teacher, credits, seats and safe blocking reasons. Registration can precede teaching after activation.
3. **First** increment the term coordination row in `locks` inside the transaction. Share it across enrollment, withdrawal, window changes, schedule publication, attendance, result release and closure. Re-read active student, matching program/semester, active term, published offering, `opensAt ≤ now < closesAt`, remaining seats, inclusive credit cap (default **18**), attempts and all calendar conflicts. Conditional `occupied < capacity` increment, insert enrollment, audit and enqueue or roll back all. Refresh roster, credits, timetable and confirmations. `db:verify` reconciles occupancy against active enrollments.
4. Only an approved withdrawal case releases a seat. Keep earlier attendance; exclude later meetings and the withdrawn attempt from GPA. Never auto-adjust fees. No duplicate course across sections or rejoining a withdrawal that term. Repeats in later terms are valid.
5. Campus default **Asia/Karachi**. `CLASS` uses ISO weekday (Monday = 1); `MIDTERM`/`FINAL` use a single in-term date. Enforce a strict union, no duplicate exam kind per offering. Derive Teacher from offering. Local 00:00–23:59, end after start, never overnight. Expand effective weekly occurrences over inclusive term dates and compare on the same local date.
6. Conflict iff `startA < endB && startB < endA` for shared room, Teacher, offering or enrolled student, including exams against classes. Adjacent 09:00–10:00 and 10:00–11:00 pass; 09:55 conflicts. Admin publishes one revision atomically. Exclude only its replaced entry and recheck every enrolled schedule. Never move saved attendance or rewrite historical occurrences. No cancellation of the last future class while teaching remains without replacement. On failure keep the draft editable and previous version live; expose safe time/type, not unrelated rosters. Notify only affected users.

### Attendance · SRS p. 4, API p. 5

- Only assigned Teacher, published slot, in-term date and start not in the future. Use the enrollment interval at meeting start. Begin unmarked; explicit mark-all or individual marks, counts and confirmation. Save the entire eligible roster exactly once or nothing. Reject blanks, omissions, duplicate, foreign and ineligible rows. Two slots on a date count separately; pre-registration meetings never count.
- Lock term, verify version, read prior ratios, bulk upsert entries and compare new ratios. Corrections need a reason and current version; audit previous values, actor and time. Closed terms are locked.
- Use **committed entries**, not timetable slots. `100 × present / (present + absent)`, two decimals for display. Zero denominator → **Not recorded**, no percentage, average contribution or warning. Compare the unrounded ratio strictly **below** the term threshold (default **75%**). `3/4 = 75.00%` OK; `3/5 = 60.00%` one Short attendance notification; correction `4/5 = 80.00%` clears it. A later crossing may notify again. Three absences in ten = 70.00%. Reloads/retries never create absences or duplicate alerts.
- Student sees own course counts and history; Teacher sees assigned history, missing sheets and at-risk roster. Admin reports by date/offering only. No Staff views, counts or exports.

### Marks, publication and GPA · SRS p. 5, API pp. 5–6

- Require Quiz, Assignment, Midterm and Final groups, distinct names, positive maxima and positive item weights totaling **exactly 100%**. A group may have multiple items. Lock structure on first score. Accept explicit zero through maximum inclusive. Reject nonfinite values, unknown keys and non-roster rows. Missing ≠ zero.
- Decimal arithmetic, **not binary floating point**: decimal strings at the boundary, Decimal128 for weighted values. `total = Σ(earned ÷ maximum × item weight)`. Compare without rounding; choose the highest met policy minimum. Display totals and averages half-up to two decimals. Version scales for future terms only.

| Minimum % | 85   | 80   | 75   | 71   | 68   | 64   | 60   | 50   | 0    |
| --------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| Grade     | A    | A−   | B+   | B    | B−   | C+   | C    | D    | F    |
| Points    | 4.00 | 3.70 | 3.30 | 3.00 | 2.70 | 2.30 | 2.00 | 1.00 | 0.00 |

- Only the assigned Teacher can see draft marks and totals or publish. All active cells required (409 `INCOMPLETE_MARKS`, safe count to that Teacher). Under version guard switch old current flags off, insert all new snapshots including scores, maxima, weights, credits, policy and revision, and update plan together. Admin may reopen with reason **before closure**. Old publication stays visible until Teacher republishes. Notify each release, never preview raw scores.
- `GPA = Σ(points × credits) ÷ Σ credits` over current published attempts in term. CGPA uses the same computation over **all** applicable terms, never an average of term GPAs. Include failures and repeats. Exclude withdrawals and unreleased results; replace, do not duplicate revisions. Incomplete term = provisional; no credits → “—”.
- Check: `8/10×10 + 18/20×20 + 21/30×30 + 32/40×40 = 79` → **B+ / 3.30**. Three credits at 3.30 plus two at 4.00 → `17.90/5 = 3.58` GPA. Prior three at 3.00 → `26.90/8 = 3.36` displayed CGPA.

### Finance · SRS p. 6, API pp. 7–8, 11

- Use safe integer **PKR paisa** everywhere (PKR 50,000.00 = 5,000,000). Admin versions program/term fee templates. Draft from template; Admin reviews, edits and issues one live invoice per student/term. Positive amounts, one due date or approved split with strictly increasing dates and exact sum equality. Snapshot student, program, term, issuer, lines, schedule, issue date and unique voucher. Immutable after issue. Admin may void only unpaid or fully reversed invoices with reason; retain the number and create a replacement.
- Guard issued state and increment invoice version, recompute ledger and insert a unique receipt reference with next sequence. Verified offline only, positive amount, `paidOn` no later than campus today, no overpayment. Duplicate reference/overpayment → 409 without mutation. Reverse once, Admin with reason, retain original and notify owner. Reallocate unreversed receipts in posting order to earliest outstanding installments first.
- `net = Σ unreversed receipts`, `balance = total − net`. Separate lifecycle `DRAFT/ISSUED/VOID` from `UNPAID` (zero net), `PARTIAL` (between) and `PAID` (zero balance). No voucher/payment status on draft. `overdue` is independent: local today **after** due date and positive installment balance. All totals, lists, reports and print derive from that ledger, never a client patch.
- PKR 20,000 + 30,000: first 25,000 settles installment one and leaves 25,000; retry changes nothing. Next 25,000 pays all. Reverse the first → Partial, 25,000 due. White A4 challan shows institution, student, term, voucher, lines, installments, paid, balance, issue/due dates and Paid when settled. Print separate receipts with reference, date and reversal state.

### Cases and QA · SRS p. 7, API pp. 7, 9

- Require subject and details for withdrawal, correction, general request or complaint. Withdrawal references an active owned enrollment before first publication, with at most one pending case. Correction may propose phone or postal address only. New → pending with number and timestamp. Departmental claim/assignment → review; only Admin assigns complaints. Assigned Staff forwards an internal note to Admin without editing official data.
- Only Admin decides open cases with mandatory **public** remarks. Conditional on open status, revalidate the target and commit decision, eligible change, public event, audit and notification once. Lock term first for withdrawal. General/complaint approval records resolution only. Terminal timeline read-only. Internal notes never enter student responses, notifications or exports.
- Admin opens one dated QA form per offering. Enrolled students only during the active window. Default 1–5 clarity, organization and support ratings; no identifying comments. Freeze on first response. In one transaction write the unique participation marker and a separate unlinked answer. Give only confirmation. Do not log answer bodies, identifiers that join writes, or individual submission times.
- After close, only Admin and the assigned Teacher see counts and per-question means if the form minimum (at least **five**) is met. Otherwise show **Insufficient responses**, not an exact count. No raw answers, respondent lists, times, subgroup filters or Staff access. Confidentiality depends on restricted trusted operators; it is not cryptographic anonymity.

### Communications, reporting and background work · SRS p. 8, SDD p. 7, API pp. 9–10

- Admin targets active users, role, department or offering. Teacher publishes only to assigned offerings. Staff drafts for its department only. Resolve and deduplicate recipients at publication. Later enrollees see still-active section notices without inbox backfill. Remove expired/withdrawn notices and inaccessible links.
- Registration/withdrawal → student history and Teacher roster. Schedule changes → affected Teacher and students. Attendance crossing, results and ledger changes → owner. Service events → public owner timeline and authorized queue. Newest-first inbox, unread count, mark one/all read idempotently, refresh on focus and at most every 15 seconds while visible.
- Atomically claim a due outbox job for **30 seconds**. Upsert by `userId+eventKey`, then mark complete. Retry at **1, 5, 30, 120, 600 seconds**, then dead-letter. Log safe failure codes, monitor heartbeat and provide an operator requeue command with the worker implementation.
- Admin reports: active people by role/department, registrations by term/section, at-risk roster, published GPA by program, invoiced/collected/outstanding, open case age and thresholded QA. Teacher exports assigned rosters and attendance only. **No Staff bulk export.** Cards and CSV use identical authorized filters, not just the current page. Include generated time, filters and units. Neutralize leading `=`, `+`, `-`, `@`, tab or carriage return in untrusted text cells. Cap synchronous exports or defer. Exclude passwords, private notes and individual QA data.

## Campus Atlas interface contract

SDD pp. 8–9 and SRS pp. 1, 9. Calm academic visual hierarchy: navy navigation, teal actions, restrained borders, no decorative gradients, generic hero banners or crowded charts. Use CSS variables on `html[data-theme]`.

| Token      | Light     | Dark      | Use             |
| ---------- | --------- | --------- | --------------- |
| `canvas`   | `#F4F7FB` | `#0B1220` | Page background |
| `surface`  | `#FFFFFF` | `#142033` | Cards/dialogs   |
| `ink`      | `#142B46` | `#F1F5F9` | Main text       |
| `muted`    | `#475569` | `#B6C4D6` | Labels/hints    |
| `action`   | `#006B63` | `#5EEAD4` | Primary fill    |
| `onAction` | `#FFFFFF` | `#082F2A` | Button text     |
| `danger`   | `#B42318` | `#FDA29B` | Errors/alerts   |
| `line`     | `#D7E1EA` | `#35465E` | Decoration only |

- System, Light, Dark: resolve explicit server-readable preference cookie before hydration, then system fallback. Sync authenticated preference to `users.theme`; listen for OS changes only in System. Bundled Inter or system sans, tabular numbers; body 16/24, tables 14/20, headings 28/36. 4 px grid, 12 px radii, 1 px borders, 64 px top bar, 248 px desktop rail, 1440 px main cap.
- ≥1200 px: 12 columns, 24 px gutters, four KPI cards. 768–1199 px: collapsible rail and two cards. Below 768 px: drawer, single column, agenda and stacked forms. Test 360, 768 and 1440 px. No page-level horizontal scroll. Labeled internal scrolling and sticky identifiers for dense mark sheets. Desktop week grid, mobile date groups and printable Midterm/Final datesheet; never require drag-and-drop.
- WCAG 2.2 AA target, normal text contrast ≥4.5:1, keyboard navigation, skip link, two-tone visible focus, labeled fields, ≥44 px targets, icon **and** text for statuses, text equivalents for charts, return focus after dialogs. White print in either theme, repeat table headers, hide controls/navigation, remove shadows and bundle PDF fonts. No external image/font dependencies.
- Filter a typed route registry by server capabilities. Shared profile, relevant term selector, theme, inbox and sign-out. Admin: live counts, trends, pending approvals oldest first. Teacher: today, incomplete sheets, publication progress. Student: next class, credits, dated risk evidence, published GPA, balance, agenda. Staff: department, grants, queues by age and next permitted action, “Awaiting Admin” after handoff.
- Lists provide breadcrumbs, scoped filters, counts, sorting, clear/reset and accessible paging. Search after 300 ms idle. Keep only non-private filters/page/sort in URLs. Records have status, related history and explicit actions. Show projected balance before posting. Separate private notes from public remarks visually and in transport. Live options and totals only. Key query cache by user, role, term and filters; invalidate all dependent data on success.
- Loading skeleton, actionable empty, retryable error, forbidden and populated states. Preserve safe inputs, show field errors and summary, warn on unsaved/stale changes, confirm publication/suspension/reversal/rejection and disable pending submissions. Success changes durable displayed data; no toast-only confirmation or inert controls.

## Startup, recovery and evidence

SDD pp. 2, 10, BRD pp. 5–6, SRS pp. 9–10 and API p. 12 describe the **delivery target**, not database behavior of this scaffold.

1. `docker compose up --build` must ultimately start private MongoDB with a named volume, no published DB port by default, and one-shot init. Wait for connectivity, initiate `rs0` only if uninitialized, use the same Compose hostname throughout, wait for writable primary. Non-container alternative: `npm ci` and an existing transaction-capable URI.
2. Validate environment. Demo fixtures only in local/test. Generate missing local demo secrets once in a private persistent volume. Production: demo off, external secrets, separate migration identity, initial Admin email on empty DB, private one-time access, no default password. Never expose URI, credentials or personal details in diagnostics.
3. One bootstrap container after election. Atomically lease migration, reclaim only expired leases. Create missing collections from registry, apply ordered migrations, validators and named indexes; compare definitions before recording verified checksum/version/time. Resume safely. Stop on duplicates, incompatible schema or changed historical checksum with remediation. Never auto-drop data/unknown indexes or downgrade.
4. Seed typed policy defaults and initial Admin once, then synthetic demo data through services using insert-only stable keys. Release lease. Start web and worker only after successful bootstrap. Check DB, migrations and heartbeat readiness. Report URL and private access instructions. Restart twice after a name edit; preserve IDs, indexes, counts, balances and the edit. No manual collection creation or reset during startup.
5. Demo graph: two departments/programs, three rooms, closed prior and active first-boot-anchored terms, one Admin, two Teachers, two differently scoped Staff, twelve students. Fictional names and `example.test` only. Four current offerings, prior results, open/closed windows, last seat, two weekly slots, exams, draft and prior meetings. Include 3/4 and 3/5 attendance, worked grades, unpaid/partial/paid invoices, pending case and closed five-response QA.
6. Back up before migration. Restore into an isolated database, run `db:verify`, compare roster and ledger totals and document rollback. Disposable test DB only for destructive/load fixtures. Structured logs: event code, duration, request ID and outcome, no cookies, passwords, QA responses or personal details.
7. Measure local warm p95 with 1,000 students, 80 offerings, 50,000 attendance rows and 10 concurrent users: lists ≤600 ms, dashboard APIs ≤1 s. Report hardware, warm-up, fixture size, samples and measured values separately. Large CSV/PDF jobs excluded. These are targets, not measured results.

Release order: W1 foundations, identity and dashboards → W2 catalog, grants, publishing and enrollment → W3 attendance, grades and finance → W4 services, feedback, messaging, reports, print, accessibility and manuals. Replay the full semester through the interface, not a DB console. Preserve actual commands, versions, fixtures, expected/actual outcomes, evidence paths and known defects. Validate OpenAPI 3.1 against implemented handlers, keep Postman secret-free, and include both-theme screenshots, role guides, diagrams and final report. All required tests pass or the owner explicitly accepts a documented non-critical exception. Privacy and ledger failures always block release.

## Recorded conflicts and narrower decisions

| Evidence                                                                                                                       | Decision                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API p. 6 mentions Admin draft responses; BRD p. 3 and SRS p. 5 restrict grades.                                                | Deny Admin raw/draft marks and totals. Plan structure/lock metadata, published results and reasoned reopen only.                                               |
| API p. 9 draft route uses a singular grant spelling; its grant payload and BRD p. 4 use the plural.                            | `notices.draft` only. Reject aliases, unknown grants and Admin-only capabilities.                                                                              |
| API p. 2 permits allowed contact edits on `PATCH /me`; BRD p. 3 and SRS pp. 1, 7 require official student corrections by case. | Students may change theme there, not official contacts. Use a correction case for phone/address.                                                               |
| API pp. 7, 9 use broad finance/report/CSV audience labels; BRD pp. 3–4 and SRS p. 8 impose tighter limits.                     | Scope desk projections to the precise grant and department. No general ledger browsing, Staff bulk export or Teacher export beyond assigned roster/attendance. |
| API pp. 1–2 require CSRF on mutations but list public login and authenticated refresh.                                         | Public does not waive origin/CSRF checks. Specify the pre-login token exchange before enabling credential submission; do not weaken the mutation rule.         |
| API pp. 5, 11 use 202 for the marks example and for asynchronous exports respectively.                                         | Preserve the operation-specific draft acknowledgement; never treat it as publication. Poll only an actual job resource.                                        |
| API tables do not name every BRD/SRS workflow.                                                                                 | Keep unlisted operations explicit in the matrix. No implied entitlement, invented live route or fallback to direct persistence.                                |
