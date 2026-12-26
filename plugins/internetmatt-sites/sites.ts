// Pure domain logic for `internetmatt.sites`:
// - `site.descriptor.v1` validation & JSON import/export (Q10 non-escalation, Q13 Delivery Target / Public Facade)
// - Fail-closed route, query, and fragment sanitization
// - Scoped Backstage Member presence with stale TTL expiry & lazy session pruning (Q8, Q12)
// - 4-state Proposal lifecycle with auto-supersede on Site edit & person-click-only approval (Q6, Q7)

export const SCOPES = ["home", "work"] as const;
export type Scope = (typeof SCOPES)[number];

export const SITE_VISIBILITIES = ["local", "private", "public"] as const;
export type SiteVisibility = (typeof SITE_VISIBILITIES)[number];

export const RENDER_MODES = ["iframe", "external"] as const;
export type RenderMode = (typeof RENDER_MODES)[number];

export const PUBLIC_INTERACTIONS = ["read-only", "invite-backstage", "public-guide"] as const;
export type PublicInteraction = (typeof PUBLIC_INTERACTIONS)[number];

export const DELIVERY_TARGETS = ["none", "static-deploy", "edge-proxy"] as const;
export type DeliveryTarget = (typeof DELIVERY_TARGETS)[number];

export const MEMBER_KINDS = ["person", "agent", "session"] as const;
export type MemberKind = (typeof MEMBER_KINDS)[number];

export const ANNOTATION_TIERS = ["internal", "shared"] as const;
export type AnnotationTier = (typeof ANNOTATION_TIERS)[number];

export const PROPOSAL_KINDS = ["content-edit", "promote-visibility", "bind-domain"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

export const PROPOSAL_STATUSES = ["pending", "approved", "denied", "superseded"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const DECISION_INPUT_KINDS = ["typed", "spoken", "click"] as const;
export type DecisionInputKind = (typeof DECISION_INPUT_KINDS)[number];

export const SITE_DESCRIPTOR_SCHEMA = "site.descriptor.v1";
export const MAX_SITES = 64;
export const MAX_MEMBERS = 64;
export const MAX_ANNOTATIONS = 200;
export const MAX_PROPOSALS = 128;
export const MAX_HANDOFFS = 64;
export const SESSION_TTL_MS = 15 * 60 * 1000;
export const AGENT_TTL_MS = 60 * 60 * 1000;

const VISIBILITY_RANK: Readonly<Record<SiteVisibility, number>> = {
	local: 0,
	private: 1,
	public: 2,
};

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const SENSITIVE_QUERY_KEYS = new Set([
	"token",
	"key",
	"auth",
	"secret",
	"sig",
	"signature",
	"cookie",
	"session",
	"access_token",
	"id_token",
]);

const DEFAULT_SANDBOX: readonly string[] = ["allow-scripts", "allow-same-origin"];
const ALLOWED_SANDBOX_FLAGS = new Set([
	"allow-scripts",
	"allow-same-origin",
	"allow-forms",
	"allow-popups",
	"allow-downloads",
]);

export interface SiteDescriptor {
	readonly id: string;
	readonly title: string;
	readonly scope: Scope;
	readonly visibility: SiteVisibility;
	readonly domain: string;
	readonly entryUrl: string;
	readonly renderMode: RenderMode;
	readonly publicInteraction: PublicInteraction;
	readonly deliveryTarget: DeliveryTarget;
	readonly publicFacadeUrl: string;
	readonly sandbox: readonly string[];
	readonly referrerPolicy: string;
	readonly allowPath: boolean;
	readonly allowHash: boolean;
	readonly allowQueryKeys: readonly string[];
}

export interface BackstageMember {
	readonly id: string;
	readonly label: string;
	readonly kind: MemberKind;
	readonly role: string;
	readonly scope: Scope;
	readonly activePath: string;
	readonly lastSeenAt: number;
}

export interface BackstageAnnotation {
	readonly id: string;
	readonly siteId: string;
	readonly path: string;
	readonly authorId: string;
	readonly authorKind: MemberKind;
	readonly tier: AnnotationTier;
	readonly text: string;
}

export interface SiteProposal {
	readonly id: string;
	readonly siteId: string;
	readonly kind: ProposalKind;
	readonly summary: string;
	readonly targetVisibility: SiteVisibility;
	readonly targetDomain: string;
	readonly status: ProposalStatus;
	readonly stagedBy: string;
	readonly stagedByKind: MemberKind;
	readonly decidedBy: string;
	readonly decisionNote: string;
}

export interface DomainHandoff {
	readonly id: string;
	readonly proposalId: string;
	readonly siteId: string;
	readonly domain: string;
	readonly targetVisibility: SiteVisibility;
	readonly instructions: string;
}

export type ValidationResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly reason: string };

/** Strip ASCII control characters using char codes (avoids control-char regex lint errors). */
export function stripControl(value: string, max: number): string {
	let out = "";
	let lastWasSpace = false;
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) {
			if (!lastWasSpace) {
				out += " ";
				lastWasSpace = true;
			}
		} else {
			out += value[i];
			lastWasSpace = false;
		}
	}
	return out.trim().slice(0, max);
}

