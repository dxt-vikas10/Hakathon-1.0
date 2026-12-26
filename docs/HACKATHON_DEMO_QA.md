# Hackathon demo readiness

- Public preview (GitHub Pages) uses synthetic browser-local station snapshots, not the Node/Python stack. Intelligent routing now explicitly supports a conservative local ranking with no trained forecast, including a local outage and reroute demonstration. The authenticated API path is unchanged and never falls back to demo data.
- Existing Framer Motion is reused for ranking cards; reduced-motion preferences are honored. No new frontend dependency or replacement of the existing dashboard.
- Browser acceptance workflow starts disposable Docker services and tests driver signup, login/logout, authenticated recommendation, map presence, route reassessment and horizontal overflow at desktop and mobile sizes. Only generated local test accounts are used.
- Full public hosting still requires an authorized HTTPS Docker host with persistent SQLite storage and the production origin configured as documented in DEPLOYMENT.md. GitHub Pages is not a full-stack deployment.
- Other server-dependent screens in the static preview still require the backend; use the verified isolated local stack for a complete judges' walkthrough.
