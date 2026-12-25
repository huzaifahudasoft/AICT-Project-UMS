# Step 01 · Verification record

**2026-12-13 UTC · Four-role architecture scaffold**

This gate covers the checked-in references, toolchain, live health handler and public status page. It does not certify a database, operational worker, private workflows or any T01–T14 release scenario.

## Source comparison

The v1.0 PDFs are supplied inputs, not runtime dependencies. A one-time local PyMuPDF comparison verified the [four fingerprints](../ARCHITECTURE_CONTRACT.md#authority-and-scope), extracted the SDD collection column, BRD IDs and grants, SRS test edges, API method/path rows and SDD token table, and compared them with the two references. The repository checks in `tests/unit/contract.test.ts` rerun without the PDFs. The live OpenAPI file was also validated with `@apidevtools/swagger-parser` 13.1.0.

```text
v1.0 inputs: BRD 6 + SRS 10 + SDD 10 + API 12 = 38 pages; 4/4 SHA-256 fingerprints match.
SDD pp. 3-6: 35/35 exact collection names in each reference, no missing or duplicate entries.
BRD p. 2 / SRS pp. 1-10: 11/11 B-F pairs, 14/14 T IDs and 16/16 F-T links in each reference.
API pp. 2-10: 90/90 method/path pairs in the operation index, excluding the new health probe.
BRD p. 4 / SDD p. 8: 6/6 grants and 8/8 light/dark token pairs match the contract.
Scaffold: 4 portals, 16 domains x 5 typed files, shared folders and scripts present; 8/8 CSS token pairs match SDD.
Tooling: all 12 required scripts, exact direct versions in lockfile, 3 strict compiler flags, @/* alias and all 8 environment keys verified.
OpenAPI 3.1.0: Campus Atlas API, validated paths: /health
```

## Clean install and QA transcript

Captured on Linux x64, with Next telemetry disabled and Vitest colors off. Playwright used Chromium 158.0.8127.0 via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Browser binaries and traces are not committed. All commands below exited 0.

```text
$ node --version
v22.22.3
$ npm --version
10.9.8
$ npm ci --no-fund

added 266 packages, and audited 273 packages in 11s

found 0 vulnerabilities
$ npm run typecheck

> campus-atlas@0.1.0 typecheck
> next typegen && tsc --noEmit

Generating route types...
✓ Types generated successfully
$ npm run lint

> campus-atlas@0.1.0 lint
> eslint . --max-warnings=0

$ npm run build

> campus-atlas@0.1.0 build
> next build

▲ Next.js 16.5.1 (Turbopack)
✓ Running next.config.ts took 38ms

  Creating an optimized production build ...
✓ Compiled successfully in 3.8s
  Running TypeScript ...
  Finished TypeScript in 3.4s ...
  Collecting page data using 1 worker ...
  Generating static pages using 1 worker (0/5) ...
  Generating static pages using 1 worker (1/5)
  Generating static pages using 1 worker (2/5)
  Generating static pages using 1 worker (3/5)
✓ Generating static pages using 1 worker (5/5) in 146ms
  Finalizing page optimization ...

Route (app)
┌ ƒ /
├ ƒ /_not-found
├ ƒ /api/v1/health
└ ○ /icon.svg


○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand

$ npm test

> campus-atlas@0.1.0 test
> vitest run tests/unit


 RUN  v5.1.2 /home/user/AICT-Project-UMS

 ✓ tests/unit/contract.test.ts (3 tests) 6ms
 ✓ tests/unit/health.test.ts (5 tests) 25ms

 Test Files  2 passed (2)
      Tests  8 passed (8)
   Start at  14:44:17
   Duration  393ms (import 39%, transform 37%, tests 20%, worker 4%)

$ npm run test:api

> campus-atlas@0.1.0 test:api
> vitest run tests/api


 RUN  v5.1.2 /home/user/AICT-Project-UMS

 ✓ tests/api/health.test.ts (2 tests) 36ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  14:44:17
   Duration  311ms (import 48%, transform 30%, tests 20%, worker 2%)

$ npm run test:e2e

> campus-atlas@0.1.0 test:e2e
> playwright test


Running 3 tests using 1 worker

  ✓  1 tests/e2e/health.spec.ts:5:1 › Next.js serves the public probe over HTTP (49ms)
  ✓  2 tests/e2e/health.spec.ts:15:1 › the status page shows the live request ID and refreshes it (3.7s)
  ✓  3 tests/e2e/health.spec.ts:31:1 › theme preference survives reload without horizontal overflow (1.1s)

  3 passed (7.0s)
```
