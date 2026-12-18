# Intelligent routing map integration

The **Intelligent routing** workspace now places its forecast-aware ranked
candidates on the existing geographic station map. Pins use the coordinates
and charged counts from the ranking response, with numbered recommendation
badges and a selected/previewed destination outline. Select a destination by
clicking a ranked pin or its result card. Excluded stations remain in the
explicit exclusion list and are not plotted as eligible destinations.

## Road route preview

- Ranking continues to use the existing straight-line travel estimate,
  modeled queue, stock pressure and forecast costs. Road geometry and road
  ETA are a separate preview; they do not change the ranking.
- Choose **Show road route** to explicitly enable the existing OSRM-compatible
  route provider. Only synthetic demo locality coordinates are passed; there
  is no background location collection. When the selected destination changes
  or the engine reroutes, the preview follows the new destination. Hide it to
  stop route requests.
- A route request is scoped to its origin, destination and preview permission.
  Changing those inputs aborts stale requests; old geometry cannot reappear.
  When the engine reports no eligible active destination or the latest dashboard
  inventory no longer confirms availability, the route is removed.
- Missing/disabled/unavailable road services fall back to a labeled rough
  straight-line distance/time estimate. Identical origin/destination coordinates
  have a zero distance estimate and do not call the road provider.
- The operator **Unified intelligence** workspace includes the same read-only
  map for the chosen initial virtual allocation and advisory destination.

The existing configuration is unchanged: `VITE_ROUTING_BASE_URL` configures
the road endpoint (blank disables requests); `VITE_OSM_TILE_URL` configures
basemap tiles. Map pins are approximate demo locality coordinates, not verified
battery swapping facilities. Road times do not include live traffic. No
reservation, battery-range guarantee, live navigation, or inventory change
is implied. Public demo services are best effort; use an authorized provider
for production.

## Verification

```sh
cd frontend
npm ci
npm test
npm run build
```

Automated tests cover numbered markers, consent before route requests, updated
road geometry after a mocked reroute, stale-request cancellation, unavailable
destination clearing, malformed coordinates, and explicit road-service failure
fallback. Existing geospatial, driver, transfer preview and unified workflow
regressions remain in the suite. Road provider and map rendering dependencies
are mocked in the tests; live basemap/provider availability and browser layout
remain deployment-environment checks.
