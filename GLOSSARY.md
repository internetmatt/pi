# Internet Matt Pi Roam Extensions

Portable domain shell, local voice lead, approval bridges, and multiplayer site hosting built on Pi Roam for independent home and work use.

## Language

**Scope**:
An isolated operational boundary (`home` or `work`) with its own board, roles, credentials, and member eligibility; non-person members belong to exactly one Scope.
_Avoid_: Profile, tenant, workspace

**Site**:
An addressable web surface (`local`, `private`, or `public`) together with its embed policy and allowed navigation contract.
_Avoid_: App tile, page, tab

**Backstage**:
The single authenticated multiplayer space attached to a Site where people, agents, and sessions share presence, navigation, annotations, and proposals.
_Avoid_: Room, overlay, sidecar

**Backstage Member**:
A participant present in a Site's Backstage, explicitly typed as a `person`, an `agent` (always-on, addressed), or a `session` (bounded work inside a harness), optionally holding a `role`.
_Avoid_: User, bot, generic agent

**Delivery Target**:
The external hosting mechanism (`static-deploy` or `edge-proxy`) that serves a public Site's traffic outside Pi Roam.
_Avoid_: Host, server, deploy script

**Public Facade**:
A strictly isolated, zero-tool, read-only public endpoint used when a public Site enables `public-guide` visitor interaction, answering solely from a published context bundle with no Backstage, tool, or secret access.
_Avoid_: Public agent, guest bot, unauthenticated Pi

**Proposal**:
A staged change to a Site (`content-edit`, `promote-visibility`, or `bind-domain`) moving through `pending`, `approved`, `denied`, or `superseded`, automatically superseded on Site edit and approved only by an explicit person click.
_Avoid_: Request, ticket, draft
