# Campus Atlas

Four-role University Management System

Campus Atlas is a semester project for one shared university record and four distinct workspaces: Admin, Teacher, Student and Staff. The target workflows cover academic setup, enrollment, calendars, attendance, results, offline fee reconciliation, services, course feedback and communications.

Campus Atlas includes authenticated role workspaces, database bootstrap, demo fixtures and an outbox worker. `GET /api/v1/health` is a process probe; it does not establish database or worker readiness.

## Start locally

Prerequisites: Git, a supported Node.js LTS version and npm. The reference environment is Node **22.22.3** (see `.nvmrc`) with npm **10.9.8**. With nvm, run `nvm install` from the repository root. For authenticated workflows, configure a transaction-capable MongoDB replica set and bootstrap it as described below; Docker Compose provides one for local demos.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) or use the forwarded preview URL. Browser requests are relative to the same origin. The status page uses locally bundled Inter, the Campus Atlas tokens and the `Asia/Karachi` clock. The theme preference is a non-authentication cookie read before the first paint.

In a second terminal:

```sh
curl -i -H 'X-Request-Id: local-check-01' http://localhost:3000/api/v1/health
```

Expect HTTP 200, `Cache-Control: no-store`, `X-Request-Id: local-check-01` and exactly:

```json
{
  "data": { "status": "ok", "service": "campus-atlas" },
  "meta": { "requestId": "local-check-01" }
}
```

The server generates a UUID if the ID is absent, invalid or longer than 64 characters. Unknown query parameters return 422 `VALIDATION_FAILED`. See [OpenAPI 3.1](docs/openapi.yaml) or import the [Postman collection](docs/postman/Campus-Atlas.postman_collection.json) and set `baseUrl` to your origin.

For a production-mode smoke run, first stop the dev server:

```sh
npm run build
npm start
```

This serves the production **build**, not a production-ready UMS deployment.

## Configuration

Copy `.env.example` to `.env.local` only if you need local overrides. Do not overwrite existing configuration. The template documents the server-side configuration and contains no real secrets. Never commit `.env`, `.env.local`, credentials, private fixtures or browser session files. Never expose server configuration via `NEXT_PUBLIC_`.

