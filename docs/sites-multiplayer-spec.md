# Local, Private, and Public Domain Sites with Agent Multiplayer (`internetmatt.sites`)

**Status:** Accepted (Rounds 1–3 settled; Waves S1–S2 + portable JSON import/export implemented)  
**Target Plugin:** `plugins/internetmatt-sites/` (`internetmatt.sites`)  
**Glossary:** [GLOSSARY.md](../GLOSSARY.md)  
**ADR:** [0001-public-site-hosting-and-facade-boundary.md](./adr/0001-public-site-hosting-and-facade-boundary.md)

---

## 1. Goals and Non-Goals

### Goals
- Bring **local**, **private**, and **public** domain-backed **Sites** into Pi Roam as first-class Chord things (`internetmatt.sites`).
- Give every Site a single authenticated **Backstage** where **Backstage Members** (`person`, `agent`, or `session`, with optional `role`) share presence, active route, annotations, and **Proposals**.
- Reuse Pi Roam's native primitives instead of inventing parallel auth or host registries:
  - `pi.public-address` for DNS-rebinding-safe `Host` admission (Admin tick required).
  - `pi.radius` (`pi-server.host.v6`) for optional authenticated remote access (*"the Pi decides, Radius mirrors"*).
  - Existing fork plugins: `internetmatt.spot` (domains + consent), `internetmatt.slack-bridge` (channel bindings + OpenShell egress approvals), and `internetmatt.voice` (PTT/barge-in + local Gemma lead).
- Enforce strict **Scope** (`home` vs. `work`) isolation using separate `SitesBoard` things under one portable descriptor contract (`site.descriptor.v1`).

### Non-Goals
- No hardcoded personal domains, homelab hostnames, LAN/Tailscale IPs, work tenant IDs, or private paths in the public fork.
- No bundled reverse proxy, DNS manager, TLS certificate issuer, or bot-token storage inside the plugin.
- No unauthenticated public traffic terminated directly by raw Pi Roam, and no anonymous access to tools, Backstage state, or secrets.

---

## 2. System Topology and Plane Separation

```mermaid
flowchart LR
  subgraph Control["External Control Planes (Optional)"]
    HomeCP["Home Control Plane (SSD Manifest Import/Export)"]
    WorkCP["Work Control Plane (Org Preview Catalog & Slack Approval Bridge)"]
  end

  subgraph DataPlane["Pi Roam Data Plane (Authenticated Only)"]
    HomeBoard["SitesBoard (Scope: home)"]
    WorkBoard["SitesBoard (Scope: work)"]
    Spot["internetmatt.spot (Domains & Consent Gate)"]
    Voice["internetmatt.voice (PTT, Barge-In, Local Gemma Lead)"]
    Slack["internetmatt.slack-bridge (Channels & OpenShell Approvals)"]
    PubAddr["pi.public-address (Host Admission, Admin Tick)"]
    Radius["pi.radius (Optional Remote Identity & Guest Access)"]
  end

  subgraph Delivery["External Public Delivery Targets"]
    Static["static-deploy (CDN / Static Host)"]
    Proxy["edge-proxy (TLS, WAF, Rate Limits)"]
    Facade["Public Facade (Zero-Tool Read-Only Endpoint)"]
  end

  subgraph Tiers["Site Visibility Tiers"]
    Local["Local (127.0.0.1 / localhost / *.localhost)"]
    Private["Private (HTTPS via Radius / VPN / Org Proxy)"]
    Public["Public (HTTPS Custom Domain via Delivery Target)"]
  end

  HomeCP --> HomeBoard
  WorkCP --> WorkBoard
  HomeBoard --> Spot
  WorkBoard --> Spot
  HomeBoard --> Voice
  WorkBoard --> Slack
  HomeBoard --> PubAddr
  WorkBoard --> PubAddr
  HomeBoard --> Radius
  WorkBoard --> Radius
  HomeBoard --> Local
  WorkBoard --> Local
  HomeBoard --> Private
  WorkBoard --> Private
  Static --> Public
  Proxy --> Public
  Facade --> Proxy
```

