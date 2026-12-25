# Sites

A portable, zero-secret **Pi Roam** plugin for managing **local**, **private**, and **public** domain-backed Sites with scoped **Backstage** multiplayer, fail-closed **Proposals**, `pi.public-address` Admin handoffs, and `site.descriptor.v1` JSON import/export.

See `docs/sites-multiplayer-spec.md`, `GLOSSARY.md`, and `docs/adr/0001-public-site-hosting-and-facade-boundary.md`.

## Key Invariants

- **Scope isolation (`home` vs. `work`):** Separate `SitesBoard` things per Scope; non-person `agent` and `session` members bind to a single Scope.
- **Public hosting boundary:** Raw Pi Roam never serves anonymous public traffic; `public` Sites declare an external Delivery Target (`static-deploy` or `edge-proxy`), and `public-guide` requires a credential-free `https://` Public Facade outside `/_pi-roam/`.
- **Fail-closed Proposals:** Editing a Site supersedes open `pending` Proposals; only a `person` member's explicit click can approve. Approving `bind-domain` emits an Admin handoff checklist instead of auto-mutating `pi.public-address`.
- **Two-tier annotations:** `internal` annotations require `participant`+ (`manage` tick) and are never readable by `viewer` guests.

## Install locally

```sh
pi-roam plugin install ./plugins/internetmatt-sites
```

## Verify

```sh
npm run check
npm test
```
