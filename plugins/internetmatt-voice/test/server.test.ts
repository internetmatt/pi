// Server tests for `internetmatt.voice` via Pi Roam's kindServer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { VoiceConsoleKind } from "../contract.ts";
import { voicePlugin } from "../plugin.ts";
import voiceServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof VoiceConsoleKind>;
beforeEach(async () => {
	k = await kindServer({ name: voicePlugin.name, root: ROOT, server: voiceServer }, VoiceConsoleKind, context);
});
afterEach(() => k.close());

it("lets a Participant run PTT, barge-in interrupt, provider validation, and lead reply provenance", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "participant");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		await ref.setProvider!(
			{
				preset: "mlx",
				baseUrl: "http://remote.example.com/v1",
				model: "mlx-community/gemma-3-12b-it-4bit",
				transport: "webspeech",
				realtimeWsUrl: "",
			},
			ctx,
		);
		await until(ref.lastAudit!, (a) => a.outcome === "rejected", within("insecure provider rejected", ctx));

		await ref.setProvider!(
			{
				preset: "mlx",
				baseUrl: "http://127.0.0.1:8080/v1",
				model: "mlx-community/gemma-3-12b-it-4bit",
				transport: "webspeech",
				realtimeWsUrl: "",
			},
			ctx,
		);
		await until(ref.provider!, (p) => p.preset === "mlx", within("mlx provider saved", ctx));

		await ref.assistantStart!({ responseId: "resp-42" }, ctx);
		await until(ref.voiceState!, (s) => s === "speaking", within("speaking", ctx));

		await ref.submitTranscript!({ text: "wait stop check status" }, ctx);
		await until(ref.voiceState!, (s) => s === "interrupted", within("barge-in interrupted", ctx));
		await until(ref.activeResponseId!, (id) => id === "", within("response cleared", ctx));
		await until(
			ref.turns!,
			(list) => list.length === 1 && list[0]?.authority === "read_only_draft",
			within("read-only draft turn", ctx),
		);

		await ref.recordLeadReply!(
			{
				text: "All local checks are green.",
				requestedModel: "mlx-community/gemma-3-12b-it-4bit",
				reportedModel: "fallback-model",
			},
			ctx,
		);
		await until(
			ref.lastAudit!,
			(a) => a.outcome === "model_mismatch" && a.modelMismatch === true,
			within("model mismatch recorded", ctx),
		);
	});
});

it("lets a Viewer read the voice console without mutating it", async () => {
	const sam = await k.person("Sam");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: sam.person }, "viewer");
	await k.holding(sam, k.pi, board, async (ref, ctx) => {
		assert.equal(ref.pttDown, undefined);
		assert.equal(ref.submitTranscript, undefined);
		assert.equal(ref.setProvider, undefined);
		await until(ref.voiceState!, (s) => s === "idle", within("default idle state", ctx));
	});
});
