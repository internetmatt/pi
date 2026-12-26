// Server facet for `internetmatt.sites`: persists per-Scope SitesBoard state,
// enforces fail-closed validation, Scope isolation, Proposal superseding, and Admin handoffs.

import { arr, contribute, defineFacet, str } from "@earendil-works/pi-roam/v1";
import { Http, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	BackstageAnnotationSchema,
	BackstageMemberSchema,
	DomainHandoffSchema,
	ScopeSchema,
	SiteAuditSchema,
	SiteDescriptorSchema,
	SiteProposalSchema,
	SitesBoardKind,
} from "./contract.ts";
import { sitesPlugin } from "./plugin.ts";
import {
	decideSiteProposal,
	importSiteDescriptorsJson,
	joinBackstageMember,
	MAX_ANNOTATIONS,
	MAX_HANDOFFS,
	MAX_PROPOSALS,
	type MemberKind,
	type Scope,
	type SiteDescriptor,
	type SiteProposal,
	sanitizeNavigationPath,
	stripControl,
	supersedeSiteProposals,
	upsertSite,
} from "./sites.ts";

const ScopeVal = sitesPlugin.thingValue(SitesBoardKind, "scope", {
	version: 1,
	schema: ScopeSchema,
	empty: "home",
});

const Sites = sitesPlugin.thingValue(SitesBoardKind, "sites", {
	version: 1,
	schema: arr(SiteDescriptorSchema),
	empty: [],
});

const ActiveSiteId = sitesPlugin.thingValue(SitesBoardKind, "active-site-id", {
	version: 1,
	schema: str(),
	empty: "",
});

const ActivePath = sitesPlugin.thingValue(SitesBoardKind, "active-path", {
	version: 1,
	schema: str(),
	empty: "/",
});

const Members = sitesPlugin.thingValue(SitesBoardKind, "members", {
	version: 1,
	schema: arr(BackstageMemberSchema),
	empty: [],
});

const SharedAnnotations = sitesPlugin.thingValue(SitesBoardKind, "shared-annotations", {
	version: 1,
	schema: arr(BackstageAnnotationSchema),
	empty: [],
});

const InternalAnnotations = sitesPlugin.thingValue(SitesBoardKind, "internal-annotations", {
	version: 1,
	schema: arr(BackstageAnnotationSchema),
	empty: [],
});

const Proposals = sitesPlugin.thingValue(SitesBoardKind, "proposals", {
	version: 1,
	schema: arr(SiteProposalSchema),
	empty: [],
});

const AdminHandoffs = sitesPlugin.thingValue(SitesBoardKind, "admin-handoffs", {
	version: 1,
	schema: arr(DomainHandoffSchema),
	empty: [],
});

const LastAudit = sitesPlugin.thingValue(SitesBoardKind, "last-audit", {
	version: 1,
	schema: SiteAuditSchema,
	empty: {
		action: "init",
		outcome: "ready",
		allowed: true,
		reason: "Sites board ready. Public traffic never terminates on raw Pi Roam.",
	},
});

const BASE_FRAME_SOURCES: readonly string[] = ["http://127.0.0.1:*", "http://localhost:*"];

function computePreviewFrameSources(boardSites: ReadonlyMap<string, readonly string[]>): readonly string[] {
	const origins = new Set<string>(BASE_FRAME_SOURCES);
	for (const list of boardSites.values()) {
		for (const origin of list) origins.add(origin);
	}
	return [...origins].sort();
}

function iframeOriginsOf(list: readonly Pick<SiteDescriptor, "entryUrl" | "renderMode">[]): readonly string[] {
	const origins = new Set<string>();
	for (const site of list) {
		if (site.renderMode !== "iframe") continue;
		try {
			origins.add(new URL(site.entryUrl).origin);
		} catch {
			// Skip malformed entry URLs; validation already rejects them on write.
		}
	}
	return [...origins].sort();
}

