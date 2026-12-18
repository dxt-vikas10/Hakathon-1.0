# Unified intelligence review

The operator/admin **Unified intelligence** workspace runs the existing demand,
optimization, risk and routing modules together for one controlled virtual
scenario. It does not alter the live network or implement a dispatch system.

## Workflow

1. Set initial charged inventory for the two virtual stations (S01/S02),
   exchange budget, trial count, optional 30-minute demand surge or station
   outage, starting locality and optional existing destination.
2. The server fetches exactly one 120-minute ML forecast for each configured
   station. Forecast windows must match, be fresh (within 15 minutes), use
   synthetic data and have the same model name. A missing or invalid forecast
   stops the review rather than returning a fabricated result.
3. The existing optimizer prepares a virtual exchange candidate using the
   disruption-adjusted forecasts. The decision intelligence service reuses that
   prepared experiment: paired baseline/candidate trials share identical seeded
   arrivals, preserve inventory and expose risk frequencies and adverse outcomes.
4. Select the candidate allocation for advisory routing **only** when the
   evaluated network recommendation supports it; otherwise retain the baseline.
5. Reuse the existing intelligent routing scoring and reroute decision on the
   baseline and selected initial allocations (virtual minute zero, at the common
   forecast start). Each virtual queue starts at zero, any outage active at
   minute zero excludes that station, and the score uses the same
   disruption-adjusted predictions. Empirical risk scores are annotated
   separately from the existing heuristic routing cost.
6. Present forecasts, risk scores/alerts, paired service comparison, candidate
   exchange plan, selected policy and baseline/selected destination results.
   The displayed candidate plan is not automatically executed.

## API

`POST /intelligence/review`, authenticated operator or admin, requires the
usual JSON content type and request-verification header. The body extends the
decision review contract with routing criteria; the horizon is fixed at 120
minutes to share the exact forecast window with routing.

Example:
```json
{
  "minutes": 120,
  "seed": 42,
  "trials": 3,
  "maxTransfers": 3,
  "queueThreshold": 2,
  "stations": [
    {"id":"S01","charged":8,"depleted":2},
    {"id":"S02","charged":2,"depleted":8}
  ],
  "disruptions": [
    {"type":"station-outage","stationId":"S02","startMinute":0,"endMinute":30}
  ],
  "routing": {
    "origin":{"lat":28.6328,"lon":77.2197},
    "radiusKm":20,
    "maxQueueMinutes":30,
    "currentStationId":"S02"
  }
}
```

Returns mode `synthetic-unified-review`, model and common forecast start,
adjusted forecast points, existing decision review, selected policy,
baseline and selected route ranking, optional one-time reroute decision and
limitations. A null recommendation means no eligible station. Errors:
400 invalid input, 401/403 authentication/role protection, 405 method not
allowed, 502 inconsistent/stale/invalid forecast, 503 unavailable ML,
500 unexpected execution failure.

The existing standalone APIs and UI pages remain unchanged. The unified
endpoint does not write to SQLite. The paired experiment validates only
the initial exchange candidate, **not routing benefit**. Recommendations
use locality centroids, zero initial queue and straight-line ETA, not road
navigation or GPS. Future outages and charging beyond the initial snapshot
are not accounted for in routing score. Risk scores are not calibrated
probabilities. Map integration and broader live-network configuration are
separate work.

## Verification

- Backend: `cd backend && npm test`.
- Frontend: `cd frontend && npm test && npm run build`.
- Run ML service, backend and frontend as documented in their READMEs.
  Select **Unified intelligence**, set an outage on S02 with S02 as
  current destination, and run a review. The simulated recommendation
  should avoid the outage at minute zero if another station is eligible.