- **Control planes stay external and optional.** Home and Work catalogs enter and leave via pure JSON adapters matching `site.descriptor.v1`.
- **Separate `SitesBoard` things enforce Scope isolation.** `home` and `work` boards hold independent Chord role assignments, Radius sharing sets, and approval channels.
- **Public traffic stays outside raw Pi Roam.** See [ADR-0001](./adr/0001-public-site-hosting-and-facade-boundary.md).

---

## 3. Site Visibility Tiers, Public Interaction, and Security Invariants

| Tier | Addressing & Transport | Auth & Exposure Boundary | Backstage & Public Behavior |
| --- | --- | --- | --- |
| **Local** | `127.0.0.1`, `localhost`, or `*.localhost` (`http://` allowed) | Loopback only; zero external reachability; never added to `pi.public-address` | Full local Backstage (`person`, `agent`, `session` in same Scope) |
| **Private** | Org, VPN, or Radius domain (`https://` required) | `Host` admitted via `pi.public-address` or Radius relay (`pi-server.host.v6`); gated by live Pi roles (`viewer`, `participant`, `editor`) | Authenticated team + scoped `agent`/`session` members collaborate in the Site's Backstage |
| **Public** | Custom public domain (`https://` required) served via an external **Delivery Target** (`static-deploy` or `edge-proxy`) | Raw Pi Roam never serves anonymous public traffic; `bind-domain` approvals emit an explicit Admin handoff for `pi.public-address` | Public interaction governed by explicit `publicInteraction` mode (default `"read-only"`); Backstage stays strictly authenticated |

### `publicInteraction` Modes (Public Sites Only)
| Mode | Anonymous Public Visitor | Authenticated Team / Invited Guest |
| --- | --- | --- |
| **`read-only`** *(default)* | Sees only the published Site | Collaborates in the Site's Backstage |
| **`invite-backstage`** | Sees the published Site plus an optional invite link | Upgrades into a Radius/Pi guest admission (`viewer` or `participant`) |
| **`public-guide`** | Interacts strictly with a zero-tool, read-only **Public Facade** (published context bundle only, edge rate-limited) | Collaborates in the isolated Backstage (completely unreachable from the Public Facade) |

### Preview Layout
- The Backstage defaults to a **side-by-side split pane**: a sandboxed iframe preview when the Site allows framing, plus a clean external-open fallback card when `X-Frame-Options: DENY` or `frame-ancestors 'none'` blocks embedding. Shared route, annotations, and Proposals remain available in both modes.

### Hard Invariants (Fail-Closed)
1. **No non-loopback plaintext:** `private` and `public` Sites reject `http://` and `ws://`.
2. **No embedded credentials:** Any URL with `username` or `password` components is rejected.
3. **Zero-privilege host admission:** `internetmatt.sites` never mutates `pi.public-address` directly; approving a `bind-domain` Proposal records an explicit Admin handoff checklist.
4. **Public Facade blast-radius wall:** `"public-guide"` has zero tool access, zero Backstage reads, and zero secret access by construction.
5. **External document ≠ live app proof:** Loading an iframe or reading an entry document proves transport arrival only, not application health or authorization.

---

## 4. Portable Site Surface Descriptor (`site.descriptor.v1`)

One JSON contract represents every **Site** across **Scope** boundaries without coupling the fork to any private manifest format.

```json
{
  "schema": "site.descriptor.v1",
  "id": "docs-preview",
  "title": "Docs Preview",
  "scope": "work",
  "visibility": "local",
  "domain": "localhost",
  "entryUrl": "http://127.0.0.1:4321/",
  "renderMode": "iframe",
  "publicInteraction": "read-only",
  "deliveryTarget": null,
  "publicFacadeUrl": null,
  "embedPolicy": {
    "sandbox": ["allow-scripts", "allow-same-origin"],
    "referrerPolicy": "no-referrer"
  },
  "navigation": {
    "allowPath": true,
    "allowHash": true,
    "allowQueryKeys": ["filter", "tab"]
  }
}
```

