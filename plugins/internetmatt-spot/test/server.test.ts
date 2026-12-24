// Server tests for `internetmatt.spot` via Pi Roam's kindServer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SpotBoardKind } from "../contract.ts";
import { spotPlugin } from "../plugin.ts";
import spotServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof SpotBoardKind>;
beforeEach(async () => {
	k = await kindServer({ name: spotPlugin.name, root: ROOT, server: spotServer }, SpotBoardKind, context);
});
afterEach(() => k.close());

it("lets a Participant switch domains, add typed spots, and record consent checks", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "participant");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		await ref.selectDomain!({ domain: "coding" }, ctx);
		await until(ref.activeDomain!, (domain) => domain === "coding", within("active domain", ctx));

		await ref.addSpot!({ id: "feat-1", name: "Feature Loop", domain: "media" }, ctx);
		await until(ref.spots!, (list) => list.length === 1, within("spots", ctx));

		await ref.selectSpot!({ id: "feat-1" }, ctx);
		await until(ref.activeDomain!, (domain) => domain === "media", within("spot domain switch", ctx));
		await until(ref.layout!, (mode) => mode === "canvas", within("spot default layout", ctx));

		await ref.checkActionConsent!({ domain: "coding", actionId: "merge-pr", inputKind: "spoken" }, ctx);
		await until(
			ref.lastConsent!,
			(audit) => audit.actionId === "merge-pr" && audit.allowed === false,
			within("consent audit", ctx),
		);
	});
});

it("lets a Viewer read the board without mutating it", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "viewer");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		assert.equal(ref.selectDomain, undefined);
		assert.equal(ref.addSpot, undefined);
		assert.equal(ref.checkActionConsent, undefined);
		await until(ref.activeDomain!, (domain) => domain === "home", within("default domain", ctx));
	});
});
