// Pure Loop & Spot domain model: six workflow domains, typed spots, stage layouts,
// and fail-closed consent policy for spoken turns and destructive actions.

export const WORKFLOW_DOMAIN_IDS = ["home", "coding", "channels", "media", "ops", "vault"] as const;
export type WorkflowDomainId = (typeof WORKFLOW_DOMAIN_IDS)[number];

export const SPOT_STAGE_LAYOUTS = ["split", "canvas", "chat"] as const;
export type SpotStageLayout = (typeof SPOT_STAGE_LAYOUTS)[number];

export const TURN_INPUT_KINDS = ["typed", "spoken", "click"] as const;
export type TurnInputKind = (typeof TURN_INPUT_KINDS)[number];

export interface DomainDescriptor {
	readonly id: WorkflowDomainId;
	readonly title: string;
	readonly description: string;
	readonly defaultLayout: SpotStageLayout;
	readonly destructiveActions: readonly string[];
}

export interface TypedSpot {
	readonly id: string;
	readonly name: string;
	readonly domain: WorkflowDomainId;
	readonly layout: SpotStageLayout;
}

export type ActionConsentResult =
	| { readonly allowed: true; readonly reason: string }
	| { readonly allowed: false; readonly requiresClickConfirm: true; readonly reason: string };

export const DEFAULT_WORKFLOW_DOMAIN: WorkflowDomainId = "home";
export const MAX_SPOTS = 64;

/** Canonical six workflow domains shared by Loop and Spot. */
export const WORKFLOW_DOMAINS: readonly DomainDescriptor[] = [
	{
		id: "home",
		title: "Home",
		description: "Daily overview, rooms, and pinned assistant loop.",
		defaultLayout: "split",
		destructiveActions: ["unlock-door", "disarm-alarm", "power-off"],
	},
	{
		id: "coding",
		title: "Coding",
		description: "Branches, diffs, checks, and agent worktrees.",
		defaultLayout: "split",
		destructiveActions: ["merge-pr", "force-push", "delete-branch", "discard-changes"],
	},
	{
		id: "channels",
		title: "Channels",
		description: "Shared feeds, team threads, and external bridges.",
		defaultLayout: "split",
		destructiveActions: ["send-external", "broadcast", "delete-channel"],
	},
	{
		id: "media",
		title: "Media",
		description: "Captures, timelines, recordings, and replay bundles.",
		defaultLayout: "canvas",
		destructiveActions: ["publish-media", "delete-recording"],
	},
	{
		id: "ops",
		title: "Ops",
		description: "Runners, deployments, schedules, and health checks.",
		defaultLayout: "split",
		destructiveActions: ["deploy", "restart-service", "revoke-token"],
	},
	{
		id: "vault",
		title: "Vault",
		description: "Notes, specs, decisions, and task boards.",
		defaultLayout: "canvas",
		destructiveActions: ["delete-note", "archive-board"],
	},
];

const DOMAIN_BY_ID: ReadonlyMap<WorkflowDomainId, DomainDescriptor> = new Map(
	WORKFLOW_DOMAINS.map((domain) => [domain.id, domain]),
);

/** Look up a domain descriptor by id (defaults to Home). */
export function getDomainDescriptor(id: WorkflowDomainId): DomainDescriptor {
	return DOMAIN_BY_ID.get(id) ?? WORKFLOW_DOMAINS[0];
}

/** True when a value matches one of the six declared workflow domain ids. */
export function isWorkflowDomainId(value: unknown): value is WorkflowDomainId {
	return typeof value === "string" && DOMAIN_BY_ID.has(value as WorkflowDomainId);
}

/** True when a value matches one of the declared stage layouts. */
export function isSpotStageLayout(value: unknown): value is SpotStageLayout {
	return typeof value === "string" && (SPOT_STAGE_LAYOUTS as readonly string[]).includes(value);
}

/** True when `actionId` is declared destructive in `domainId`. */
export function isDestructiveDomainAction(domainId: WorkflowDomainId, actionId: string): boolean {
	return getDomainDescriptor(domainId).destructiveActions.includes(actionId);
}

/**
 * Evaluate whether an action may proceed for the given input channel.
 * Spoken turns never carry mutating authority and always require explicit click or typed confirmation.
 * Destructive actions require explicit click confirmation even when typed.
 */
export function evaluateActionConsent(
	domainId: WorkflowDomainId,
	actionId: string,
	inputKind: TurnInputKind,
): ActionConsentResult {
	if (inputKind === "spoken") {
		return {
			allowed: false,
			requiresClickConfirm: true,
			reason: `Spoken turns carry no authority for "${actionId}" in ${domainId}; confirm by clicking.`,
		};
	}
	const isDestructive = WORKFLOW_DOMAINS.some((domain) => domain.destructiveActions.includes(actionId));
	if (inputKind === "typed" && isDestructive) {
		return {
			allowed: false,
			requiresClickConfirm: true,
			reason: `Action "${actionId}" is destructive and requires explicit click confirmation.`,
		};
	}
	return { allowed: true, reason: `Action "${actionId}" allowed via ${inputKind} input.` };
}

/** Filter typed spots belonging to a single workflow domain. */
export function spotsForDomain(spots: readonly TypedSpot[], domain: WorkflowDomainId): readonly TypedSpot[] {
	return spots.filter((spot) => spot.domain === domain);
}

/** Return the next spot list after adding a normalized typed spot (capped at MAX_SPOTS). */
export function appendTypedSpot(
	spots: readonly TypedSpot[],
	spot: {
		readonly id: string;
		readonly name: string;
		readonly domain: WorkflowDomainId;
		readonly layout?: SpotStageLayout;
	},
): readonly TypedSpot[] {
	const name = spot.name.trim().slice(0, 64);
	if (!name) return spots;
	const id = spot.id.trim().slice(0, 64);
	if (!id || spots.some((existing) => existing.id === id)) return spots;
	const next: TypedSpot = {
		id,
		name,
		domain: spot.domain,
		layout: spot.layout ?? getDomainDescriptor(spot.domain).defaultLayout,
	};
	return [...spots, next].slice(-MAX_SPOTS);
}
