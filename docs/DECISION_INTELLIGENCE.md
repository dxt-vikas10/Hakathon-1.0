# Phase 6 — Predictive Operations Intelligence

## What the review does

The **Operations intelligence** workspace is a read-only, simulated planning tool;
it does not monitor live facilities, issue notifications, dispatch equipment, or
change the network database. It uses the same two configured virtual stations,
forecast API, charging model, waiting queues, and disruption scenarios as the
Digital Twin and the Phase 5 optimizer.

### Method

1. Validate the request and fetch exactly one forecast per participating station.
   All forecasts must cover the same time window. Apply configured demand surges
   once, before generating arrivals or computing allocation targets.
2. Build the same forecast-based virtual transfer candidate as Phase 5.
3. For each seed, generate one driver arrival schedule and replay it unchanged
   in the baseline and candidate policies. Every simulated minute records an
   opt-in station observation after swaps, queue processing and charging updates.
   Battery and driver conservation remain mandatory.
4. For each station, policy and event, count trials in which the event occurred,
   earliest observed minute across those trials, median first minute among
   event-positive trials, and mean event-minute count across all trials.
5. Rank the baseline alerts and compare the candidate's risk frequencies and
   aggregate operational results. All adverse results remain visible.

Event definitions (end-of-minute observations):

- Online stockout: station online with zero charged batteries; this is not
  necessarily a failed swap.
- Queue congestion: waiting driver count >= configured positive threshold.
- Station unavailable: offline; not counted as an online stockout.

The frequency is **event-positive trials / total trials**, from 1–10 seeded
synthetic runs conditional on the same forecast. It is not a calibrated
probability or a confidence interval. Minute 0 is the end of the first simulated
minute; earliest minute is an observed minimum, not a predicted exact event
time. The median first minute is conditional on the event happening. The station
score is 100 times the maximum of the three event frequencies, rounded to an
integer; using maximum avoids double counting overlapping events.

Classification is a configurable-in-code heuristic, not learned thresholds:
critical if frequency >= .8 and earliest minute <= 15, high if frequency >= .6
otherwise, medium if frequency >= .3 otherwise, low for positive frequency below
.3, none for zero. Alerts sort by severity, ascending earliest minute, descending
frequency, station ID and type. At most one alert per station/type per review.
There is no durable alert inbox or background monitoring.

### Explainable decisions

The network action recommends reviewing the virtual exchange candidate only
when transfers are nonzero and the aggregate paired operational objective
improves: minimize unfulfilled arrivals, then expired requests, then queue-minutes.
Ties prefer the baseline; regressions and individual risk-frequency increases
remain visible even when the aggregate prefers the candidate. This is a
simulation-based review, not an independent validation on real-world data.

Station-specific inventory/charging, congestion and availability suggestions
are advisory and explicitly **not separately evaluated**. This phase does not
implement a routing algorithm or route changes. The separate intelligent-routing
branch is responsible for that. Virtual exchanges conserve every station's total
inventory, assume instantaneous pre-simulation movement, and omit geographical
distance, compatibility and transport costs.

## API

`POST /decisions/review` accepts the validated Phase 5 request fields
(`minutes`, `seed`, `stations`, `disruptions`, `maxTransfers`, `trials`)
with the additional integer `queueThreshold` (1–100, default 2).
The default number of trials is 10. Horizons: 30/60/120 minutes; budget: 0–200.

Example request with a virtual station outage:

```json
{
  "minutes": 60,
  "seed": 42,
  "trials": 10,
  "maxTransfers": 3,
  "queueThreshold": 2,
  "stations": [
    {"id": "S01", "charged": 8, "depleted": 2},
    {"id": "S02", "charged": 2, "depleted": 8}
  ],
  "disruptions": [
    {"type": "station-outage", "stationId": "S02", "startMinute": 0, "endMinute": 15}
  ]
}
```

Success: mode `synthetic-decision-review`, common forecast start, methodology,
`stationRisks` (baseline/candidate), prioritized `alerts`, network and advisory
`recommendations`, paired benchmark, transfer plan and compact per-trial evidence
including SHA-256 arrival schedule hash. Station minute histories are not included
in the HTTP payload. Statuses: 400 invalid request/disruption, 404 unknown route,
405 incorrect method, 502 invalid/inconsistent forecast, 503 unavailable forecast,
500 unexpected execution failure. No fabricated results on forecast failure.

## Running and checking

Run the Python ML service and Node backend on ports 8001 and 8000 as before.
In the Vite frontend, select **Operations intelligence**, configure the horizon,
seed, trial count, threshold, inventory, optional disruption and exchange budget,
then select **Generate risk review**. Changing controls clears stale results.
A request error is shown without displaying false zero-risk values.

```cmd
cd backend
npm test
cd ..\frontend
npm test
npm run build
```

Shared wiring is limited to the additive `/decisions/review` handler and sidebar
page in `server.js` / `App.tsx`; merging authentication or routing work should
preserve both team's handlers and page registrations. Risk internals live in
`backend/src/decisionIntelligence` and the UI in `frontend/src/decisionIntelligence`.