export default defineFacet((host) => {
	const boardSites = new Map<string, readonly string[]>();
	let updatePreviewFrames = () => {};

	const recordBoardSites = (boardId: string, list: readonly Pick<SiteDescriptor, "entryUrl" | "renderMode">[]) => {
		boardSites.set(boardId, iframeOriginsOf(list));
		updatePreviewFrames();
	};

	contribute(host, sitesPlugin.id("preview-frames"), (cspSelf) => {
		const frameSources = cspSelf.writable<readonly string[]>(computePreviewFrameSources(boardSites));
		updatePreviewFrames = () => {
			frameSources.set(computePreviewFrameSources(boardSites));
		};
		cspSelf.contribute(
			Http,
			cspSelf.derive([frameSources], ([sources]) => ({
				csp: { "frame-src": sources },
			})),
		);
	});

	thingServer(host, SitesBoardKind, {
		values: [
			ScopeVal,
			Sites,
			ActiveSiteId,
			ActivePath,
			Members,
			SharedAnnotations,
			InternalAnnotations,
			Proposals,
			AdminHandoffs,
			LastAudit,
		],
		implement: ({ thing, caller, self }) => {
			const scopeVal = ScopeVal.at(self, thing);
			const sites = Sites.at(self, thing);
			const activeSiteId = ActiveSiteId.at(self, thing);
			const activePath = ActivePath.at(self, thing);
			const members = Members.at(self, thing);
			const sharedAnnotations = SharedAnnotations.at(self, thing);
			const internalAnnotations = InternalAnnotations.at(self, thing);
			const proposals = Proposals.at(self, thing);
			const adminHandoffs = AdminHandoffs.at(self, thing);
			const lastAudit = LastAudit.at(self, thing);

			self.on(sites.value, () => {
				recordBoardSites(thing, sites.value.value);
			});

			async function readScope(ctx: Parameters<typeof scopeVal.update>[1]): Promise<Scope> {
				let currentScope: Scope = "home";
				await scopeVal.update((current) => {
					currentScope = current;
					return current;
				}, ctx);
				return currentScope;
			}

			return {
				scope: () => scopeVal.value,
				sites: () => sites.value,
				activeSiteId: () => activeSiteId.value,
				activePath: () => activePath.value,
				members: () => members.value,
				sharedAnnotations: () => sharedAnnotations.value,
				internalAnnotations: () => internalAnnotations.value,
				proposals: () => proposals.value,
				adminHandoffs: () => adminHandoffs.value,
				lastAudit: () => lastAudit.value,
				configureScope: async ({ scope: nextScope }, ctx) => {
					let siteCount = 0;
					let nonPersonCount = 0;
					await sites.update((current) => {
						siteCount = current.length;
						return current;
					}, ctx);
					await members.update((current) => {
						nonPersonCount = current.filter((m) => m.kind !== "person").length;
						return current;
					}, ctx);
					if (siteCount > 0 || nonPersonCount > 0) {
						await lastAudit.update(
							() => ({
								action: "configureScope",
								outcome: "rejected",
								allowed: false,
								reason: "Cannot change Scope once sites or non-person members exist on this board.",
							}),
							ctx,
						);
						return null;
					}
					await scopeVal.update(() => nextScope, ctx);
					await lastAudit.update(
						() => ({
							action: "configureScope",
							outcome: nextScope,
							allowed: true,
							reason: `Board Scope set to ${nextScope}.`,
						}),
						ctx,
					);
					return null;
				},
				registerSite: async (input, ctx) => {
					const boardScope = await readScope(ctx);
					let ok = false;
					let replaced = false;
					let reason = "";
					let nextFrameSites: readonly Pick<SiteDescriptor, "entryUrl" | "renderMode">[] = [];
					await sites.update((current) => {
						const result = upsertSite(current, input, boardScope, { allowVisibilityEscalation: true });
						if (!result.ok) {
							reason = result.reason;
							return current;
						}
						ok = true;
						replaced = result.value.replaced;
						reason = `${replaced ? "Updated" : "Registered"} site "${input.id}" (${input.visibility}).`;
						const mapped = result.value.sites.map((site) => ({
							...site,
							sandbox: [...site.sandbox],
							allowQueryKeys: [...site.allowQueryKeys],
						}));
						nextFrameSites = mapped.map((site) => ({
							entryUrl: site.entryUrl,
							renderMode: site.renderMode,
						}));
						return mapped;
					}, ctx);
					if (ok) {
						recordBoardSites(thing, nextFrameSites);
					}
					if (ok && replaced) {
						await proposals.update((current) => [...supersedeSiteProposals(current, input.id)], ctx);
					}
					await lastAudit.update(
						() => ({
							action: "registerSite",
							outcome: ok ? (replaced ? "updated_and_superseded" : "registered") : "rejected",
							allowed: ok,
							reason: reason.slice(0, 240),
						}),
						ctx,
					);
					return null;
				},
				importDescriptors: async ({ json }, ctx) => {
					const boardScope = await readScope(ctx);
					const parsed = importSiteDescriptorsJson(json, boardScope);
					if (!parsed.ok) {
						await lastAudit.update(
							() => ({
								action: "importDescriptors",
								outcome: "rejected",
								allowed: false,
								reason: parsed.reason.slice(0, 240),
							}),
							ctx,
						);
						return null;
					}
					let imported = 0;
					let rejectedReason = "";
					const replacedIds: string[] = [];
					let nextFrameSites: readonly Pick<SiteDescriptor, "entryUrl" | "renderMode">[] = [];
					await sites.update((current) => {
						let acc: readonly SiteDescriptor[] = current;
						for (const item of parsed.value) {
							const merged = upsertSite(acc, item, boardScope, { allowVisibilityEscalation: false });
							if (!merged.ok) {
								rejectedReason = merged.reason;
								return current;
							}
							if (merged.value.replaced) {
								replacedIds.push(item.id);
							}
							acc = merged.value.sites;
							imported += 1;
						}
						const mapped = acc.map((site) => ({
							...site,
							sandbox: [...site.sandbox],
							allowQueryKeys: [...site.allowQueryKeys],
						}));
						nextFrameSites = mapped.map((site) => ({
							entryUrl: site.entryUrl,
							renderMode: site.renderMode,
						}));
						return mapped;
					}, ctx);
					if (rejectedReason) {
						await lastAudit.update(
							() => ({
								action: "importDescriptors",
								outcome: "rejected",
								allowed: false,
								reason: rejectedReason.slice(0, 240),
							}),
							ctx,
						);
						return null;
					}
					recordBoardSites(thing, nextFrameSites);
					if (replacedIds.length > 0) {
						await proposals.update((current) => {
							let next = current;
							for (const id of replacedIds) {
								next = supersedeSiteProposals(next, id);
							}
							return [...next];
						}, ctx);
					}
					await lastAudit.update(
						() => ({
							action: "importDescriptors",
							outcome: "imported",
							allowed: true,
							reason: `Imported ${String(imported)} site descriptor(s) into ${boardScope}.`,
						}),
						ctx,
					);
					return null;
				},
				setActiveSite: async ({ id }, ctx) => {
					let foundId = "";
					await sites.update((current) => {
						const match = current.find((item) => item.id === id);
						if (match) foundId = match.id;
						return current;
					}, ctx);
					if (!foundId) return null;
					await activeSiteId.update(() => foundId, ctx);
					await activePath.update(() => "/", ctx);
					return null;
				},
				navigate: async ({ path }, ctx) => {
					let activeId = "";
					await activeSiteId.update((current) => {
						activeId = current;
						return current;
					}, ctx);
					let allowPath = true;
					let allowHash = true;
					let allowQueryKeys: readonly string[] = [];
					let found = false;
					await sites.update((current) => {
						const site = current.find((item) => item.id === activeId);
						if (site) {
							found = true;
							allowPath = site.allowPath;
							allowHash = site.allowHash;
							allowQueryKeys = [...site.allowQueryKeys];
						}
						return current;
					}, ctx);
					if (!found) {
						await lastAudit.update(
							() => ({
								action: "navigate",
								outcome: "rejected",
								allowed: false,
								reason: "No active site selected.",
							}),
							ctx,
						);
						return null;
					}
					const sanitized = sanitizeNavigationPath(path, { allowPath, allowHash, allowQueryKeys });
					if (!sanitized.ok) {
						await lastAudit.update(
							() => ({
								action: "navigate",
								outcome: "rejected",
								allowed: false,
								reason: sanitized.reason.slice(0, 240),
							}),
							ctx,
						);
						return null;
					}
					await activePath.update(() => sanitized.value, ctx);
					await lastAudit.update(
						() => ({
							action: "navigate",
							outcome: "navigated",
							allowed: true,
							reason: `Navigated to ${sanitized.value.slice(0, 180)}.`,
						}),
						ctx,
					);
					return null;
				},
				joinBackstage: async (input, ctx) => {
					const boardScope = await readScope(ctx);
					const nowMs = Date.now();
					let ok = false;
					let reason = "";
					await members.update((current) => {
						const joined = joinBackstageMember(current, input, boardScope, nowMs);
						if (!joined.ok) {
							reason = joined.reason;
							return current;
						}
						ok = true;
						reason = `${input.label} (${input.kind}) joined ${boardScope} backstage.`;
						return [...joined.value];
					}, ctx);
					await lastAudit.update(
						() => ({
							action: "joinBackstage",
							outcome: ok ? "joined" : "rejected",
							allowed: ok,
							reason: reason.slice(0, 240),
						}),
						ctx,
					);
					return null;
				},
				leaveBackstage: async ({ id }, ctx) => {
					await members.update((current) => current.filter((member) => member.id !== id), ctx);
					return null;
				},
				addAnnotation: async (input, ctx) => {
					const text = stripControl(input.text, 400);
					if (!text) return null;
					const target = input.tier === "shared" ? sharedAnnotations : internalAnnotations;
					await target.update(
						(current) =>
							[
								{
									id: `note-${input.tier}-${String(current.length + 1)}`,
									siteId: stripControl(input.siteId, 64),
									path: stripControl(input.path, 256) || "/",
									authorId: stripControl(input.authorId, 64) || "operator",
									authorKind: input.authorKind,
									tier: input.tier,
									text,
								},
								...current,
							].slice(0, MAX_ANNOTATIONS),
						ctx,
					);
					return null;
				},
				stageProposal: async (input, ctx) => {
					const next: SiteProposal = {
						id: stripControl(input.id, 64) || "prop-1",
						siteId: stripControl(input.siteId, 64),
						kind: input.kind,
						summary: stripControl(input.summary, 200),
						targetVisibility: input.targetVisibility,
						targetDomain: input.targetDomain.trim().toLowerCase(),
						status: "pending",
						stagedBy: stripControl(input.stagedBy, 64) || "agent",
						stagedByKind: input.stagedByKind,
						decidedBy: "",
						decisionNote: "",
					};
					await proposals.update(
						(current) => [next, ...current.filter((item) => item.id !== next.id)].slice(0, MAX_PROPOSALS),
						ctx,
					);
					await lastAudit.update(
						() => ({
							action: "stageProposal",
							outcome: "pending",
							allowed: true,
							reason: `Staged ${next.kind} proposal "${next.id}" on ${next.siteId}.`,
						}),
						ctx,
					);
					return null;
				},
				decideProposal: async (input, ctx) => {
					const derivedActorKind: MemberKind =
						caller.kind === "person" ? "person" : caller.kind === "agent" ? "agent" : "session";
					const derivedDecidedBy = caller.kind === "person" ? caller.person : caller.kind;
					let allowed = false;
					let reason = "";
					type DecidedHandoff = NonNullable<ReturnType<typeof decideSiteProposal>["handoff"]>;
					let handoff: DecidedHandoff | null = null;
					await proposals.update((current) => {
						const result = decideSiteProposal(current, {
							...input,
							actorKind: derivedActorKind,
							decidedBy: derivedDecidedBy,
						});
						allowed = result.allowed;
						reason = result.reason;
						handoff = result.handoff;
						return [...result.proposals];
					}, ctx);
					const createdHandoff = handoff as DecidedHandoff | null;
					if (createdHandoff) {
						await adminHandoffs.update(
							(current) =>
								[createdHandoff, ...current.filter((item) => item.id !== createdHandoff.id)].slice(
									0,
									MAX_HANDOFFS,
								),
							ctx,
						);
					}
					await lastAudit.update(
						() => ({
							action: "decideProposal",
							outcome: allowed ? (handoff ? "approved_handoff" : input.decision) : "rejected",
							allowed,
							reason: reason.slice(0, 240),
						}),
						ctx,
					);
					return null;
				},
			};
		},
	});
});
