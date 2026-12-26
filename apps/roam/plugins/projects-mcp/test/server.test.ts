// Server permission tests for pi.projects-mcp via Pi Roam's kindServer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ProjectsCatalogKind } from "../contract.ts";
import { projectsMcpPlugin } from "../plugin.ts";
import projectsMcpServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const stubConnections = {
	name: "stub-connections",
	facet: defineFacet((host, self) => {
		const keep = {
			reach: async () => {
				throw new Error("unreachable");
			},
			status: () => "unavailable" as const,
		};
		host.serve(MachineConnections, {
			compose: () => keep,
		});
		self.contribute(MachineConnections, keep);
	}),
};

let k: KindServer<typeof ProjectsCatalogKind>;
beforeEach(async () => {
	k = await kindServer(
		{ name: projectsMcpPlugin.name, root: ROOT, server: projectsMcpServer },
		ProjectsCatalogKind,
		context,
		[stubConnections],
	);
});
afterEach(() => k.close());

it("fails closed when the local machine is unavailable without persisting projectsRoot or scanning", async () => {
	const sam = await k.person("Sam");
	const catalog = await k.thingIn(k.pi);
	await k.role(k.pi, catalog, { kind: "person", person: sam.person }, "participant");
	await k.holding(sam, k.pi, catalog, async (ref, ctx) => {
		await assert.rejects(
			() => ref.setProjectsRoot!({ root: "/tmp" }, ctx),
			/local machine is unavailable|forbidden/i,
		);
		await until(ref.projectsRoot!, (val) => val === "", within("root remains empty", ctx));
		await until(ref.projects!, (list) => list.length === 0, within("no projects scanned", ctx));
	});
});
