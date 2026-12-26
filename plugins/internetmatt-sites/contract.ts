// Sites contract (`internetmatt.sites`): app token, board kind, typed methods, and ticks.
// Data only: shared by server, web, and tests.
// `internalAnnotations` is deliberately excluded from the `read` (viewer) tick (Q11).

import { arr, bool, editor, method, num, obj, oneOf, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { sitesPlugin } from "./plugin.ts";

/** Schema for Scope (`home` or `work`). */
export const ScopeSchema = oneOf("home", "work");

/** Schema for Site visibility tiers. */
export const SiteVisibilitySchema = oneOf("local", "private", "public");

/** Schema for Site preview render modes. */
export const RenderModeSchema = oneOf("iframe", "external");

/** Schema for Public Site visitor interaction modes. */
export const PublicInteractionSchema = oneOf("read-only", "invite-backstage", "public-guide");

/** Schema for external Delivery Targets. */
export const DeliveryTargetSchema = oneOf("none", "static-deploy", "edge-proxy");

/** Schema for Backstage Member kinds. */
export const MemberKindSchema = oneOf("person", "agent", "session");

/** Schema for Backstage Annotation visibility tiers. */
export const AnnotationTierSchema = oneOf("internal", "shared");

/** Schema for Proposal kinds. */
export const ProposalKindSchema = oneOf("content-edit", "promote-visibility", "bind-domain");

/** Schema for Proposal statuses. */
export const ProposalStatusSchema = oneOf("pending", "approved", "denied", "superseded");

/** Schema for Proposal decision input channels. */
export const DecisionInputKindSchema = oneOf("typed", "spoken", "click");

/** Schema for a registered Site descriptor. */
export const SiteDescriptorSchema = obj({
	id: str({ max: 64 }),
	title: str({ max: 80 }),
	scope: ScopeSchema,
	visibility: SiteVisibilitySchema,
	domain: str({ max: 260 }),
	entryUrl: str({ max: 512 }),
	renderMode: RenderModeSchema,
	publicInteraction: PublicInteractionSchema,
	deliveryTarget: DeliveryTargetSchema,
	publicFacadeUrl: str({ max: 512 }),
	sandbox: arr(str({ max: 40 })),
	referrerPolicy: str({ max: 32 }),
	allowPath: bool(),
	allowHash: bool(),
	allowQueryKeys: arr(str({ max: 40 })),
});

/** Schema for a Backstage Member entry. */
export const BackstageMemberSchema = obj({
	id: str({ max: 64 }),
	label: str({ max: 64 }),
	kind: MemberKindSchema,
	role: str({ max: 32 }),
	scope: ScopeSchema,
	activePath: str({ max: 256 }),
	lastSeenAt: num(),
});

/** Schema for a Backstage Annotation entry. */
export const BackstageAnnotationSchema = obj({
	id: str({ max: 64 }),
	siteId: str({ max: 64 }),
	path: str({ max: 256 }),
	authorId: str({ max: 64 }),
	authorKind: MemberKindSchema,
	tier: AnnotationTierSchema,
	text: str({ max: 400 }),
});

/** Schema for a Proposal entry. */
export const SiteProposalSchema = obj({
	id: str({ max: 64 }),
	siteId: str({ max: 64 }),
	kind: ProposalKindSchema,
	summary: str({ max: 200 }),
	targetVisibility: SiteVisibilitySchema,
	targetDomain: str({ max: 260 }),
	status: ProposalStatusSchema,
	stagedBy: str({ max: 64 }),
	stagedByKind: MemberKindSchema,
	decidedBy: str({ max: 64 }),
	decisionNote: str({ max: 200 }),
});

/** Schema for an Admin `pi.public-address` domain handoff record. */
export const DomainHandoffSchema = obj({
	id: str({ max: 64 }),
	proposalId: str({ max: 64 }),
	siteId: str({ max: 64 }),
	domain: str({ max: 260 }),
	targetVisibility: SiteVisibilitySchema,
	instructions: str({ max: 240 }),
});

/** Schema for the latest validation/consent audit record. */
export const SiteAuditSchema = obj({
	action: str({ max: 48 }),
	outcome: str({ max: 48 }),
	allowed: bool(),
	reason: str({ max: 240 }),
});

/** Global Sites app (`internetmatt.sites.app`). */
export const SitesApp = sitesPlugin.app("app");

/** Main Backstage view (`internetmatt.sites.board`) — safe for `viewer`. */
export const SitesBoardView = sitesPlugin.view("board");

/** Internal annotations view (`internetmatt.sites.internal`) — gated behind `manage` (`participant`+). */
export const SitesInternalView = sitesPlugin.view("internal");

/** A per-Scope Sites Board holding Sites, Backstage presence, annotations, Proposals, and Admin handoffs. */
export const SitesBoardKind = sitesPlugin.thing("board", {
	version: 1,
	seed: { name: "Sites", input: {} },
	make: { atLeast: editor },
	state: {
		scope: ScopeSchema,
		sites: arr(SiteDescriptorSchema),
		activeSiteId: str(),
		activePath: str(),
		members: arr(BackstageMemberSchema),
		sharedAnnotations: arr(BackstageAnnotationSchema),
		internalAnnotations: arr(BackstageAnnotationSchema),
		proposals: arr(SiteProposalSchema),
		adminHandoffs: arr(DomainHandoffSchema),
		lastAudit: SiteAuditSchema,
	},
	methods: {
		/** Set the board Scope while empty (refused once sites or non-person members exist). */
		configureScope: method(obj({ scope: ScopeSchema })),
		/** Register or update a Site descriptor (editing supersedes open pending proposals). */
		registerSite: method(SiteDescriptorSchema),
		/** Import `site.descriptor.v1` JSON without escalating existing Site visibility. */
		importDescriptors: method(obj({ json: str({ max: 16384 }) })),
		/** Focus a registered Site and reset `activePath` to `"/"`. */
		setActiveSite: method(obj({ id: str({ max: 64 }) })),
		/** Navigate the Backstage to a validated relative path/query/hash. */
		navigate: method(obj({ path: str({ max: 512 }) })),
		/** Join or refresh a Backstage Member (enforces single-Scope binding for agent/session). */
		joinBackstage: method(
			obj({
				id: str({ max: 64 }),
				label: str({ max: 64 }),
				kind: MemberKindSchema,
				role: str({ max: 32 }),
				scope: ScopeSchema,
				activePath: str({ max: 256 }),
			}),
		),
		/** Remove a Backstage Member from presence. */
		leaveBackstage: method(obj({ id: str({ max: 64 }) })),
		/** Add a Backstage Annotation (`internal` defaults to participant-only storage). */
		addAnnotation: method(
			obj({
				siteId: str({ max: 64 }),
				path: str({ max: 256 }),
				authorId: str({ max: 64 }),
				authorKind: MemberKindSchema,
				tier: AnnotationTierSchema,
				text: str({ max: 400 }),
			}),
		),
		/** Stage a pending Proposal (`content-edit`, `promote-visibility`, or `bind-domain`). */
		stageProposal: method(
			obj({
				id: str({ max: 64 }),
				siteId: str({ max: 64 }),
				kind: ProposalKindSchema,
				summary: str({ max: 200 }),
				targetVisibility: SiteVisibilitySchema,
				targetDomain: str({ max: 260 }),
				stagedBy: str({ max: 64 }),
				stagedByKind: MemberKindSchema,
			}),
		),
		/** Decide a Proposal under fail-closed person-click-only approval rules. */
		decideProposal: method(
			obj({
				id: str({ max: 64 }),
				decision: oneOf("approved", "denied"),
				inputKind: DecisionInputKindSchema,
				actorKind: MemberKindSchema,
				decidedBy: str({ max: 64 }),
				note: str({ max: 200 }),
			}),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"scope",
				"sites",
				"activeSiteId",
				"activePath",
				"members",
				"sharedAnnotations",
				"proposals",
				"adminHandoffs",
				"lastAudit",
			],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: [
				"read",
				"internalAnnotations",
				"configureScope",
				"registerSite",
				"importDescriptors",
				"setActiveSite",
				"navigate",
				"joinBackstage",
				"leaveBackstage",
				"addAnnotation",
				"stageProposal",
			],
			atLeast: participant,
		},
		decide: {
			label: messages.message("tickDecide"),
			for: "people",
			gives: ["read", "decideProposal"],
			atLeast: participant,
		},
	},
});
