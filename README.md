# SwapNexus AI

**Forecast demand, balance battery inventory, and review EV swapping decisions from one workspace.**

SwapNexus AI is a hackathon prototype for battery-swap network intelligence. It combines synthetic demand forecasting, a discrete-event digital twin, paired policy benchmarking, explainable risk analysis and geographic station recommendations. The demonstration network represents ten approximate Delhi NCR localities, not operating commercial facilities.

## What the application does

| Workspace | Capability |
| --- | --- |
| Overview | Combined forecast, risk, exchange and routing review; separate simulated network snapshot |
| Demand forecast | Forecast 30, 60 or 120 minutes of expected swaps |
| Digital twin | Seeded event simulation of drivers, queues, battery charging and station disruptions |
| Network optimization | Compare a constraint-aware virtual battery exchange against an identical-arrival baseline |
| Operations intelligence | Show empirical stockout, queue and outage risks with explainable trade-offs |
| Unified intelligence | Use one 120-minute forecast and paired experiment for risk, allocation and destination review |
| Station network and routing | Geographic locality map, optional road-route preview and forecast-aware station ranking |
| Authentication | Driver registration and team-provisioned operator/admin accounts |

## Architecture

```mermaid
flowchart LR
    U[React dashboard] -->|Same-origin /api| P[Reverse proxy or Vite dev proxy]
    P --> B[Node.js REST backend]
    B --> D[(SQLite network and accounts)]
    B -->|Forecast HTTP| M[Python FastAPI ML service]
    B --> E[Digital twin, optimizer, risk and routing]
    M --> T[Seeded synthetic model]
```

**Stack:** React 19, TypeScript, Vite, Leaflet, Node.js 22, SQLite, Python 3.12, FastAPI, scikit-learn.

## Quick start

Choose **one** of these paths. You do not need both.

### Option A — Docker Compose

Install Docker with Compose v2, then from the repository root:

```sh
docker compose up --build -d
```

Open **http://127.0.0.1:8080**. The first build downloads dependencies, regenerates synthetic demand data and trains the model, which can take several minutes. Only the local web interface is exposed. The SQLite database is retained in a Docker volume.

To stop the application without deleting data:

```sh
docker compose down
```

### Option B — Windows, macOS or Linux without Docker

Install Python 3.12 and Node.js 22 LTS (22.5+). From the repository root:

```sh
python scripts/start.py --setup
```

On Windows use `py -3.12 scripts/start.py --setup` if `python` points to a different version. The launcher creates a local virtual environment, installs dependencies, trains the initial model if missing, starts the Python and Node API services and the frontend, and waits for readiness. It opens no public ports. Visit **http://127.0.0.1:5173**.

After setup, start again with:

```sh
python scripts/start.py
```

Use Ctrl+C to stop the stack. To regenerate synthetic data and retrain the model, use `python scripts/start.py --retrain`. The local database and generated model are separate from the Docker volume and image.

### Account setup

Driver accounts can be registered in the app. For the operator dashboard, run this in a second terminal (choose a private password when prompted):

```sh
# Docker:
python scripts/provision.py --docker operator demo-operator "Demo Operator"

# Native stack:
python scripts/provision.py operator demo-operator "Demo Operator"
```

Use the matching command for your chosen stack. The provisioning helper prompts for a password without displaying it or placing it in command arguments. No default privileged credentials are included. Replace `operator` with `admin` only if administrative permissions are needed.

## Walk through the project

1. Sign in as the provisioned operator.
2. Open **Overview**, run an intelligence review and observe its shared forecast, baseline alerts, allocation choice and recommended destination.
3. Open **Unified intelligence** to inspect the same result, maps, virtual inventory and limitations; edit inventory or disruptions to run a new review.
4. In **Network optimization**, compare baseline and candidate across identical seeded arrivals. Inspect virtual charged/depleted exchange directions and paired outcomes.
5. Explore **Demand forecast**, **Digital twin**, **Station network** and **Intelligent routing** for separate experiments. Road preview is optional and depends on external services.

## Repository layout

| Path | Purpose |
| --- | --- |
| `frontend/` | Current React application (canonical frontend) |
| `backend/` | Node REST API, SQLite, authentication and simulation engines |
| `ml-service/` | Seeded synthetic dataset generator, training, evaluation and forecast API |
| `scripts/` | Cross-platform local launcher and private account provisioning |
| `compose.yaml` | Local container stack |
| `compose.production.yaml` | Optional HTTPS-host deployment settings |
| `deployment/` | Example HTTPS reverse proxy configuration |
| `docs/` | Architecture, feature and deployment documentation |
| `swapnexus-motion/` | Earlier frontend prototype; not used by the current launcher |

## Model evidence

The seeded synthetic training pipeline selects models using expanding chronological validation and evaluates on a separate holdout. In the previously recorded run, the selected Periodic Poisson model had MAE **2.0309 swaps per 15-minute interval**, versus 2.0923 for the original random forest and 2.0589 for the historical average. These values are reproduced synthetic results, not real-world accuracy guarantees. See the [ML service documentation](ml-service/README.md).

## Documentation

- [Deployment and startup](docs/DEPLOYMENT.md)
- [Dashboard integration](docs/DASHBOARD_INTEGRATION.md)
- [Unified intelligence](docs/UNIFIED_INTELLIGENCE.md)
- [Decision intelligence](docs/DECISION_INTELLIGENCE.md)
- [Intelligent routing](docs/INTELLIGENT_ROUTING.md)
- [Redistribution integration](docs/REDISTRIBUTION_INTEGRATION.md)
- [Authentication and service networking](frontend/AUTH_NETWORKING.md)
- [API and simulation details](backend/README.md)

## Status and limitations

This is a simulation, not a production battery-swapping service. Locality coordinates are approximate; station telemetry and demand are synthetic. Exchange plans do not dispatch batteries, make reservations or update live inventory. Road routes and map tiles depend on external services; the benchmark does not model transport costs, traffic, compatibility or routing benefits. Risk frequencies are empirical simulation evidence, not calibrated probabilities.

Deployment configuration is provided; **final test execution, clean-machine verification, bug fixing, public hosting and demo preparation remain the team's handoff tasks.** No public deployment or production readiness is claimed. See the deployment guide for the required final checks and hosting constraints.

## Station energy planner (BEMS scenario)

The **Energy planner** workspace lets operators and admins compare immediate charging with a cost-aware hourly schedule for a selected station. It estimates grid kWh from pack energy and charging efficiency, caps power at the smaller of site capacity and charger capacity, and reports unmet energy and offline stations. Tariff windows can cross midnight.

Open the dashboard, sign in as an operator or admin, select **Energy planner**, enter the scenario assumptions and choose **Compare schedules**. The backend must be running. Drivers cannot access the planning endpoint.

The API is `POST /energy/plan` with JSON fields `stationId`, `packs`, `packKwh`, `efficiency`, `chargerCount`, `chargerKw`, `siteKw`, `offPeakRate`, `peakRate`, `startHour`, `hours`, `peakStart` and `peakEnd`. Hours are local 24-hour clock values. Rates are INR per grid kWh. Authenticated requests require the existing `X-SwapNexus-Request: 1` header.

This is an advisory simulation using assumed tariffs, pack energy and power limits. The number of uncharged inventory slots is an upper bound, not verified battery availability. The planner assumes constant power and hourly rates, excludes demand charges, taxes and battery ageing, and does not issue charger commands. Connect verified meter and battery telemetry and validate operating constraints before using it for real charging control.

Run the planner tests with `cd backend && npm test` and `cd frontend && npm test`.
