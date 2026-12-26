# Paired synthetic routing benchmark

This experiment compares the existing intelligent ranking with the nearest **eligible** station. It reuses the unmodified routing engine and digital-twin station, charging, FIFO queue, disruption and seeded arrival primitives. It does not modify the live database, ML or optimization modules.

## Reproduce

From `backend/` (Node.js 22.5+):

```sh
node --test test/routingBenchmark.test.js
node scripts/routing-benchmark.js
```

The script prints per-trial results and weighted aggregates in JSON. Ten deterministic seeds are run for each of three scenarios; both policies receive the identical request list, initial inventory, charging configuration, event schedule, and eligibility rule. Origins are jittered synthetic locality centroids. The nearest policy orders eligible stations by Haversine distance; the intelligent policy uses the existing lower-is-better weighted cost. No future realized arrivals enter either decision. A static forecast proxy uses each origin's expected request count per 15 minutes; it is deliberately not the trained ML service.

Each scenario generates requests for 60 minutes and continues until all dispatched drivers are served or expire. A decision commits to a destination; the modeled journey uses the existing 25 km/h straight-line ETA rounded up to a minute. In-transit drivers do not reserve batteries or dynamically reroute in this experiment. Both policies filter offline, empty, over-radius and over-queue-limit stations at departure. The same 20-minute FIFO queue expiry and charging logic apply. The simulator asserts battery conservation and complete driver accounting. No route or swap is executed outside the simulation.

## Measured results (10 paired seeds per scenario)

| Scenario | Policy | Requests | Served | Success rate | Mean served wait (min) | Mean dispatched distance (km) | Stockout expirations | Offline expirations | No eligible station |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Balanced | Nearest | 529 | 516 | 97.54% | 0.37 | 0.88 | 13 | 0 | 0 |
| Balanced | Intelligent | 529 | 516 | 97.54% | 0.34 | 0.90 | 13 | 0 | 0 |
| Stock pressure | Nearest | 571 | 447 | 78.28% | 1.09 | 2.90 | 104 | 0 | 14 |
| Stock pressure | Intelligent | 571 | 446 | 78.11% | 0.83 | 2.96 | 67 | 0 | 57 |
| Outage | Nearest | 571 | 395 | 69.18% | 0.95 | 3.58 | 117 | 32 | 24 |
| Outage | Intelligent | 571 | 412 | 72.15% | 0.86 | 3.57 | 91 | 44 | 22 |

Success is served / all requested (including unassigned); waits are averaged over served drivers only, and distance over dispatched drivers only. Expired drivers are classified as offline, online but stockout, or other based on station state immediately before queue processing at their expiry minute. Unassigned drivers are separate failures, not silently discarded or counted as stockout expirations. Aggregates are pooled by driver, not simple means of per-trial averages.

Under stock pressure, the intelligent policy reduces stockout expirations but rejects more drivers at departure and serves one fewer driver overall. Under outage it serves 17 more drivers, but has more offline expirations. The balanced case has the same success rate. These results show trade-offs, not a universal improvement. Wait comparisons are conditional on service and may reflect selection differences. The test is evidence for initial station selection under fixed synthetic assumptions, not the trained ML model, live navigation, dynamic rerouting, all ten stations, or real-world outcomes. Future evaluation should include in-transit reroute costs, observed traffic, model forecast errors, and more scenarios.
