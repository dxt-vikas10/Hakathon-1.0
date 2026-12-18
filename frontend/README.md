# SwapNexus AI — frontend

Current React 19 + TypeScript + Vite workspace. The older `swapnexus-motion/` directory at the repo root is not part of this app.

## Start

Recommended: run `python scripts/start.py --setup` from the repository root or use the Docker Compose stack. See the [root README](../README.md) and [deployment guide](../docs/DEPLOYMENT.md) for full stack setup and operator provisioning.

For frontend-only development after the backend and ML service are running:

```sh
cd frontend
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Vite proxies `/api` to the Node backend on port 8000; override its upstream with SWAPNEXUS_BACKEND_URL if required. The default inventory source is the API's synthetic network. VITE_DATA_MODE=demo switches inventory to a local demo source but authentication and intelligence APIs still need the backend. Never put secrets in VITE_* variables; they are public in the browser.

Driver accounts can self-register; operators and admins must be provisioned privately. The operator/admin Overview exposes the shared intelligence dashboard. Driver access is limited to station discovery, routing and service status.

## Main modules

- `src/App.tsx`: application shell, network snapshot, navigation and shared review state.
- `src/dashboard/`: overview forecast, risk, redistribution and destination summaries.
- `src/unifiedIntelligence/`: common review controller, request client and detailed review.
- `src/components/`: demand forecast, digital twin and network optimization.
- `src/decisionIntelligence/`: simulated risk review and candidate recommendations.
- `src/intelligentRouting/` and `src/geospatial/`: ranking, maps and optional route previews.
- `src/auth/`: credentialed API client, login, roles and service connectivity.

The production image builds static assets and serves them through Nginx with a same-origin API proxy. The local development server is not the public production server.

## Final verification (team handoff)

```sh
npm test
npm run build
```

Also verify end-to-end authentication, navigation, intelligence review, responsive layouts, maps and optional road previews in a browser. All network data and station coordinates are synthetic/approximate. No physical dispatch or reservations are performed.

Related: [Authentication and networking](AUTH_NETWORKING.md), [Dashboard integration](../docs/DASHBOARD_INTEGRATION.md), [Unified intelligence](../docs/UNIFIED_INTELLIGENCE.md).