/** True when a hostname points strictly at local loopback (`localhost`, `*.localhost`, `127.0.0.1`, `::1`). */
export function isLoopbackHost(hostname: string): boolean {
	const normalized = hostname.trim().toLowerCase().replace(/:\d+$/, "");
	return LOOPBACK_HOSTS.has(normalized) || normalized.endsWith(".localhost");
}

/** Validate a lowercase hostname matching `pi.public-address`'s `Host` grammar. */
export function validateHost(rawHost: string): ValidationResult<string> {
	const host = rawHost.trim().toLowerCase();
	if (host.length === 0 || host.length > 260) {
		return { ok: false, reason: "Domain host must be between 1 and 260 characters." };
	}
	if (!HOST_RE.test(host)) {
		return { ok: false, reason: `Invalid domain host: ${host}` };
	}
	return { ok: true, value: host };
}

/** Validate a `SiteDescriptor` against Scope, transport, Delivery Target, and Public Facade invariants. */
export function validateSiteDescriptor(input: SiteDescriptor, boardScope: Scope): ValidationResult<SiteDescriptor> {
	if (input.scope !== boardScope) {
		return { ok: false, reason: `Scope mismatch: site scope "${input.scope}" does not match board "${boardScope}".` };
	}
	const id = input.id.trim();
	if (!ID_RE.test(id)) {
		return { ok: false, reason: `Invalid site id: ${id}` };
	}
	const title = stripControl(input.title, 80);
	if (title.length === 0) {
		return { ok: false, reason: "Site title must not be empty." };
	}

	const domainCheck = validateHost(input.domain);
	if (!domainCheck.ok) return domainCheck;
	const domain = domainCheck.value;

	let parsedEntry: URL;
	try {
		parsedEntry = new URL(input.entryUrl.trim());
	} catch {
		return { ok: false, reason: "Entry URL must be a valid http(s) URL." };
	}
	if (parsedEntry.username || parsedEntry.password) {
		return { ok: false, reason: "Entry URL must not contain embedded credentials." };
	}
	if (parsedEntry.protocol !== "http:" && parsedEntry.protocol !== "https:") {
		return { ok: false, reason: "Entry URL must use http:// or https://." };
	}

	if (input.visibility === "local") {
		if (!isLoopbackHost(domain) || !isLoopbackHost(parsedEntry.hostname)) {
			return { ok: false, reason: "Local sites must use loopback domains and entry URLs only." };
		}
	} else if (parsedEntry.protocol !== "https:") {
		return { ok: false, reason: `Sites with visibility "${input.visibility}" must use https://.` };
	}

	// Q13 cross-field rules for Delivery Target, publicInteraction, and Public Facade.
	const facadeTrimmed = input.publicFacadeUrl.trim();
	if (input.visibility === "local" || input.visibility === "private") {
		if (input.deliveryTarget !== "none") {
			return { ok: false, reason: "deliveryTarget must be none for local or private sites." };
		}
		if (input.publicInteraction !== "read-only") {
			return { ok: false, reason: "publicInteraction must be read-only for local or private sites." };
		}
		if (facadeTrimmed.length > 0) {
			return { ok: false, reason: "publicFacadeUrl must be empty for local or private sites." };
		}
	} else {
		if (input.deliveryTarget !== "static-deploy" && input.deliveryTarget !== "edge-proxy") {
			return { ok: false, reason: "Public sites must declare deliveryTarget static-deploy or edge-proxy." };
		}
		if (input.publicInteraction === "public-guide") {
			let parsedFacade: URL;
			try {
				parsedFacade = new URL(facadeTrimmed);
			} catch {
				return { ok: false, reason: "public-guide requires a valid https:// publicFacadeUrl." };
			}
			if (parsedFacade.username || parsedFacade.password) {
				return { ok: false, reason: "publicFacadeUrl must not contain embedded credentials." };
			}
			if (parsedFacade.protocol !== "https:") {
				return { ok: false, reason: "publicFacadeUrl must use https://." };
			}
			if (parsedFacade.pathname.startsWith("/_pi-roam/") || parsedFacade.pathname === "/_pi-roam") {
				return { ok: false, reason: "publicFacadeUrl must not point at /_pi-roam/." };
			}
		} else if (facadeTrimmed.length > 0) {
			return { ok: false, reason: "publicFacadeUrl is only allowed when publicInteraction is public-guide." };
		}
	}

	const sandbox = input.sandbox.filter((flag) => ALLOWED_SANDBOX_FLAGS.has(flag));
	const allowQueryKeys = input.allowQueryKeys
		.map((k) => stripControl(k, 40).toLowerCase())
		.filter((k) => k.length > 0 && !SENSITIVE_QUERY_KEYS.has(k));

	return {
		ok: true,
		value: {
			id,
			title,
			scope: boardScope,
			visibility: input.visibility,
			domain,
			entryUrl: parsedEntry.toString(),
			renderMode: input.renderMode,
			publicInteraction: input.publicInteraction,
			deliveryTarget: input.deliveryTarget,
			publicFacadeUrl: facadeTrimmed,
			sandbox: sandbox.length > 0 ? sandbox : DEFAULT_SANDBOX,
			referrerPolicy: "no-referrer",
			allowPath: input.allowPath,
			allowHash: input.allowHash,
			allowQueryKeys,
		},
	};
}

