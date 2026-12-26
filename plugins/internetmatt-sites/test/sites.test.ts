// Unit tests for pure `internetmatt.sites` validation, isolation, presence TTL, and proposal rules.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	AGENT_TTL_MS,
	decideSiteProposal,
	exportSiteDescriptorsJson,
	importSiteDescriptorsJson,
	isMemberOnline,
	joinBackstageMember,
	SESSION_TTL_MS,
	type SiteDescriptor,
	sanitizeNavigationPath,
	supersedeSiteProposals,
	upsertSite,
	validateSiteDescriptor,
} from "../sites.ts";

const LOCAL_SITE: SiteDescriptor = {
	id: "docs-local",
	title: "Docs Local",
	scope: "work",
	visibility: "local",
	domain: "localhost",
	entryUrl: "http://127.0.0.1:4321/",
	renderMode: "iframe",
	publicInteraction: "read-only",
	deliveryTarget: "none",
	publicFacadeUrl: "",
	sandbox: ["allow-scripts", "allow-same-origin"],
	referrerPolicy: "no-referrer",
	allowPath: true,
	allowHash: true,
	allowQueryKeys: ["tab", "filter", "token"],
};

describe("sites domain", () => {
	it("validates Scope, Delivery Target, Public Facade, and non-loopback HTTPS invariants", () => {
		assert.equal(validateSiteDescriptor(LOCAL_SITE, "work").ok, true);
		assert.equal(validateSiteDescriptor(LOCAL_SITE, "home").ok, false);
		assert.equal(validateSiteDescriptor({ ...LOCAL_SITE, deliveryTarget: "static-deploy" }, "work").ok, false);
		assert.equal(validateSiteDescriptor({ ...LOCAL_SITE, publicInteraction: "public-guide" }, "work").ok, false);
		assert.equal(
			validateSiteDescriptor(
				{ ...LOCAL_SITE, visibility: "private", domain: "app.example.com", entryUrl: "http://app.example.com/" },
				"work",
			).ok,
			false,
		);
		assert.equal(
			validateSiteDescriptor(
				{
					...LOCAL_SITE,
					id: "demo-pub",
					visibility: "public",
					domain: "demo.example.com",
					entryUrl: "https://demo.example.com/",
					deliveryTarget: "edge-proxy",
					publicInteraction: "public-guide",
					publicFacadeUrl: "https://facade.example.com/_pi-roam/admin",
				},
				"work",
			).ok,
			false,
		);
		assert.equal(
			validateSiteDescriptor(
				{
					...LOCAL_SITE,
					id: "demo-pub",
					visibility: "public",
					domain: "demo.example.com",
					entryUrl: "https://demo.example.com/",
					deliveryTarget: "edge-proxy",
					publicInteraction: "public-guide",
					publicFacadeUrl: "https://facade.example.com/guide",
				},
				"work",
			).ok,
			true,
		);
	});

	it("sanitizes navigation paths and strips sensitive query keys", () => {
		const checked = validateSiteDescriptor(LOCAL_SITE, "work");
		assert.equal(checked.ok, true);
		if (!checked.ok) return;
		assert.equal(checked.value.allowQueryKeys.includes("token"), false);

		assert.equal(sanitizeNavigationPath("/docs/../secret", checked.value).ok, false);
		assert.equal(sanitizeNavigationPath("/docs%2fadmin", checked.value).ok, false);
		assert.equal(sanitizeNavigationPath("//evil.example/x", checked.value).ok, false);
		assert.equal(sanitizeNavigationPath("/.//other.example/path", checked.value).ok, false);
		assert.equal(sanitizeNavigationPath("/a/..//other.example", checked.value).ok, false);
		assert.equal(sanitizeNavigationPath("/\\other.example", checked.value).ok, false);
		const ok = sanitizeNavigationPath("/docs?tab=api&token=leak&extra=drop#intro", checked.value);
		assert.deepEqual(ok, { ok: true, value: "/docs?tab=api#intro" });
	});

	it("strips unknown import fields and forbids visibility escalation on import", () => {
		const exported = exportSiteDescriptorsJson([LOCAL_SITE]);
		const parsed = importSiteDescriptorsJson(exported, "work");
		assert.equal(parsed.ok, true);

		const withUnknown = JSON.stringify({
			schema: "site.descriptor.v1",
			id: "docs-local",
			title: "Docs Local",
			scope: "work",
			visibility: "public",
			domain: "docs.example.com",
			entryUrl: "https://docs.example.com/",
			deliveryTarget: "static-deploy",
			publicInteraction: "read-only",
			secretLeak: "should-be-dropped",
		});
		const imported = importSiteDescriptorsJson(withUnknown, "work");
		assert.equal(imported.ok, true);
		if (!imported.ok) return;
		assert.equal("secretLeak" in imported.value[0]!, false);

		const escalated = upsertSite([LOCAL_SITE], imported.value[0]!, "work", { allowVisibilityEscalation: false });
		assert.equal(escalated.ok, false);
	});

	it("enforces single-Scope non-person Backstage membership and lazy session pruning", () => {
		const now = 10_000_000;
		const crossScope = joinBackstageMember(
			[],
			{ id: "home-agent", label: "Home Voice", kind: "agent", role: "lead", scope: "home", activePath: "/" },
			"work",
			now,
		);
		assert.equal(crossScope.ok, false);

		const withOld = [
			{
				id: "old-sess",
				label: "Stale",
				kind: "session" as const,
				role: "coder",
				scope: "work" as const,
				activePath: "/",
				lastSeenAt: now - SESSION_TTL_MS - 1,
			},
			{
				id: "agent-1",
				label: "Reviewer",
				kind: "agent" as const,
				role: "reviewer",
				scope: "work" as const,
				activePath: "/",
				lastSeenAt: now - AGENT_TTL_MS - 1,
			},
		];
		assert.equal(isMemberOnline(withOld[0]!, now), false);
		assert.equal(isMemberOnline(withOld[1]!, now), false);

		const joined = joinBackstageMember(
			withOld,
			{ id: "sess-new", label: "Active", kind: "session", role: "coder", scope: "work", activePath: "/" },
			"work",
			now,
		);
		assert.equal(joined.ok, true);
		if (!joined.ok) return;
		assert.equal(
			joined.value.some((m) => m.id === "old-sess"),
			false,
		);
		assert.equal(
			joined.value.some((m) => m.id === "sess-new"),
			true,
		);
	});

	it("supersedes pending proposals on Site edit and enforces person-click-only approval with Admin handoff", () => {
		const base = [
			{
				id: "prop-1",
				siteId: "docs-local",
				kind: "bind-domain" as const,
				summary: "Expose docs.example.com",
				targetVisibility: "public" as const,
				targetDomain: "docs.example.com",
				status: "pending" as const,
				stagedBy: "codex-1",
				stagedByKind: "session" as const,
				decidedBy: "",
				decisionNote: "",
			},
		];
		const superseded = supersedeSiteProposals(base, "docs-local");
		assert.equal(superseded[0]?.status, "superseded");

		const agentApprove = decideSiteProposal(base, {
			id: "prop-1",
			decision: "approved",
			inputKind: "click",
			actorKind: "agent",
			decidedBy: "agent-1",
			note: "nope",
		});
		assert.equal(agentApprove.allowed, false);

		const spokenApprove = decideSiteProposal(base, {
			id: "prop-1",
			decision: "approved",
			inputKind: "spoken",
			actorKind: "person",
			decidedBy: "operator",
			note: "approve it",
		});
		assert.equal(spokenApprove.allowed, false);

		const clicked = decideSiteProposal(base, {
			id: "prop-1",
			decision: "approved",
			inputKind: "click",
			actorKind: "person",
			decidedBy: "operator",
			note: "Approved in UI",
		});
		assert.equal(clicked.allowed, true);
		assert.equal(clicked.proposals[0]?.status, "approved");
		assert.equal(clicked.handoff?.domain, "docs.example.com");
	});
});
