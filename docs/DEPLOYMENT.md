# Startup and deployment configuration

This guide describes the prepared configuration. Container builds, clean-machine startup, final acceptance checks, and actual public hosting must be completed by the team before any release. This remains a synthetic hackathon prototype.

## Services and ports

| Service | Native (loopback) | Compose (private network) |
| --- | --- | --- |
| Web frontend | 5173 (Vite dev proxy) | 8080 (Nginx, only published host port) |
| Node API | 8000 | 8000 (internal only) |
| ML API | 8001 | 8001 (internal only) |

Both modes serve browser requests from the same origin at `/api/*`. The proxy strips `/api` and forwards to Node; Node calls FastAPI directly. No CORS wildcard or public ML port is needed. Map and optional routing service requests remain external browser requests.

## Local container operation

From the repo root, use Docker Compose v2:

```sh
docker compose up --build -d
docker compose ps
docker compose logs -f ml backend frontend
```

The ML image trains from generated synthetic demand during build; Docker caches this layer when the inputs are unchanged. Wait for the ML and backend health checks before the frontend starts. No generated dataset, model, local database or .env file is copied from the host. First-time training may take several minutes and needs adequate disk space, memory, CPU and dependency downloads.

The UI binds to 127.0.0.1:8080, not the public network. Provision the operator only after the backend is running:

```sh
python scripts/provision.py --docker operator demo-operator "Demo Operator"
```

This helper requires Python 3 (no dependencies). The password is prompted privately and passed through the provisioning process environment. Do not put passwords in Compose files, .env files, GitHub, shell history or frontend variables. No privileged accounts are created automatically.

```sh
docker compose down
```

Stopping or rebuilding does not delete the named SQLite volume. Do not use `docker compose down -v` unless intentionally deleting the entire synthetic network, accounts and audit data. Back up the database using a SQLite-consistent backup while planning any migration; it is not replicated.

## Native startup

Requirements: Python 3.12, Node.js 22.5 or later with npm, internet for the initial dependency install and optional map tiles.

```sh
python scripts/start.py --setup
```

Windows alternative: `py -3.12 scripts/start.py --setup`. After first setup, omit `--setup`. The launcher checks fixed loopback ports, creates `ml-service/.venv`, installs pinned ML dependencies and `npm ci` for the frontend, trains the initial model if it does not exist, starts services in dependency order and shuts down its children on Ctrl+C. It does not start Docker or stop unrelated processes. If a port is occupied, close the existing service or use manual commands.

```sh
python scripts/provision.py operator demo-operator "Demo Operator"
```

The local backend uses `backend/data/swapnexus.db` unless DB_PATH is configured. The launcher explicitly requires authentication and loopback development ports; for different networking or ports, start the three services manually as described in their README files.

To refresh the generated model, use `python scripts/start.py --retrain`. Only load model artifacts generated or obtained from trusted project sources; joblib can execute code during deserialization. For dependency changes, rerun `--setup --retrain` together.

## Hosting handoff (configuration only)

The deployment overlay enables production cookies and forces authentication. It does not provision a VM, domain, certificate or reverse proxy. Keep the UI container bound to loopback; do not open ports 8000 or 8001 publicly. A host-managed HTTPS reverse proxy should forward the entire site to 127.0.0.1:8080. See [Caddy example](../deployment/Caddyfile.example); the teammate must replace the reserved example domain with their own and arrange DNS/TLS.

Set the exact public HTTPS origin (no trailing slash or path) as a shell environment variable. Example POSIX shell:

```sh
export SWAPNEXUS_PUBLIC_ORIGIN=https://swapnexus.example.com
docker compose -f compose.yaml -f compose.production.yaml up --build -d
```

PowerShell equivalent: `$env:SWAPNEXUS_PUBLIC_ORIGIN = "https://swapnexus.example.com"`, then run the same Compose command. Replace the placeholder domain before use. Do not expose the HTTP listener publicly or disable secure cookies to work around TLS problems. The deployed browser origin must match AUTH_ALLOWED_ORIGINS, or authenticated state-changing requests are rejected. Provision a distinct operator using:

```sh
python scripts/provision.py --docker --production operator demo-operator "Demo Operator"
```

Current SQLite and the in-process authentication throttle are intended for one backend instance. Since reverse proxies can share the same apparent client IP, add proper infrastructure-level rate limiting, monitoring, access controls and security review before any public release. No distributed rate limiting, account recovery or production availability guarantees are provided. Use synthetic data only.

## Final teammate handoff

The following are deliberately **not performed as part of this configuration work**:

- Build and start the stack on a clean machine; verify native and container startup, model generation, three service health checks and graceful shutdown.
- Run the existing suites and production build: `npm test` in backend/frontend, `npm run build` in frontend, and `python -m unittest discover -s tests -v` inside the ML environment.
- Verify registration, operator provisioning, sign-in/out, permissions and real end-to-end review; test loading and model failure states.
- Inspect browser/mobile layouts, map tiles, optional road routing and data persistence after restart; fix issues discovered.
- Configure real HTTPS hosting, deployment secrets and production origin, verify the public URL, and prepare the demo.

Use a separate teammate-owned branch and PR for these final checks, fixes and deployment work.
