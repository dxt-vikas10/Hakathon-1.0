# Geospatial intelligence & driver experience

## Run
From the frontend directory, run `npm ci`, then `npm run dev`.
Open **Station network** for the interactive geographic map and transfer preview, or **Driver routing** to discover available stations and plan a route. The existing overview and simulation-lab schematics remain unchanged.

`npm test` runs deterministic Vitest model, route-provider, map-marker and driver interaction tests. `npm run build` type-checks and bundles the full frontend.

## Coordinate and inventory contract
Uses the existing network snapshot polling and station type. If supplied, each station may also have numeric WGS84 `lat` and `lon` fields; the adapter prioritizes those over the locality centroids for the existing S01–S10 demo stations. Centroids are approximate, not verified facilities. Invalid and unknown locations are excluded rather than placing them at (0,0). Existing schematic x/y values are never used as geographic coordinates. No backend changes are required for demo mode.

Nearest recommendations filter out offline and empty stations, then sort by unrounded Haversine distance, queue count and station ID. The radius is straight-line distance, not a road-distance or battery-range limit. Availability is snapshot-based and is not a reservation.

## Routing
Set optional Vite variables in `.env.local`:
- `VITE_API_BASE_URL`: existing backend network endpoint base.
- `VITE_ROUTING_BASE_URL`: OSRM-compatible endpoint (default: public OSRM demo at https://router.project-osrm.org). Set to an empty string to disable road requests. Configure a team-controlled or production-authorized routing service before deploying at scale. A route request sends waypoint coordinates to that service; no coordinates are sent to it until the user requests a route.
- `VITE_OSM_TILE_URL`: optional tile URL template, defaults to OSM standard tiles. Use an approved tile service for production; if changing provider, update attribution accordingly. Tile requests reveal map viewport to the provider.

Device location is opt-in and depends on browser permission and a secure context. The route adapter converts OSRM GeoJSON longitude/latitude into map latitude/longitude, converts meters to km and seconds to minutes, supports ordered multi-waypoint inputs, cancels stale requests and falls back to clearly labeled straight-line distance and an assumed 25 km/h estimate on service errors. Public OSRM is best-effort and does not provide live traffic. The fallback is not turn-by-turn navigation.

## Integration with optimization
No change to ML, simulation engine, optimizer or explainability code. The visualization consumes a transfer plan from an external caller, e.g.:

```tsx
import RedistributionMap from './geospatial/RedistributionMap';

<RedistributionMap stations={snapshot.stations} transferPlan={[
  { from: 'S01', to: 'S05', amount: 4 },
  { from: 'S03', to: 'S02', amount: 2 }
]}/>
```

This is the same `{from,to,amount}` shape as the existing backend simulation's transfer plan. Multiple directed links appear together with quantities in the list/tooltips; users can select a leg and request its road geometry and ETA. Missing, self-referential, and nonpositive/fractional transfer legs are skipped. Passing a plan makes it read-only. Without one, users can manually draft/remove transfers for visualization; neither mode dispatches vehicles, checks inventory feasibility or changes inventory. Real optimization output should be supplied after integration and validated by the optimization engine.

Reusable exports: `locateStations`, `rankStations`, `resolveTransfers`, `haversine`, and `planRoute(waypoints, options)`. For integration, call `planRoute` with ordered waypoints; it returns geometry, distanceKm, minutes and source ('road' or 'estimate'). These are transport estimates, not optimization decisions.

## Verification scope
Unit and jsdom interaction tests mock routing and map rendering dependencies, so they do not depend on public services. Manually verify live OSM tiles, OSRM availability, device GPS and phone layouts in the deployment environment.
