---
status: accepted
---

# Public Site Hosting, Public Facade, and Domain Admission Boundary

Pi Roam is built as an authenticated personal/team environment whose HTTP host allowlist and Chord RPC surfaces are not hardened to terminate anonymous internet traffic directly. When a Site has visibility `public`, we decided to serve all unauthenticated traffic exclusively through an external **Delivery Target** (`static-deploy` or `edge-proxy`), default `publicInteraction` to `"read-only"`, require any opt-in `"public-guide"` endpoint to bind strictly to a zero-tool, read-only **Public Facade** isolated from the Site's **Backstage**, tools, and secrets, and emit an explicit Admin handoff record on `bind-domain` approvals rather than mutating `pi.public-address` automatically.

## Considered Options

- **Serve public bundles and public agents directly from Pi Roam:** Rejected because exposing raw Pi Roam to anonymous callers couples public blast radius, prompt injection, and DNS-rebinding exposure directly to private Backstage state and agent tools.
- **Public sites strictly static with zero visitor interaction:** Rejected because interactive demos and portfolio/client previews legitimately need opt-in guest upgrades (`invite-backstage`) or constrained public Q&A (`public-guide`).
- **Auto-mutate `pi.public-address` when an Admin clicks Approve on `bind-domain`:** Rejected because keeping the plugin zero-privilege over HTTP host admission avoids privilege coupling across plugins and makes every domain exposure an intentional Admin step.

## Consequences

- `internetmatt.sites` stays authenticated-only and owns the Site registry, Backstage collaboration, and click-gated Proposal lifecycle; it never receives anonymous public traffic.
- Prompt injection against a `public-guide` experience cannot reach Backstage annotations, private Scopes, Pi tools, or credentials because the Public Facade has no access to them by construction.
- Promoting a Site to a custom public domain requires an explicit two-step boundary: click-approve the Proposal in `internetmatt.sites`, then apply the recorded host admission in `pi.public-address` (or deploy to the chosen external Delivery Target).
