# Station Recovery Agent

An explainable, simulation-backed recovery workflow for the SwapNexus workspace.
The agents recommend actions and coordinate local records. They never control
physical equipment or perform repairs.

## Capabilities

| Component | Behavior |
| --- | --- |
| Telemetry agent | Detects simulated power, charger, battery and safety faults and opens a case. |
| Triage agent | Records an unconfirmed cause, urgency and safe, non-contact partner observations. |
| Dispatch agent | Selects an available team by skill, zone and capacity. Unstaffed cases remain queued for manual assignment. |
| SLA agent | Escalates unacknowledged tasks after five minutes and records the event once. |
| Routing agent | Excludes open incidents, unhealthy stations and stations without charged stock. Alternatives favor the same zone and available stock. |
| Verification agent | Requires fresh post-work simulated telemetry and an administrator's qualified-inspection attestation, four passing checks and notes. |
| Impact dashboard | Shows open and verified cases, mean recovery time, open case minutes and driver advisory acknowledgements. |

The operations dashboard refreshes every 15 seconds. The simulated feed retains its
last state and refreshes timestamps on each server tick. A driver availability
snapshot refreshes every 30 seconds. SQLite stores cases, telemetry, assignments,
acknowledgements and audit events.

## Run and test

Follow the root README for installation and startup. Sign in with the existing
operator, administrator and driver accounts as appropriate. The backend requires
a Node version supporting `node:sqlite`.

- Backend tests: `cd backend && npm test`
- Frontend checks: `cd frontend && npm test && npm run build`

## Five-minute demonstration

1. Open Station recovery as an operator. Emit a power outage for S01 in the telemetry simulator.
2. Show the generated case, likely cause, assigned team and audit trail. Expand technician workload to change team availability.
3. Open driver routing in a driver session. Show the excluded station, alternatives and advisory acknowledgement.
4. Record team acknowledgement, start work and enter the work summary. Request verification.
5. As admin, try verification before a recovered reading. The case returns to work in progress.
6. Request verification again after recording the work summary. Emit a recovered reading after work has started, then record the qualified inspection, all four passing checks and evidence. The case closes and the station becomes eligible if its base availability and stock permit.
7. Review impact metrics and the case audit trail. To demonstrate SLA escalation, leave an unacknowledged task open for more than five minutes.

## API overview

- `POST /maintenance/simulator/events` — operator or admin; stationId and scenario.
- `GET /maintenance/operations` — operator or admin; simulated telemetry, roster and metrics.
- `PATCH /maintenance/technicians/:id/availability` — operator or admin; boolean available.
- `POST /maintenance/faults` — report a fault. `GET /maintenance/faults` lists cases.
- `POST /maintenance/faults/:id/checks` — record a safe observation.
- `POST /maintenance/faults/:id/assign` and `/acknowledge` — assign and record team acknowledgement.
- `PATCH /maintenance/faults/:id` — start work or request verification with workNotes.
- `POST /maintenance/faults/:id/verify` — admin inspection attestation, notes and checks.
- `GET /maintenance/availability` — sanitized routing availability and alternatives.
- `POST /maintenance/advisories/ack` — driver acknowledgement of an incident advisory.

Existing session authentication and mutation protections apply.

## Limits and production integration

Telemetry, technician roster and dispatch are simulated. Acknowledgement is
recorded by an operator on the team's behalf. No SMS, technician notification or
physical repair is performed. Inspection attestation is recorded, not independently
validated. Case minutes are a proxy for downtime and acknowledgements measure
engagement, not confirmed visits avoided. Production use needs authenticated device
telemetry, technician and partner identities, dispatch delivery, independently
verified inspection evidence and integration with the live routing service.