### Field Reference
| Field | Type / Values | Notes |
| --- | --- | --- |
| `schema` | `"site.descriptor.v1"` | Exact version tag for import/export validation |
| `id` | `^[a-z0-9][a-z0-9._-]{0,63}$` | Stable Site identifier |
| `title` | `string` (1–80 chars) | Control-char stripped display title |
| `scope` | `"home" \| "work"` | Hard isolation partition (one `SitesBoard` per Scope) |
| `visibility` | `"local" \| "private" \| "public"` | Governs transport, auth, and Delivery Target rules |
| `domain` | lowercase hostname (`:port` optional) | Must match `pi.public-address` `Host` grammar; loopback only for `local` |
| `entryUrl` | URL string | `http(s)://` with no credentials; `https://` required for `private`/`public` |
| `renderMode` | `"iframe" \| "external"` | Side-by-side sandboxed iframe (default) or external-open card |
| `publicInteraction` | `"read-only" \| "invite-backstage" \| "public-guide"` | Default `"read-only"`; meaningful on `public` Sites only |
| `deliveryTarget` | `"static-deploy" \| "edge-proxy" \| null` | Required on `public` Sites |
| `publicFacadeUrl` | `https://` URL string \| `null` | Zero-tool Public Facade endpoint when `publicInteraction` is `"public-guide"` |
| `embedPolicy` | `{ sandbox, referrerPolicy }` | Strict allowlist; defaults to `referrerPolicy: "no-referrer"` |
| `navigation` | `{ allowPath, allowHash, allowQueryKeys }` | Explicit forwarding allowlist beneath the Site entry |

### Fail-Closed Validator Rules
- Reject `..` path traversal segments and absolute/protocol-relative redirect targets (`//evil.example`).
- Reject double-encoded path separators (`%2f`, `%5c`, `%252f`, `%255c`, case-insensitive).
- Reject embedded URL credentials (`user:pass@host`) and non-`http(s)` schemes (`javascript:`, `data:`, `file:`).
- Forward **only** query keys explicitly listed in `navigation.allowQueryKeys`.
- Always reject sensitive query keys regardless of allowlist: `token`, `key`, `auth`, `secret`, `sig`, `signature`, `cookie`, `session`, `access_token`, `id_token`.
- Reject `http://` when `visibility` is `"private"` or `"public"`, and reject non-loopback hosts when `visibility` is `"local"`.

---

## 5. Backstage & Proposal Contract (`internetmatt.sites`)

### Chord State (`thingValue`, kebab-case keys, one `SitesBoard` per `Scope`)
| Key | Schema | Purpose |
| --- | --- | --- |
| `scope` | `oneOf("home", "work")` | Immutable Scope binding for this board |
| `sites` | `arr(SiteDescriptorSchema)` | Registered Site descriptors (capped at 64) |
| `active-site-id` | `str()` | Currently focused Site |
| `active-path` | `str()` | Validated shared path/query/hash forwarded to Backstage Members |
| `members` | `arr(BackstageMemberSchema)` | Active members (`id`, `label`, `kind: "person" \| "agent" \| "session"`, `role`, `scope`, `activePath`, `lastSeenAt`) |
| `annotations` | `arr(BackstageAnnotationSchema)` | Notes tied to `(siteId, path, authorId, authorKind, text)` |
| `proposals` | `arr(ProposalSchema)` | Staged changes (`status: "pending" \| "approved" \| "denied" \| "superseded"`) |
| `admin-handoffs` | `arr(DomainHandoffSchema)` | Explicit Admin checklists emitted when a `bind-domain` Proposal is approved |
| `last-audit` | `SiteAuditSchema` | Latest consent/validation outcome (non-nullable closed object) |

### Proposal Lifecycle
1. `agent` and `session` **Backstage Members** may only stage `pending` Proposals (`content-edit`, `promote-visibility`, `bind-domain`).
2. Any edit to the target Site automatically marks open `pending` Proposals on that Site as **`superseded`**.
3. Only a **`person`** member's explicit **`click`** transitions `pending` → `approved` (never `spoken` or `typed`).
4. Approving `bind-domain` records an explicit **`admin-handoffs`** entry for `pi.public-address` without auto-mutating HTTP host admission.

