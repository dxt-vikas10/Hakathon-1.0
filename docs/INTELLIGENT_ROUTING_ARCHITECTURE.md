# Intelligent driver recommendation and dynamic rerouting — Phase 1 architecture

## Status and branch
Inspection baseline: main at 86e0bfefcd6c162928f3f460ddf3ae4b43b1e16e. All files from feature/geospatial-intelligence are present byte-for-byte. Work on feature/intelligent-routing; no changes to main. The active UI is frontend/, not the older swapnexus-motion/ prototype. This document is a proposed design, not an implemented or validated engine.

## Existing interfaces and constraints
| Existing file / interface | Reuse and limitation |
| --- | --- |
| frontend/src/geospatial/model.ts | validCoordinate, locateStations, haversine, rankStations, estimateRoute; locality centroids for S01–S10 are approximate, not actual facilities. |
| frontend/src/geospatial/routing.ts | planRoute accepts ordered waypoints and injectable fetch; OSRM geometry and duration, explicit straight-line fallback at assumed 25 km/h. |
| frontend/src/geospatial/StationMap.tsx | Existing station markers, selection, origin and route polyline; reuse instead of a new map. |
| frontend/src/geospatial/DriverExperience.tsx | Current nearest-available workflow; add recommendation UI later with minimal coordinated App.tsx wiring. |
| backend/src/server.js | Native node:http createApp, SQLite dependency, GET /network, GET /stations, GET /routes, ML and simulation endpoints. Existing /routes uses schematic x/y and must not be treated as road distance. |
| backend/src/domain/network.js | Contains legacy station validation, route ranking and greedy redistribution. Leave this file and optimizer behavior untouched. |
| backend/src/mlClient.js | getMLForecast(stationId, minutes) returns {status,data}; 5-second timeout, 30/60/120-minute horizons. Use via an injectable provider. |
| ml-service/main.py | /predict returns station_id, forecast_start, interval_minutes=15, points[].interval_start and predicted_demand. Trained on synthetic data; only predicts demand, not stockout probability or wait. |
| backend/src/digitalTwin/engine.js | DigitalTwinEngine.getResult() exposes station inventory, chargingState, queueState, clock, disruptions and history. scheduleArrivals requires stationId and cannot be called once run starts; processMinute consumes scheduled arrivals and checks conservation. |
| backend/src/digitalTwin/events.js | FIFO DriverWaitingQueue expires drivers at maxWaitMinutes; serves queued drivers while batteries are available in the same simulated minute. No per-swap physical service duration. |
| backend/src/digitalTwin/battery.js | ChargingManager.getState() provides slots, job finishMinute and charging duration; power outage delays active jobs. |
| backend/src/digitalTwin/scenarios.js | Outage, power interruption, demand surge; use active disruptions and avoid double-applying already adjusted forecasts. |
| backend/src/digitalTwin/config.js / simulationApi.js | Default advanced simulation has S01/S02 only; API only accepts overrides to configured stations. Geographic network has ten. Join by station ID; never silently substitute SQLite state for missing simulated inventory. |
| backend/test and frontend/test | Existing Node test runner and Vitest; maintain compatibility. |

## Proposed module boundaries
- backend/src/intelligentRouting/eligibility.js: pure validation and eligibility reasons. Reject invalid identities, coordinates, inventory and offline destinations. Zero charged is a stockout now: exclude by default, or explicitly allow a future candidate only with credible replenishment before arrival. No silent coercion or fake inventory.
- backend/src/intelligentRouting/scoring.js: pure normalized cost components, configurable weights, deterministic tie-breaking, human-readable explanation.
- backend/src/intelligentRouting/forecast.js: validate ML response intervals, align to current simulation time, prorate expected arrivals for partial intervals, use explicit fallback/unknown markers and do not extrapolate beyond the forecast without labeling.
- backend/src/intelligentRouting/digitalTwinAdapter.js: read-only normalized snapshot with charging jobs, FIFO queue, disruption flags and timestamps; never mix simulated and live snapshots.
- backend/src/intelligentRouting/rerouting.js: decision policy given journey state, current location, destination, time, last reroute and candidate scores. No mutation of inventory or optimization outputs.
- backend/src/intelligentRouting/service.js: orchestrate providers, eligibility and scoring; injectable route/forecast provider for tests; cache/pool bounded requests within a snapshot.
- backend/src/intelligentRouting/api.js: validate requests and map domain results to HTTP responses. Minimal coordinated server.js wiring in Phase 7.
- frontend/src/intelligentRouting/: typed API client, dashboard and responsive layout; reuse StationMap and RouteSummary. Coordinate App.tsx integration in Phase 8.
- backend/test/intelligentRouting*.test.js and frontend/test/intelligentRouting*.test.tsx: deterministic tests; no live paid or public service required.
- Shared geometry: extract framework-independent coordinate validation, demo centroid mapping, Haversine and straight-line estimate to a single shared ES module with TypeScript declarations when integrating the backend. Existing frontend model re-exports pure helpers. Verify Vite access and Node >=22.5 compatibility; do not import browser-only React/Vite code into Node or maintain two geographic algorithms. Coordinate the geospatial refactor with teammates.

