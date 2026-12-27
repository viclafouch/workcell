# End-to-end tests

- The fixture runs its worker turn once per server, the first time a page watches that worker. A test that needs the turn as it happens goes in `worker-panel.spec.ts`, which runs first, and opens the page first.
