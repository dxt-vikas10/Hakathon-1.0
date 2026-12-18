# Battery redistribution integration

Run an optimization benchmark, an operations risk review or the unified intelligence review to inspect the actual virtual exchange candidate. All three use the same read-only map component with optimizer-provided legs and candidate charged inventory. The decision API exposes the initial baseline and candidate allocations, including depleted counts; these are not live inventory snapshots.

The comparison table shows demand, charged and depleted counts before and after the candidate, plus the charged count of the selected policy. A rejected candidate is explicitly labeled, and a zero-transfer candidate shows no links. The frontend replays each exchange and checks conservation and inventory consistency before plotting it. A charged transfer is paired with the same quantity of depleted batteries returning.

Select an exchange to request an optional road-route preview. Demo station coordinates are approximate locality centroids. Road geometry, travel costs, traffic, transport capacity, charging compatibility and real dispatch are not part of the optimization benchmark. Nothing writes live battery inventory.

Tests: run `npm test` in backend and frontend, and `npm run build` in frontend.
