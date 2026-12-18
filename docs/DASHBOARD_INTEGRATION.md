# Dashboard integration

An operator or admin can run the shared 120-minute intelligence review directly from Overview, or configure it in Unified intelligence. The two views share one in-memory controller and the same authenticated POST /intelligence/review response. Opening the detailed review does not trigger a second forecast or benchmark. Navigating between tabs preserves the configuration and completed result; edits and failed reruns clear it. The review is not saved across sign-out or page refresh.

The dashboard shows forecast interval totals, baseline risk alerts, candidate/selected virtual exchanges, selected charged counts and risk, served-driver counts, and the routing recommendation. Workspace shortcuts open separate tools for individual experiments; View full review opens the exact same evidence, maps and trial results.

The network snapshot (API simulation or local demo) is separate from the two-station synthetic intelligence scenario. No real inventory updates, driver reservations, or physical dispatch occur. A failed request shows an error rather than fabricated values.

Verification: npm test in frontend and backend; npm run build in frontend.
