# Backend Development

This directory contains the backend implementation.

## Planned Responsibilities
- REST API development
- Database integration
- Business logic
- Testing

## SwapNexus AI Backend

Node.js REST API and SQLite persistence layer designed for the `swapnexus-motion` frontend on `feature/frontend`.

### Requirements
- Node.js 22 LTS or newer (uses built-in `node:http`, `node:sqlite`, and `node:test` with zero external dependencies)

### Quick Start

```sh
cd backend
cp .env.example .env
npm start
```

The server listens on `http://127.0.0.1:8000` by default and seeds a SQLite database at `backend/data/swapnexus.db` with the 10 Delhi NCR stations (`S01`–`S10`).

To run in watch mode during development:

```sh
npm run dev
```

To run the test suite:

```sh
npm test
```

### Connecting `swapnexus-motion` (Frontend)

In `swapnexus-motion/.env.local`:

```env
VITE_API_BASE_URL=http://localhost:8000
```

Restart Vite (`npm run dev`). The frontend will poll `GET /network` every 4 seconds. CORS headers are enabled for local frontend origins.

### API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | Service info and list of available API endpoints |
| `GET` | `/health` | Health check, database status, and ticker status |
| `GET` | `/network` | Live station snapshot `{ timestamp, stations }` matching `fetchSnapshot()` |
| `GET` | `/network/summary` | Aggregate metrics, zone breakdown, and topology links |
| `GET` | `/stations` | List stations with optional `?status=`, `?zone=`, `?q=` filters |
| `GET` | `/stations/:id` | Station details with computed status and utilization |
| `PATCH` | `/stations/:id` | Update station fields (`charged`, `capacity`, `demand`, `queue`, `online`) |
| `POST` | `/stations/:id/swap` | Record battery swap(s) at a station (`{ "count": 1 }`) |
| `POST` | `/stations/reset` | Reset all stations to the initial Delhi NCR seed snapshot |
| `GET` | `/alerts` | List active `At risk` and `Offline` stations |
| `GET` | `/forecast` | Demand outlook curve and station pressure (`?range=30m\|60m\|120m`) |
| `POST` | `/simulate` | Run disruption simulation (`rush`, `outage`, `shortage`) comparing baseline vs greedy redistribution |
| `GET` | `/routes` | Rank stations by schematic distance and queue (`?origin=S01&maxDistance=8`) |
| `GET` | `/events` | Recent audit log of swaps, updates, resets, and simulations (`?limit=50`) |

## Phase 1 stabilization changes
- JSON request bodies must be objects (empty bodies still default to an empty object). Invalid payloads return HTTP 400.
- Station PATCH reads state after receiving the body, preventing a stale write over a concurrent swap within this single-process server.
- Synthetic telemetry permits zero charged batteries; offline stations remain unchanged.
- Regression suite includes malformed requests and overlapping swap/PATCH requests. `npm test`: 14 passed on Node 22.16.0.
- Authentication, full simulation lifecycle, actual ML and public deployment are outside this patch.

## Forecast-guided network optimization

`POST /optimization/run` compares a virtual pre-simulation redistribution candidate
with the original station configuration. It accepts the same `minutes`, `seed`,
`stations`, and `disruptions` fields as `POST /simulation/run`, plus:

- `maxTransfers`: integer 0–200 (default 3).
- `trials`: integer 1–10 (default 3; consecutive unsigned 32-bit seeds).

Example (when the backend and Python ML service are running):

```json
{
  "minutes": 60,
  "seed": 42,
  "maxTransfers": 3,
  "trials": 5,
  "stations": [
    {"id": "S01", "charged": 8, "depleted": 2},
    {"id": "S02", "charged": 2, "depleted": 8}
  ],
  "disruptions": []
}
```

The API returns the baseline and candidate initial allocations, a verified virtual
exchange plan, expected demand per station (with demand surges applied), primary
trial metrics, and aggregate/per-seed benchmark results. The forecast is fetched
once per participating station and must cover a common window. Each trial generates
one driver arrival schedule, uses that exact schedule in both policies, and reports
its SHA-256 hash for reproducibility. Benchmarks compare unfulfilled arrivals,
expired requests and queue-minutes lexicographically; ties favor the baseline.
Regressions are retained rather than filtered out.

The static greedy plan minimizes initially uncovered rounded forecast demand with
a secondary objective of minimizing transfer count. It is not an optimizer for
actual simulated service; the paired benchmark can expose a worse candidate.
Each virtual charged battery exchange is balanced by a depleted battery return,
preserving inventory counts at every station. Initially offline stations and
active charging inventories are excluded from the exchange model. No physical
dispatch, distance/cost optimization, battery compatibility, transfer travel
time, or field effectiveness is modeled. The forecast data is synthetic.

Run `npm test` to verify plan replay, feasibility, paired seeded benchmarks,
disruptions, API validation and error responses using deterministic forecast fixtures.

## Predictive operations intelligence

`POST /decisions/review` performs forecast-conditional, paired synthetic risk
analysis and explainable virtual allocation review. It accepts optimization
request fields plus `queueThreshold` (positive integer 1–100, default 2).
Default trial count: 10. See [Phase 6 methodology and API](../docs/DECISION_INTELLIGENCE.md).
No live inventory changes, calibrated risk predictions, or background alerts.