### Fail-Closed Authority Matrix
| Actor / Input Channel | Read & Navigate | Annotate | Stage Proposal | Approve Content Edit | Promote Visibility / Bind Domain |
| --- | --- | --- | --- | --- | --- |
| Anonymous public visitor | Public Site (+ Public Facade if enabled) | Denied | Denied | Denied | Denied |
| `internetmatt.voice` (`spoken`) | Allowed (read-only) | Draft only | Denied | Denied | Denied |
| `agent` or `session` (same Scope only) | Allowed | Allowed | Allowed (`pending`) | Denied | Denied |
| `person` (`typed` in chat) | Allowed | Allowed | Allowed | Deny only | Denied |
| `person` (`click` in Pi Roam / Slack Block Kit) | Allowed | Allowed | Allowed | Allowed (`participant`+) | Allowed (`admin`; emits `pi.public-address` handoff) |

---

## 6. Scope Isolation

- Each `SitesBoard` belongs to exactly one **Scope** (`home` or `work`).
- Every non-person **Backstage Member** (`agent` or `session`) is bound to a single **Scope**; `joinBackstage` fails closed on Scope mismatch. A `person` may switch between their separate `home` and `work` boards.
- **Credential brokers stay separate:** `home` uses local/personal credentials; `work` uses brokered runtime credentials.
- **Approval channels stay separate:** `work` visibility/egress approvals route through `internetmatt.slack-bridge` Block Kit buttons; `home` approvals stay in Pi Roam (`internetmatt.spot` / `internetmatt.sites`).
- **Automated public hygiene:** `scripts/check-public-hygiene.mjs` scans `GLOSSARY.md`, `docs/`, `plugins/`, and `extensions/`.

---

## 7. Phased Build Waves (S1–S3)

| Wave | Scope | Acceptance Criteria | Verification (100% Sandboxed) |
| --- | --- | --- | --- |
| **S1** | Pure `site.descriptor.v1` validator, route/query sanitizer, Scope-isolation guards, Proposal state machine (auto-supersede), and unit tests in `plugins/internetmatt-sites/` | Rejects traversal, double-encoded separators, credentials, sensitive query keys, plaintext off-loopback, cross-Scope non-person joins, and non-click approvals | `node scripts/check-public-hygiene.mjs`, `plugin check`, pure unit tests |
| **S2** | Chord `SitesBoardKind` server + web facets: per-Scope board, side-by-side split-pane preview (iframe or external-open card), Backstage Member presence, annotations, Proposal queue, and `pi.public-address` Admin handoffs | `Viewer` read-only; `spoken` and `typed` approvals fail closed; `click` approves Proposals; editing a Site supersedes pending Proposals; zero auto-mutation of `pi.public-address` | `kindServer` tests, `npm run check` |
| **S3** | Portable JSON import/export adapters (Home SSD manifests & Work preview catalogs → `site.descriptor.v1`), Slack Block Kit promotion handoff (`internetmatt.slack-bridge`), and read-only Voice Lead co-navigation (`internetmatt.voice`) | Round-trip import/export strips paths/secrets and never escalates visibility; Voice Lead stays read-only; promotion emits Block Kit preview | Sandboxed adapter + integration tests, zero live sockets required |

---

## 8. Settled Decisions (Round 3)

1. **Import safety & non-escalation (Q10):** Imports fail closed on Scope mismatch, strip unknown fields, and forbid escalating an existing Site's `visibility` (promotions require a click-approved **Proposal**).
2. **Annotation tiers for invited `viewer` guests (Q11):** Backstage annotations are split into `internal` (`participant`+ tick only) and `shared` (`viewer`+ visible), defaulting new annotations to `internal`.
3. **Stale Backstage Member presence (Q12):** Record `lastSeenAt` on join/heartbeat, mark expired members offline (15 min for `session`, 60 min for `agent`), and prune stale `session` rows lazily on write with zero background daemons.
4. **Strict `Delivery Target` / `Public Facade` config validation (Q13):** Reject non-`"none"` `deliveryTarget`, non-`"read-only"` `publicInteraction`, or non-empty `publicFacadeUrl` on `local`/`private` Sites; require credential-free `https://` `publicFacadeUrl` with no `/_pi-roam/` path when `publicInteraction === "public-guide"`.