/** Insert or update a Site, optionally forbidding visibility escalation (used on imports, Q10). */
export function upsertSite(
	existing: readonly SiteDescriptor[],
	incoming: SiteDescriptor,
	boardScope: Scope,
	options: { readonly allowVisibilityEscalation: boolean },
): ValidationResult<{ readonly sites: readonly SiteDescriptor[]; readonly replaced: boolean }> {
	const validated = validateSiteDescriptor(incoming, boardScope);
	if (!validated.ok) return validated;
	const clean = validated.value;
	const prev = existing.find((item) => item.id === clean.id);
	if (prev && !options.allowVisibilityEscalation) {
		if (VISIBILITY_RANK[clean.visibility] > VISIBILITY_RANK[prev.visibility]) {
			return {
				ok: false,
				reason: `Import cannot escalate site "${clean.id}" from "${prev.visibility}" to "${clean.visibility}". Use a Proposal.`,
			};
		}
	}
	const filtered = existing.filter((item) => item.id !== clean.id);
	return {
		ok: true,
		value: {
			sites: [clean, ...filtered].slice(0, MAX_SITES),
			replaced: prev !== undefined,
		},
	};
}

/** Sanitize a shared navigation path/query/hash against a Site's allowlist (fail-closed). */
export function sanitizeNavigationPath(
	rawInput: string,
	site: Pick<SiteDescriptor, "allowPath" | "allowHash" | "allowQueryKeys">,
): ValidationResult<string> {
	const trimmed = stripControl(rawInput, 512);
	if (trimmed.length === 0 || trimmed === "/") return { ok: true, value: "/" };

	const lower = trimmed.toLowerCase();
	if (lower.startsWith("//") || trimmed.includes("\\") || /^[a-z][a-z0-9+.-]*:/.test(lower)) {
		return { ok: false, reason: "Navigation target must be a relative path starting with '/'." };
	}
	if (lower.includes("%2f") || lower.includes("%5c") || lower.includes("%252f") || lower.includes("%255c")) {
		return { ok: false, reason: "Encoded path separators are rejected." };
	}
	const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
	const parsed = new URL(withSlash, "https://navigation.invalid");
	if (
		parsed.origin !== "https://navigation.invalid" ||
		!parsed.pathname.startsWith("/") ||
		parsed.pathname.startsWith("//")
	) {
		return { ok: false, reason: "Navigation target must stay on the site origin." };
	}
	const segments = withSlash.split(/[?#]/)[0]?.split("/") ?? [];
	if (segments.some((seg) => seg === "..")) {
		return { ok: false, reason: "Path traversal ('..') is rejected." };
	}

	const pathPart = site.allowPath ? parsed.pathname : "/";
	const allowedKeys = new Set(site.allowQueryKeys.map((k) => k.toLowerCase()));
	const keptParams = new URLSearchParams();
	for (const [key, value] of parsed.searchParams.entries()) {
		const lowerKey = key.toLowerCase();
		if (SENSITIVE_QUERY_KEYS.has(lowerKey)) continue;
		if (!allowedKeys.has(lowerKey)) continue;
		keptParams.append(key, value);
	}
	const queryStr = keptParams.toString();
	const hashPart = site.allowHash && parsed.hash ? parsed.hash : "";
	const finalPath = `${pathPart}${queryStr ? `?${queryStr}` : ""}${hashPart}`;
	if (
		!finalPath.startsWith("/") ||
		finalPath.startsWith("//") ||
		new URL(finalPath, "https://navigation.invalid").origin !== "https://navigation.invalid"
	) {
		return { ok: false, reason: "Navigation target must stay on the site origin." };
	}
	return { ok: true, value: finalPath };
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/** Parse and validate `site.descriptor.v1` JSON (single object or array), stripping unknown fields. */
export function importSiteDescriptorsJson(
	rawJson: string,
	boardScope: Scope,
): ValidationResult<readonly SiteDescriptor[]> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawJson);
	} catch {
		return { ok: false, reason: "Import payload must be valid JSON." };
	}
	const items = Array.isArray(parsed) ? parsed : [parsed];
	if (items.length === 0 || items.length > MAX_SITES) {
		return { ok: false, reason: `Import must contain 1 to ${String(MAX_SITES)} site descriptors.` };
	}
	const out: SiteDescriptor[] = [];
	for (const rawItem of items) {
		const rec = asRecord(rawItem);
		if (!rec) return { ok: false, reason: "Each imported item must be a JSON object." };
		if (rec.schema !== SITE_DESCRIPTOR_SCHEMA) {
			return { ok: false, reason: `Imported descriptor schema must be "${SITE_DESCRIPTOR_SCHEMA}".` };
		}
		const embedRec = asRecord(rec.embedPolicy);
		const navRec = asRecord(rec.navigation);
		const rawDelivery = rec.deliveryTarget;
		const deliveryTarget: DeliveryTarget =
			rawDelivery === "static-deploy" || rawDelivery === "edge-proxy" ? rawDelivery : "none";
		const rawInteraction = rec.publicInteraction;
		const publicInteraction: PublicInteraction =
			rawInteraction === "invite-backstage" || rawInteraction === "public-guide" ? rawInteraction : "read-only";
		const rawVisibility = rec.visibility;
		if (rawVisibility !== "local" && rawVisibility !== "private" && rawVisibility !== "public") {
			return { ok: false, reason: "Imported descriptor visibility must be local, private, or public." };
		}
		const rawScope = rec.scope;
		if (rawScope !== "home" && rawScope !== "work") {
			return { ok: false, reason: "Imported descriptor scope must be home or work." };
		}
		const candidate: SiteDescriptor = {
			id: typeof rec.id === "string" ? rec.id : "",
			title: typeof rec.title === "string" ? rec.title : "",
			scope: rawScope,
			visibility: rawVisibility,
			domain: typeof rec.domain === "string" ? rec.domain : "",
			entryUrl: typeof rec.entryUrl === "string" ? rec.entryUrl : "",
			renderMode: rec.renderMode === "external" ? "external" : "iframe",
			publicInteraction,
			deliveryTarget,
			publicFacadeUrl: typeof rec.publicFacadeUrl === "string" ? rec.publicFacadeUrl : "",
			sandbox: Array.isArray(embedRec?.sandbox)
				? embedRec.sandbox.filter((entry): entry is string => typeof entry === "string")
				: [...DEFAULT_SANDBOX],
			referrerPolicy: "no-referrer",
			allowPath: navRec?.allowPath !== false,
			allowHash: navRec?.allowHash !== false,
			allowQueryKeys: Array.isArray(navRec?.allowQueryKeys)
				? navRec.allowQueryKeys.filter((entry): entry is string => typeof entry === "string")
				: [],
		};
		const checked = validateSiteDescriptor(candidate, boardScope);
		if (!checked.ok) return checked;
		out.push(checked.value);
	}
	return { ok: true, value: out };
}

