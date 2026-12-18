# SwapNexus AI — login and service networking

## Start (Windows CMD, two terminals from repository root)
Backend:
```cmd
cd backend
npm start
```

Frontend:
```cmd
cd frontend
npm ci
npm run dev
```

Open the URL printed by Vite (normally http://127.0.0.1:5173). Select **Create driver account**, then sign in. No default passwords or privileged accounts are shipped. Use a synthetic username for the demo. Driver access covers station discovery, driver routing, station network and the service status page. Admin and station operator accounts are created by the team using the backend's provisioning command, not self-selected on signup.

Privileged accounts: privately provision a strong password through the `AUTH_ACCOUNT_PASSWORD` environment variable (do not commit or pass it as a command-line argument). Run from backend:
```cmd
npm run provision-user -- admin team-admin Team Admin
npm run provision-user -- operator station-operator Station Operator
```
Each command reads the supplied environment variable; set a different password for each account and remove the variable afterwards. Accounts are stored in the existing SQLite database. Operator permission permits station updates/swaps across the simulated network but not global reset; admin has broad operational access. No station-level ownership assignment or email verification is implemented.

## REST API
- POST /auth/signup — name, username, password; driver role only.
- POST /auth/login — username, password; opaque server-side session cookie.
- GET /auth/me — current authenticated user's public profile.
- POST /auth/logout — revokes session and clears cookie.
- GET /service-status — authenticated status of Node backend, SQLite, ML health and synthetic online station counts.

Mutating protected calls require the configured permitted browser Origin (when supplied) and `X-SwapNexus-Request: 1`; authentication POSTs require JSON. Frontend API requests use a centralized credentialed fetch client. The default Vite dev/preview proxy forwards /api to the Node service, optionally set `SWAPNEXUS_BACKEND_URL` in the Vite environment. Existing ML proxy and simulation APIs remain compatible. Backend CLI runtime requires authentication by default. Existing embedding/test callers of createApp can set authRequired explicitly. The legacy unauthenticated mode (`AUTH_REQUIRED=false` in nonproduction only) exists for isolated teammate development; never expose it publicly.

## Networking scope
Service network view reports reachable frontend/backend/database and calls the existing ML health client (five-second timeout); it polls every 30 seconds and degrades visibly when ML is unavailable. The existing station network map displays synthetic operational state. This is service-to-service HTTP connectivity and simulated station status, not physical station device communication, IoT provisioning, or live telemetry.

## Deployment and security limitations
Local development uses an HttpOnly SameSite=Strict cookie without Secure on HTTP loopback. Production uses Secure cookies (NODE_ENV=production or AUTH_SECURE_COOKIE=true) and requires HTTPS. Serve the frontend and /api behind the same HTTPS origin; configure exact AUTH_ALLOWED_ORIGINS for that origin, no wildcard. Use the Vite proxy for local development and a real reverse proxy for deployed static builds. Do not expose the Python ML service directly to public clients. User passwords use salted scrypt (N=131072,r=8,p=1), and sessions use random tokens stored only as SHA-256 digests, expiring after eight hours. The in-process IP throttle and bounded hashing concurrency are hackathon protections, not a distributed rate limiter. Production still requires email/account recovery, monitoring, secure deployment, external abuse controls, account lifecycle/role auditing and security testing.

## Testing
Backend: `npm test`; frontend: `npm test`, `npm run build`. Backend tests cover unauthorized access, role escalation rejection, origin and request-header validation, hashed storage, session rotation/revocation/expiry, and service health. Frontend tests cover login/signup/logout and service-status rendering. No real ML service or actual EV station device is needed for these tests.
