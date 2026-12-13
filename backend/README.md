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