/** Export Sites as clean `site.descriptor.v1` JSON. */
export function exportSiteDescriptorsJson(sites: readonly SiteDescriptor[]): string {
	return JSON.stringify(
		sites.map((site) => ({
			schema: SITE_DESCRIPTOR_SCHEMA,
			id: site.id,
			title: site.title,
			scope: site.scope,
			visibility: site.visibility,
			domain: site.domain,
			entryUrl: site.entryUrl,
			renderMode: site.renderMode,
			publicInteraction: site.publicInteraction,
			deliveryTarget: site.deliveryTarget === "none" ? null : site.deliveryTarget,
			publicFacadeUrl: site.publicFacadeUrl || null,
			embedPolicy: {
				sandbox: site.sandbox,
				referrerPolicy: site.referrerPolicy,
			},
			navigation: {
				allowPath: site.allowPath,
				allowHash: site.allowHash,
				allowQueryKeys: site.allowQueryKeys,
			},
		})),
		null,
		2,
	);
}

/** Check whether a Backstage Member is currently online under Q12 TTL rules. */
export function isMemberOnline(member: Pick<BackstageMember, "kind" | "lastSeenAt">, nowMs: number): boolean {
	if (member.kind === "person") return true;
	const ttl = member.kind === "session" ? SESSION_TTL_MS : AGENT_TTL_MS;
	return nowMs - member.lastSeenAt <= ttl;
}

