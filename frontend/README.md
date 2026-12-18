# SwapNexus AI — Motion frontend

A standalone React + TypeScript + Vite prototype for an EV swapping network. Uses Framer Motion, Lucide icons, CSS motion graphics and animated SVG network diagrams. No Git operations are required.

## Run on your laptop (Windows / macOS / Linux)
1. Install Node.js 22 LTS or a compatible newer LTS from https://nodejs.org/ if not installed.
2. Extract the ZIP to a separate local folder (e.g. Desktop/swapnexus-motion).
3. In VS Code select File > Open Folder and select `swapnexus-motion` (the folder containing `package.json`).
4. Open Terminal > New Terminal. Run:

```sh
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173). Internet is needed for the first dependency install. If Windows PowerShell blocks npm.ps1, use `npm.cmd install` and `npm.cmd run dev` or switch the VS Code terminal to Command Prompt. To stop the server press Ctrl+C.

Production check: `npm run build` then `npm run preview`.

## Features
- Six pages with animated transitions, responsive sidebar and live demo counters.
- CSS orbital battery motion graphic, SVG pulses and moving network particles; schematic, not a real map.
- Live synthetic inventory updates every four seconds, pause/resume, alert drawer, station filters and CSV export.
- Interactive illustrative forecast chart, inventory cards and route ranking.
- Scenario lab with demand surge, station outage and shortage; baseline versus greedy inventory redistribution computed on an identical snapshot.

## Source layout
- `src/App.tsx`: UI, page navigation, components and interactions.
- `src/styles.css`: responsive styling and CSS animations.
- `src/services/network.ts`: types, local demo data, simulation and optional API adapter.
- `src/main.tsx`: entry point.

## Integration with teammates
The app runs in demo mode by default. No accounts, keys, database or backend required. Once a backend exists, agree on the API contract first. Copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL=http://localhost:8000` (or the team's URL). Restart Vite. It will poll `GET /network` every four seconds. The backend must permit the frontend origin using CORS. Example response:

```json
{"timestamp":1797033600000,"stations":[{"id":"S01","name":"Connaught Place","zone":"Central","x":51,"y":43,"charged":22,"capacity":40,"demand":15,"queue":3,"online":true}]}
```

Coordinates x/y are schematic percentages, not longitude/latitude. The network links use the demo station ordering; replace with backend-provided topology for production. Timestamp is Unix milliseconds. Use nonnegative values and charged <= capacity. Never put secrets in VITE_* variables (they are public in the browser). When an API request fails, an error is shown and the last snapshot is retained. The initial placeholder is synthetic until the first successful API response. No actual optimizer, trained model or live EV telemetry is connected; routing uses schematic distances, forecasts are illustrative, and simulations assume instant inventory transfers without costs or compatibility constraints. Do not represent these as real Battery Smart data or production performance.

Do not overwrite teammates' files or push directly to the shared main branch. When the team agrees on framework and layout, create a feature branch and add only the agreed frontend files; review through a pull request. This ZIP does not contain a Git repository or perform pushes.

## Verification
The source was syntax-checked and the simulation tested with Node. A full React build and browser test require installing dependencies; npm registry access was unavailable in the creation environment. Run the production check above after installing locally.

## Phase 1 stabilization changes
- Demo telemetry permits zero charged batteries and leaves offline stations unchanged.
- Pause control clarifies that API mode pauses dashboard polling only, not the backend.
- Three direct demo inventory checks passed with Node 22.16.0. Full build/browser verification remains pending (npm dependencies not cached in the review environment).
- API integration remains limited to the existing network snapshot endpoint.

## Network optimization

Open the **Network optimization** workspace page after starting both the Node
backend and the Python ML service. It uses the same simulated station configuration
as the Digital Twin and calls `POST /optimization/run`.

Adjust the initial charged inventory, forecast horizon, transfer budget, seed,
number of trials, and optional first-15-minute disruption, then run the benchmark.
The result distinguishes the static forecast-based allocation from measured
synthetic service metrics across paired seeds, including ties and regressions.
The original live/demo network and the geospatial module are not modified; the
exchange plan is virtual and does not calculate routes or real transport costs.

`npm test` runs the component and service tests (including request configuration,
stale result clearing, backend errors and malformed responses).

## Operations intelligence

With the Python and Node services running, open **Operations intelligence**.
Configure the virtual network and generate a risk review. The UI shows
prioritized baseline alerts, candidate risk frequencies, evaluated redistribution
trade-offs, and per-seed evidence. Station advisories are not separately
evaluated; no automatic dispatch or route changes occur.
See [Phase 6 documentation](../docs/DECISION_INTELLIGENCE.md).
