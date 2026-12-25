// Server tests for `internetmatt.sites` via Pi Roam's kindServer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SitesBoardKind } from "../contract.ts";
import { sitesPlugin } from "../plugin.ts";
import sitesServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof SitesBoardKind>;
beforeEach(async () => {
	k = await kindServer({ name: sitesPlugin.name, root: ROOT, server: sitesServer }, SitesBoardKind, context);
});
afterEach(() => k.close());

it("enforces Scope isolation, route sanitization, supersede-on-edit, and Admin handoffs", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "participant");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		await ref.configureScope!({ scope: "work" }, ctx);
		await until(ref.scope!, (s) => s === "work", within("scope work", ctx));

		await ref.registerSite!(
			{
				id: "docs-site",
				title: "Docs Preview",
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
				allowQueryKeys: ["tab"],
			},
			ctx,
		);
		await until(ref.sites!, (list) => list.length === 1, within("site registered", ctx));
		await ref.setActiveSite!({ id: "docs-site" }, ctx);
		await until(ref.activeSiteId!, (id) => id === "docs-site", within("active site", ctx));

		await ref.joinBackstage!(
			{ id: "home-lead", label: "Home Lead", kind: "agent", role: "lead", scope: "home", activePath: "/" },
			ctx,
		);
		await until(
			ref.lastAudit!,
			(a) => a.action === "joinBackstage" && a.allowed === false,
			within("cross-scope denied", ctx),
		);

		await ref.joinBackstage!(
			{ id: "sess-1", label: "Coder Session", kind: "session", role: "coder", scope: "work", activePath: "/" },
			ctx,
		);
		await until(ref.members!, (list) => list.length === 1, within("same-scope joined", ctx));

		await ref.navigate!({ path: "/guide?tab=api&token=secret#top" }, ctx);
		await until(ref.activePath!, (p) => p === "/guide?tab=api#top", within("sanitized nav", ctx));

		await ref.addAnnotation!(
			{
				siteId: "docs-site",
				path: "/guide",
				authorId: "sam",
				authorKind: "person",
				tier: "shared",
				text: "Looks good",
			},
			ctx,
		);
		await ref.addAnnotation!(
			{
				siteId: "docs-site",
				path: "/guide",
				authorId: "sam",
				authorKind: "person",
				tier: "internal",
				text: "Internal note",
			},
			ctx,
		);
		await until(ref.sharedAnnotations!, (list) => list.length === 1, within("shared note", ctx));
		await until(ref.internalAnnotations!, (list) => list.length === 1, within("internal note", ctx));

		await ref.stageProposal!(
			{
				id: "prop-1",
				siteId: "docs-site",
				kind: "bind-domain",
				summary: "Bind docs.example.com",
				targetVisibility: "public",
				targetDomain: "docs.example.com",
				stagedBy: "sess-1",
				stagedByKind: "session",
			},
			ctx,
		);
		await ref.registerSite!(
			{
				id: "docs-site",
				title: "Docs Preview v2",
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
				allowQueryKeys: ["tab"],
			},
			ctx,
		);
		await until(
			ref.proposals!,
			(list) => list.find((p) => p.id === "prop-1")?.status === "superseded",
			within("superseded on edit", ctx),
		);

		await ref.stageProposal!(
			{
				id: "prop-2",
				siteId: "docs-site",
				kind: "bind-domain",
				summary: "Bind docs.example.com v2",
				targetVisibility: "public",
				targetDomain: "docs.example.com",
				stagedBy: "sess-1",
				stagedByKind: "session",
			},
			ctx,
		);
		await ref.decideProposal!(
			{
				id: "prop-2",
				decision: "approved",
				inputKind: "spoken",
				actorKind: "person",
				decidedBy: "sam",
				note: "voice attempt",
			},
			ctx,
		);
		await until(
			ref.lastAudit!,
			(a) => a.action === "decideProposal" && a.allowed === false,
			within("spoken denied", ctx),
		);

		await ref.decideProposal!(
			{
				id: "prop-2",
				decision: "approved",
				inputKind: "click",
				actorKind: "person",
				decidedBy: "sam",
				note: "approved in UI",
			},
			ctx,
		);
		await until(
			ref.adminHandoffs!,
			(list) => list.length === 1 && list[0]?.domain === "docs.example.com",
			within("admin handoff recorded", ctx),
		);
	});
});

it("keeps Viewer read-only and blocks access to internalAnnotations", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "viewer");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		assert.equal(ref.registerSite, undefined);
		assert.equal(ref.decideProposal, undefined);
		assert.equal(ref.internalAnnotations, undefined);
		await until(ref.sharedAnnotations!, (list) => list.length === 0, within("shared readable", ctx));
	});
});