/** Join or refresh a Backstage Member (Q8 single-Scope check + Q12 lazy session pruning). */
export function joinBackstageMember(
	existing: readonly BackstageMember[],
	incoming: Omit<BackstageMember, "lastSeenAt">,
	boardScope: Scope,
	nowMs: number,
): ValidationResult<readonly BackstageMember[]> {
	if (incoming.kind !== "person" && incoming.scope !== boardScope) {
		return {
			ok: false,
			reason: `Non-person member "${incoming.id}" (${incoming.kind}) belongs to scope "${incoming.scope}" and cannot join "${boardScope}".`,
		};
	}
	const id = stripControl(incoming.id, 64);
	const label = stripControl(incoming.label, 64);
	if (id.length === 0 || label.length === 0) {
		return { ok: false, reason: "Member id and label must not be empty." };
	}
	const pruned = existing.filter(
		(member) => member.id !== id && (member.kind !== "session" || isMemberOnline(member, nowMs)),
	);
	const next: BackstageMember = {
		id,
		label,
		kind: incoming.kind,
		role: stripControl(incoming.role, 32) || "member",
		scope: incoming.kind === "person" ? boardScope : incoming.scope,
		activePath: stripControl(incoming.activePath, 256) || "/",
		lastSeenAt: nowMs,
	};
	return { ok: true, value: [next, ...pruned].slice(0, MAX_MEMBERS) };
}

