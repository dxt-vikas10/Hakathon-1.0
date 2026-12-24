# SwapNexus AI — QA & Testing Report

**Repository:** `dxt-vikas10/Hakathon-1.0`  
**Source received:** `Hakathon-1.0-main.zip`  
**Test date:** 24 December 2026  
**Environment:** Node.js v22.16.0, npm 10.9.2, Python 3.13.5 (project documentation specifies Python 3.12)

## Executive summary

- Backend automated tests: **225 passed, 0 failed**.
- ML service automated tests: **9 passed, 0 failed**, after generating the synthetic dataset and training the model.
- Runtime smoke tests: ML health and metrics responded successfully; backend health responded successfully; unauthenticated protected API requests were rejected; authenticated login, network and service-status requests succeeded.
- Frontend automated tests/build: **not run**. `npm ci` did not complete in the available environment; offline installation confirmed that the required `xmlchars@2.2.0` package was not cached. Therefore Vitest/Vite/TypeScript executables were unavailable.
- No application source-code changes were made during this QA pass.

## Detailed results

### 1. Backend

Command: `cd backend && npm test`

**Result: PASS — 225 tests passed, 0 failed.**

Coverage includes API behavior and validation, authentication and session expiry, role permissions, CSRF/origin checks, SQLite-backed behavior, battery lifecycle, simulation clock/events, station behavior, optimizer constraints, paired benchmark behavior, decision intelligence, routing and unified intelligence.

### 2. Python ML service

Commands:

```bash
cd ml-service
python generate_data.py
python train.py
python -m unittest discover -s tests -v
```

**Result: PASS — 9 tests passed, 0 failed.**

The generator created 86,400 synthetic demand records across 10 stations. Training selected `Periodic Poisson (alpha 0.0001)` using chronological validation. The recorded holdout MAE was approximately 2.0309 swaps per 15-minute interval. This is synthetic-data evidence, not a real-world accuracy guarantee.

Note: the first ML test attempt failed because the model artifact had not yet been generated; after running the documented data-generation and training steps, all 9 tests passed.

### 3. Runtime smoke checks

Started the ML FastAPI service and Node backend locally using a temporary SQLite database.

| Check | Observed result |
|---|---|
| ML `/health` | HTTP 200; model loaded; 10 stations |
| ML `/metrics` | HTTP 200 |
| Backend `/health` | HTTP 200; SQLite connected; 10 stations |
| Anonymous `/network` | HTTP 401, as expected with authentication enabled |
| Anonymous `/forecast` | HTTP 401, as expected with authentication enabled |
| Operator login | HTTP 200 |
| Authenticated `/network` | HTTP 200 |
| Authenticated `/service-status` | HTTP 200; backend, SQLite and ML connected |

### 4. Frontend

**Status: BLOCKED — not executed.**

`npm ci` timed out in this environment. A subsequent offline install reported that `xmlchars@2.2.0` was not present in the local npm cache. Consequently, frontend Vitest tests, TypeScript type-check and Vite production build were not run. This is an environment/dependency-availability limitation, not evidence of a frontend code defect.

When npm registry access is available, run:

```bash
cd frontend
npm ci
npm test
npm run build
```

## Issues / risks / follow-up

1. **Frontend remains unverified.** Run the commands above in an environment with npm registry access; investigate any failing Vitest tests or build errors.
2. **Python version differs from documented target.** Tests and training ran under Python 3.13.5, while the project documents Python 3.12. Repeat ML verification with Python 3.12 for environment parity.
3. **No browser-based end-to-end test was performed.** Smoke tests covered the API services, not visual layout, map tile availability, or complete user journeys in a browser.
4. **No production deployment/security review was performed.** Passing unit tests do not establish production readiness. Review the deployment guide and production secrets/TLS/cookie settings before hosting.
5. **Synthetic-data limitation remains.** Forecast quality and operational recommendations require validation against real station data before real-world use.

## Change log

No application source files were changed during this QA pass. The ML dataset and model were generated locally for testing only. The temporary smoke-test database and local service processes were not intended for deployment.

## Overall status

**Backend: PASS**  
**ML service: PASS**  
**API smoke checks: PASS**  
**Frontend: BLOCKED / NOT VERIFIED**  
**Full-stack browser QA: NOT RUN**

The project has a strong passing backend and ML automated test baseline, but the full QA phase is not complete until the frontend suite/build and browser-level checks are run.
