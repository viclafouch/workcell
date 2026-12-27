# End-to-end tests

- The suite runs against the dev server, whose request context is the fixture: a real worker harness of the core on TanStack's fake model, in a sandbox on the machine. No host, no database, no model key.
- The fixture runs its worker turn once per server, the first time a page watches that worker. A test that needs the turn as it happens goes in `worker-panel.spec.ts`, which runs first, and opens the page first.
- Reduced motion stays on: it keeps the suite fast.
- `.mobile.spec.ts` files run in WebKit on a phone, the others in Chromium on a desktop.
