// Server tests for `internetmatt.slack-bridge` via Pi Roam's kindServer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SlackBridgeKind } from "../contract.ts";
import { slackBridgePlugin } from "../plugin.ts";
import slackBridgeServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof SlackBridgeKind>;
beforeEach(async () => {
	k = await kindServer(
		{ name: slackBridgePlugin.name, root: ROOT, server: slackBridgeServer },
		SlackBridgeKind,
		context,
	);
});
afterEach(() => k.close());

it("lets a Participant bind channels, queue egress approvals, and enforce click consent", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "participant");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		await ref.bindChannel!(
			{
				id: "code-main",
				channelId: "C0123ABCD",
				label: "Code Main",
				domain: "coding",
				mode: "approval-gate",
			},
			ctx,
		);
		await until(ref.channels!, (list) => list.length === 1, within("channels", ctx));

		await ref.enqueueApproval!(
			{
				id: "req-100",
				sandboxId: "sandbox-1",
				targetHost: "api.example.com",
				port: 443,
				reason: "Egress denied by policy",
				policyChunk: "allow api.example.com:443",
			},
			ctx,
		);
		await until(ref.approvals!, (list) => list.length === 1 && list[0]?.status === "pending", within("queued", ctx));

		await ref.decideApproval!(
			{
				id: "req-100",
				decision: "approved",
				inputKind: "spoken",
				decidedBy: "voice",
				note: "approve req-100",
			},
			ctx,
		);
		await until(
			ref.lastAudit!,
			(audit) => audit.requestId === "req-100" && audit.allowed === false,
			within("spoken denied", ctx),
		);
		await until(ref.approvals!, (list) => list[0]?.status === "pending", within("still pending", ctx));

		await ref.decideApproval!(
			{
				id: "req-100",
				decision: "approved",
				inputKind: "click",
				decidedBy: "operator",
				note: "Clicked approve",
			},
			ctx,
		);
		await until(
			ref.lastAudit!,
			(audit) => audit.requestId === "req-100" && audit.allowed === true,
			within("click approved audit", ctx),
		);
		await until(ref.approvals!, (list) => list[0]?.status === "approved", within("approved status", ctx));
	});
});

it("lets a Viewer read the bridge board without mutating it", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "viewer");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		assert.equal(ref.bindChannel, undefined);
		assert.equal(ref.enqueueApproval, undefined);
		assert.equal(ref.decideApproval, undefined);
		await until(ref.approvals!, (list) => list.length === 0, within("default approvals", ctx));
	});
});