/** Mark any open `pending` Proposals targeting `siteId` as `superseded` (Q7). */
export function supersedeSiteProposals(proposals: readonly SiteProposal[], siteId: string): readonly SiteProposal[] {
	return proposals.map((proposal) =>
		proposal.siteId === siteId && proposal.status === "pending" ? { ...proposal, status: "superseded" } : proposal,
	);
}

/** Evaluate a Proposal decision under fail-closed Q6/Q7 rules. */
export function decideSiteProposal(
	proposals: readonly SiteProposal[],
	input: {
		readonly id: string;
		readonly decision: "approved" | "denied";
		readonly inputKind: DecisionInputKind;
		readonly actorKind: MemberKind;
		readonly decidedBy: string;
		readonly note: string;
	},
): {
	readonly allowed: boolean;
	readonly proposals: readonly SiteProposal[];
	readonly handoff: DomainHandoff | null;
	readonly reason: string;
} {
	const target = proposals.find((item) => item.id === input.id);
	if (!target) {
		return { allowed: false, proposals, handoff: null, reason: `Proposal not found: ${input.id}` };
	}
	if (target.status !== "pending") {
		return {
			allowed: false,
			proposals,
			handoff: null,
			reason: `Proposal "${target.id}" is already ${target.status}.`,
		};
	}
	if (input.actorKind !== "person") {
		return {
			allowed: false,
			proposals,
			handoff: null,
			reason: "Only a person member may approve or deny proposals.",
		};
	}
	if (input.inputKind === "spoken" && (target.kind === "promote-visibility" || target.kind === "bind-domain")) {
		return {
			allowed: false,
			proposals,
			handoff: null,
			reason: "Spoken turns carry no authority over visibility promotions or domain bindings.",
		};
	}
	if (input.decision === "approved" && input.inputKind !== "click") {
		return {
			allowed: false,
			proposals,
			handoff: null,
			reason: "Approving a proposal requires an explicit click confirmation.",
		};
	}

	const decidedBy = stripControl(input.decidedBy, 64) || "person";
	const decisionNote = stripControl(input.note, 200);
	const updated = proposals.map((item) =>
		item.id === target.id ? { ...item, status: input.decision, decidedBy, decisionNote } : item,
	);
	let handoff: DomainHandoff | null = null;
	if (input.decision === "approved" && target.kind === "bind-domain" && target.targetDomain) {
		handoff = {
			id: `handoff-${target.id}`,
			proposalId: target.id,
			siteId: target.siteId,
			domain: target.targetDomain,
			targetVisibility: target.targetVisibility,
			instructions: `Admin action required: add "${target.targetDomain}" to pi.public-address before exposing this site.`,
		};
	}
	return {
		allowed: true,
		proposals: updated,
		handoff,
		reason: handoff
			? `Approved ${target.id}; Admin handoff recorded for pi.public-address.`
			: `${input.decision === "approved" ? "Approved" : "Denied"} proposal ${target.id} via ${input.inputKind}.`,
	};
}
