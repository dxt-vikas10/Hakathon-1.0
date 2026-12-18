# Intelligent dynamic routing — prototype implementation

The **Intelligent routing** workspace is available to signed-in drivers, operators and admins. It is separate from the existing geographic **Driver routing** route planner. It provides a forecast-aware station recommendation rather than driving directions, and does not place reservations, change battery inventory, modify simulation events, or send coordinates to a third-party road service.

## Workflow

1. Choose a synthetic Delhi NCR starting locality, straight-line radius (1–40 km), and maximum modeled current queue (0–60 min).
2. Request the best station. The backend reads the current SQLite station snapshot and excludes offline, empty, malformed, unmapped or out-of-constraint stations. All eligible stations appear in deterministic cost order.
3. Select a destination. Manually re-evaluate, or enable a 30-second monitor while this page is open. The user-selected demo origin stays fixed; no background GPS is collected.
4. A materially better station can trigger a soft reroute: minimum 8 cost points (lower is better), 60-second cooldown, maximum three changes. If the current station becomes ineligible, choose the best remaining station immediately unless the limit is reached. An unavailable route is cleared rather than retained. Selecting a new destination starts a new advisory journey.

## Ranking and limitations

The 0–100 score is the weighted sum of normalized costs: travel 25%, modeled queue 25%, projected stock pressure 20%, availability 10%, projected demand 10%, distance 5%, capacity 5%. Travel is straight-line at an assumed 25 km/h, not a road ETA; queue is current observed demo queue multiplied by the assumed three-minute service interval, not live measured waiting time. Distance / 40 km, travel / 120 min, and queue / 60 min are capped at 1. Availability cost is 1 − charged/capacity; capacity cost is 1 − min(capacity/100,1).

The existing Python ML service supplies 120-minute synthetic demand forecasts in 15-minute intervals. The validated intervals are integrated until estimated arrival. The Python service predicts from the next interval boundary; its first bucket proxies an initial gap of at most 15 minutes. Stale (more than 15 minutes), malformed, non-synthetic or otherwise unavailable forecasts, and windows insufficient for estimated arrival, receive conservative full risk and demand costs. Stock pressure is (current queue + expected arrivals before arrival) / current charged, capped at 1. The risk bands are low below .65, watch at .65–1, high at or above 1, and unknown when forecasts are absent. This is a heuristic, not a calibrated probability. Projected charged count assumes no replenishment and clamps at zero. Existing demo locality centroids match the frontend geographic model; they are not verified facilities.

No production-grade navigation, route geometry, continuous GPS, traffic, battery SOC/range, real-time road conditions, or simulator event rescheduling is implemented here. Actual routing and feasibility require measured data and integration with the existing road planner. The advisory journey state is held by the client and is not a server-side reservation or trusted audit record.

## API

All routes use the existing authenticated session and request-verification header in production, and accept JSON POST requests:

- `/routing/recommendations`: `{"origin":{"lat":28.6328,"lon":77.2197},"radiusKm":20,"maxQueueMinutes":30}`
- `/routing/alternatives`: same input, returns identical ranked evidence and excluded stations.
- `/routing/reroute`: same criteria plus `"journey":{"stationId":"S01","rerouteCount":0,"lastRerouteAt":null}`.

Responses include the best candidate, remaining alternatives, forecast coverage, exclusion reasons, score components, policy and (on reroute) a keep/reroute/no-alternative decision. A successful search with no eligible candidates has null recommendation and empty alternatives. Unknown inputs return 400; unsupported routes/methods 404/405 where permitted by access control. All decisions are read-only.

## Verification

Run `cd backend && npm test` for ranking, forecast fallback, authenticated API, inventory immutability, reroute rules and existing backend regression tests. Run `cd frontend && npm ci && npm test && npm run build` for client integration and compile checks. The local execution environment used for this implementation had an incomplete npm cache, so frontend tests/build still need verification in a dependency-enabled environment.
