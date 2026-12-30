# Station Recovery Agent

This extends the existing SwapNexus maintenance workspace. The recovery agent uses
deterministic, explainable rules over reported symptoms and the network's simulated
station state. It does not control chargers or perform repairs.

## Workflow

1. An operator records a partner's observed symptoms in **Station maintenance**.
   The API validates the station and prevents duplicate open cases.
2. The agent creates an unconfirmed cause hypothesis, records evidence and urgency,
   and queues a suggested service team in SQLite. Hazard observations escalate to
   the emergency response desk. Follow local emergency procedures when needed.
3. Partners can record safe, non-contact observations through the operator.
   No opening equipment, handling damaged batteries or electrical repair is requested.
4. An operator assigns a qualified technician/team, starts work and records a work
   summary before requesting verification. Queue entries are local records; no
   external technician notification is sent.
5. An administrator records a qualified inspection attestation, notes and four
   inspection results. Closure also requires the station snapshot to be online
   with charged stock. Failed checks return the case to work in progress.
6. Driver routing excludes stations with open cases, offline stations and stations
   without charged stock. Alternatives are ranked by same zone then charged stock.
   The snapshot refreshes every 30 seconds; availability is not guaranteed.
7. Case events persist in SQLite and appear in the audit trail.

## Run

Follow the repository's normal setup in the root README. Use a provisioned operator
account for reporting and an administrator account for final verification.
The existing server already mounts the maintenance API. The updated role policy
allows drivers to read only the sanitized availability endpoint.

Run the backend tests with `cd backend && npm test`. Run frontend checks with
`cd frontend && npm test && npm run build` after installing dependencies.

### Demo

Report a power cut for S01, inspect its assessment and queued team, and open
Driver routing in a driver session to see S01 excluded. Assign a team, start work,
record the work summary, and request verification. As admin, record inspection
results and evidence. An unchecked result returns the case to work in progress.
After all checks pass and the station snapshot is online with charged stock,
verification closes the case and the station becomes eligible again.

## API additions

- GET /maintenance/availability — sanitized availability and alternatives for signed-in users
- POST /maintenance/faults/:id/checks — operator observation with check and result
- POST /maintenance/faults/:id/verify — admin attestation, inspectionNotes and boolean checks
- PATCH /maintenance/faults/:id — workflow transition; workNotes required for verification request

Existing authentication and mutation request protections apply. The station
snapshot is synthetic. In production, integrate signed fresh telemetry, an
authenticated partner/technician role, dispatch delivery and acknowledgements,
independent inspection evidence and the routing service's availability feed.
Other routing workspaces retain their existing behavior. A local queue entry is
not proof that a technician was notified or that a physical repair occurred.
