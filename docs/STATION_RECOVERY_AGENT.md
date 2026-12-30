# Station Back in Service

SwapNexus coordinates a simulated station incident from detection through qualified
work and verified closure. The system uses explainable rules and local SQLite
records. It does not operate equipment or contact real technicians.

## Workflow

1. An operator emits a simulated fault, or a scoped station partner reports one.
2. Triage records a hypothesis and safe, non-contact observations. A critical
   hazard pauses prior work and routes the case to a safety-qualified team.
3. Dispatch selects a team by skill, zone, availability and capacity. Its
   authenticated technician sees the assignment in their inbox and accepts it.
   Inbox retrieval and acknowledgement are recorded separately.
4. The technician starts work and submits a work summary or a text report.
   Unavailable teams are replaced or the case remains queued. Reassignment keeps
   the original incident SLA deadline.
5. Drivers see compatible alternatives ranked by approximate travel and queue
   time. The swap endpoint rejects stations under an open incident.
6. An administrator records qualified inspection results. Closure requires all
   checks, fresh post-work simulated telemetry and an online station with stock.
   Failed verification returns the case to work in progress.

A simulated reading keeps its original timestamp. Stale readings block routing
and trigger a connectivity case on the next 15-second server tick. Additional
faults can pause work for retriage. Existing open cases without task records
are requeued at startup for a new qualified work record.

## Run locally

Follow the root README and run `python scripts/start.py --setup` for first-time
setup, then `python scripts/start.py`. Use Node 22.5+ and the Python version
specified by the launcher.

Provision accounts against the same database used by the backend. The CLI reads
`AUTH_ACCOUNT_PASSWORD` from the environment. Keep passwords out of source
control and shell history. Example for a Bash shell

```bash
cd backend
read -s -p "Account password: " AUTH_ACCOUNT_PASSWORD; echo
export AUTH_ACCOUNT_PASSWORD
npm run provision-user -- operator demo-operator Demo Operator
npm run provision-user -- admin demo-admin Demo Admin
AUTH_TECHNICIAN_ID=T01 npm run provision-user -- technician demo-tech Demo Technician
AUTH_STATION_ID=S01 npm run provision-user -- partner demo-partner Demo Partner
unset AUTH_ACCOUNT_PASSWORD
```

Use distinct passwords for real deployments. Public signup creates driver
accounts only. Technician IDs are T01–T04. Each partner account is scoped to one
station. Existing account and session records are preserved by the role migration.

## Judge walkthrough

1. Sign in as operator, open Station maintenance and emit a power outage at S01.
2. Show the incident, team selection, SLA and audit trail. Attempt a swap through
   the station API and observe the incident lock.
3. Sign in as the assigned technician in a separate browser profile. Accept the
   inbox task, start work and submit a work summary.
4. Open driver routing in a driver session. Select a battery type and show the
   distance and queue estimates for compatible alternatives.
5. As admin, attempt verification without a recovered reading. The case returns
   to work in progress. Have the technician submit the follow-up work.
6. Emit a recovered reading after work started. Ensure the base station is online
   with charged stock, then record all inspection checks and evidence as admin.
7. Show the verified case, audit history and impact dashboard. The comparison
   panel exposes the fixed assumptions behind its modeled results.

The simulator also supports charger and battery faults, safety alerts and stale
readings. Use a previously emitted reading for the stale scenario.

## Tests

- Backend `cd backend && npm test`
- Frontend `cd frontend && npm test && npm run build`

Tests cover incident locks, scoped access, role migration, SLA preservation,
reassignment, stale and inconsistent evidence, hazard pauses and recovery.

## Scope and limitations

Telemetry, compatibility profiles, technician teams and travel estimates are
synthetic. In-app inbox delivery is recorded when the technician fetches it.
Inspection is an administrator's attestation. The benchmark compares fixed
assumed dispatch delays under identical travel, repair and inspection durations.
Modeled visits avoided are illustrative and are not observed field outcomes.

Production deployment needs authenticated device feeds, independently verified
inspection evidence, real compatibility and road/traffic data, operational
notification delivery, access reviews and integration with Battery Smart systems.