## Normalized data contract (proposed)
Driver request: { driverId, location: {lat,lon}, maxDistanceKm, batteryUnits: 1, maxWaitMinutes, mode: "demo"|"simulation" }.
Station snapshot: { id, name, coordinate: {lat,lon}, approximate, online, capacity, charged, depleted?, charging?, queue, chargingJobs?, chargingMinutes?, snapshotMinute?, timestamp, source }.
Enriched candidate: { stationId, distanceKm, travelMinutes, routeSource, predictedDemand, expectedWaitMinutes, waitSource, stockoutRisk, riskSource, availabilityRatio, capacity, score, factors, reasons, warnings }.
Result: { recommended: candidate|null, alternatives: candidate[], excluded: [{stationId,reasons}], dataQuality, timestamp }. Unknown estimates are null and explicitly explained; they are not zero.
For rerouting: additionally return { action: "keep"|"reroute"|"no-alternative", previousStationId, nextStationId, reason, decisionMinute, rerouteCount }. The caller maintains journey progress, destination and cooldown state.

## Mathematical design (starting assumptions, tune during Phase 3)
Use lower normalized costs and a higher score = 100 * (1 - sum(weight_i * cost_i)). All costs are clamped to [0,1]; nonnegative finite weights normalized to sum=1. Fixed configured scales avoid arbitrary changes when candidate sets change. Proposed weights: ETA .25, wait .25, stockout risk .20, availability .10, forecast pressure .10, distance .05, capacity .05. Distance and ETA are correlated; distance is lightly weighted to retain a travel-resource factor. Capacity is a soft factor, not a substitute for actual inventory.
Example cost definitions: min(ETA/30,1), min(wait/20,1), risk, 1-charged/capacity, min(expected arrivals over a common comparison window/capacity,1), min(distance/20,1), 1-min(capacity/40,1). Scales are synthetic calibration parameters, not measured standards. Missing noncritical estimates use a conservative configurable cost, with a warning and source flags; missing core eligibility data rejects the station. Deterministic tie-break by ETA then station ID.
Stockout risk: initially use a bounded heuristic based on expected competing arrivals and queued drivers versus charged inventory plus credible completions up to arrival. Explicitly label as estimated risk index, not calibrated probability. Avoid counting queued drivers twice. If later using Poisson tail probability (consistent with synthetic arrivals), justify assumptions and report calibration limitations.
Wait: use FIFO demand ahead of this driver and future charging completions to estimate earliest battery availability. Existing simulator serves instantaneously within a minute when stock is available; do not equate past served-driver average wait with a new driver's predicted wait. Use clearly labeled conservative fallback for incomplete charging data. Respect the driver's waiting limit and known outages.

## Dynamic rerouting and simulation
Initial recommendation is a pure decision at simulated departure. Re-evaluate on a bounded cadence or disruption event, using current journey location and latest logically consistent snapshot. Hard triggers (outage, unserviceable stockout) can bypass cooldown; soft triggers (wait/risk increase) require meaningful improvement, configurable score margin and cooldown. Avoid immediate A→B→A oscillation and cap reroutes; report no feasible alternative explicitly.
Existing engine cannot reschedule an in-flight driver through its public scheduleArrivals method after run starts, and arrivals have no coordinates/travel duration. For Phase 5/6 add a separate journey/policy simulation layer or agree on a narrow optional event hook with the digital twin owner. Preserve existing behavior when no policy is injected, and ensure one driver has at most one arrival/terminal outcome. Do not directly mutate event queues or driver counters. No optimizer changes.

## Planned API (Phase 7)
POST /routing/recommendations, POST /routing/alternatives, POST /routing/reroute. Accept JSON and use explicit source/mode. Return valid empty candidates (200) when no station is eligible, 400 for malformed requests, 404 for unknown referenced station/driver context when appropriate, 503 only when required data cannot be acquired. Degraded ML or route data must be marked and may return usable recommendations. Existing endpoints stay compatible. Before server.js or App.tsx edits coordinate the exact small wiring points with the teammate.

## Evaluation (Phase 9)
Pre-generate identical driver opportunities (IDs, departure times, starting locations, exogenous forecast/surge samples) with the same fixed seeds. Run independent identical initial inventory/charging/disruption copies. Nearest baseline uses the same eligible-station rule, routing/ETA provider and information at decision time; only ranking and rerouting strategy differ. No future realized arrivals or stockouts may leak into a decision. If demand forecasts for a station are treated as potential driver opportunities, reallocating a driver must not generate additional arrivals. Report all scheduled/served/expired/pending outcomes and clear denominators; stockout failures require a recorded cause rather than labeling all expirations stockouts. Measure wait among served with completion rate and time-window censoring noted; travel distance includes reroute legs, and successful swap rate uses comparable resolved/all cohort denominator. Aggregate multiple seeds; show actual measured results, including regressions. Assert battery and driver conservation. Synthetic results are not production accuracy.

## Phase 2 acceptance criteria
Pure eligibility engine validates finite coordinates, nonnegative integer inventory/queue, capacity bounds, unique station IDs and online status; classifies stockout and low inventory, preserves original snapshots, handles empty input/all offline, produces deterministic reasons, and includes Node unit tests. No shared-file edits before needed.

## Windows checkout and verification
From your existing clone (commit/stash your own uncommitted work first):
```cmd
git fetch origin
git switch --track origin/feature/intelligent-routing
git status
cd backend
npm test
cd ..\frontend
npm ci
npm test
npm run build
```
If the local branch already exists, use git switch feature/intelligent-routing instead. Phase 1 only performed repository inspection and documentation; these baseline commands have not been run in this phase.