| Variable                | Purpose                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENV`               | Deployment context. Set explicitly for host processes; Compose defaults to `local`.                                                                   |
| `DEMO_MODE`             | Off by default. Synthetic fixtures may only be enabled in local/test.                                                                                 |
| `MONGODB_URI`           | Server-only transaction-capable MongoDB URI. The example uses the Compose DNS name `mongo` and replica set `rs0`, **not** a host-accessible database. |
| `APP_ORIGIN`            | Canonical origin for same-origin checks. Use the actual HTTPS origin outside localhost.                                                               |
| `SESSION_SECRET`        | High-entropy secret supplied privately at deployment. Intentionally blank.                                                                            |
| `BOOTSTRAP_ADMIN_EMAIL` | Required for first Admin provisioning on an empty production database. No password or default account in source.                                      |
| `LOG_LEVEL`             | Structured diagnostics without personal data, passwords, cookies or QA answers.                                                                       |
| `TZ`                    | Campus default `Asia/Karachi`. Preserve local dates separately from UTC instants.                                                                     |

## Architecture map

Read the [architecture contract](docs/ARCHITECTURE_CONTRACT.md) for the reviewed sources, authority conflicts, 35 collections, security, calculation examples and UI rules. The [traceability matrix](docs/TRACEABILITY_MATRIX.md) maps B01–B11 to F01–F11, T01–T14, all target modules and the supplied API operations. It distinguishes specified paths from transport gaps.

```text
Browser -> Server Pages -> Route Handlers -> Domain Services -> Persistence -> Outbox Worker
```

This describes responsibilities, not an internal HTTP round-trip. Pages and Node.js route handlers call the same authorized services. Only a scoped repository touches persistence; the worker consumes committed outbox records in a separate process.

| Location                                          | Responsibility                                                                                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                                        | App Router entry, status page, global Tailwind tokens and server-readable theme.                                                                                          |
| `src/app/(portal)/{admin,teacher,student,staff}/` | Role workspaces behind server authorization.                                                                                                                              |
| `src/app/api/v1/`                                 | Versioned Node.js handlers. `health/route.ts` is the public process probe.                                                                                                |
| `src/modules/<domain>/`                           | [16 domain boundaries](src/modules/README.md), each with `schema.ts`, `policy.ts`, `service.ts`, `repo.ts` and `dto.ts`. These implement domain behavior and persistence. |
| `src/components/{ui,portal}/`                     | Reusable accessible controls and shared portal shell.                                                                                                                     |
| `src/lib/{db,auth,decimal,time,print,http}/`      | [Collection names](src/lib/db/index.ts), [roles and grants](src/lib/auth/index.ts), calculation/time/print boundaries, request correlation and shared validation.         |
| `src/workers/`, `scripts/`                        | Outbox, migration, bootstrap, seed and verification entry points.                                                                                                         |
| `tests/{unit,api,e2e}/`                           | Vitest unit and in-process API checks; Playwright over a real Next.js server and Chromium.                                                                                |
| `docs/`                                           | Reference contracts, OpenAPI and Postman collection.                                                                                                                      |

The domain folders are `auth`, `users`, `staff`, `catalog`, `terms`, `calendar`, `enrollment`, `attendance`, `assessments`, `results`, `finance`, `cases`, `qa`, `communications`, `reports` and `audit`.

### Engineering rules

- Use the committed npm lockfile. Pin direct package versions exactly. TypeScript uses `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`; import `src/` through `@/`.
- Use React, Tailwind CSS, TanStack Query, React Hook Form and strict Zod input schemas. Project DTOs explicitly. Never trust a hidden control, client role or client-side validator for authorization.
- One role per account. Six additive Staff grants in one department. Check sessions, scope, version and transaction requirements at the appropriate server boundary. Never expose draft marks, private notes or individual feedback to an unauthorized reader.
- Keep MongoDB collections explicit, disable production runtime `autoIndex`, and migrate rather than resetting. Use integer PKR paisa and decimal grades; compare unrounded attendance against the term threshold.
- Update the affected contract, route inventory, OpenAPI, code and tests together. Do not publish a planned operation as implemented.

## Commands and verification

```sh
npm run typecheck
npm run lint
npm run build
npm test
npm run test:api
npm run format:check
```

`typecheck` generates Next route types before `tsc --noEmit`. ESLint runs type-aware rules, React Hooks and Next Core Web Vitals with zero allowed warnings. `npm run format` applies Prettier. Unit tests check the response envelope, request IDs and drift in the two reference files. API tests check the public operation against the parsed OpenAPI document and unknown-field rejection.

For the browser tests, install Chromium once. On Linux, use `npx playwright install --with-deps chromium` if system libraries are missing. An existing compatible browser may instead be selected via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.

```sh
npx playwright install chromium
npm run test:e2e
```

Playwright starts and stops an isolated replica set and dev server on port **3100**. After `npm run build`, set `ATLAS_BROWSER_PRODUCTION=1` to test the production server instead. Stop an existing `npm run dev` from the same checkout first. The suite covers the HTTP probe, live request-ID refresh, theme persistence and overflow at 360, 768 and 1440 px. Local traces and reports stay out of Git. These checks do not replace real-database acceptance, accessibility, load or recovery testing.

### Database and demo operations

`npm run db:bootstrap` migrates, seeds and verifies the database; `npm run db:migrate`, `npm run db:seed`, `npm run db:verify` and `npm run worker:start` are also available. These require a configured transaction-capable MongoDB replica set. Back up before migrating and never reset a live database.

For a fresh local demo, run `docker compose up --build`. Compose defaults to `APP_ENV=local` and `DEMO_MODE=true`, initializes `rs0`, bootstraps the database and starts web and worker. Open `/login`; demo accounts include `admin@example.test`, `teacher.ali@example.test`, `staff.registrar@example.test` and `student01@example.test`. On a fresh demo the default password is `Campus@2026` unless `DEMO_DEFAULT_PASSWORD` is configured. Existing passwords are not reset. Demo mode is rejected in production; never use demo credentials there.

The Mongo volume is project-scoped. Existing installations using the former global `campus_atlas_mongo_data` volume must explicitly migrate or restore their data into the new project-scoped volume after a verified backup; the old volume is not automatically removed or migrated.

## Troubleshooting

- **Dependency or engine errors:** use the Node version in `.nvmrc` and `npm ci`. Do not bypass peer checks or discard `package-lock.json`.
- **Dev port in use:** run `npm run dev -- --port 3001` and use that origin for the browser and health check. The Playwright port is separate.
- **Health returns 422:** remove query parameters. Send correlation IDs in the `X-Request-Id` header.
- **A DB command stops:** check the configured replica-set URI, credentials and bootstrap output; do not reset an existing database.
