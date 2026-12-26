// Server tests for `internetmatt.voice` via Pi Roam's kindServer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { VoiceConsoleKind } from "../contract.ts";
import { voicePlugin } from "../plugin.ts";
import voiceServer, { createVoiceServer } from "../server.ts";
import { MAX_VOICE_TURNS } from "../voice.ts";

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
		assert.equal(ref.requestLeadReply, undefined);
		assert.equal(ref.finishPlayback, undefined);
		assert.equal(ref.setProvider, undefined);
		await until(ref.voiceState!, (s) => s === "idle", within("default idle state", ctx));
	});
});

it("returns reduction outcome, proxies lead replies server-side, preserves playback until finishPlayback, and keeps unique turn IDs", async () => {
	let fetchCalls = 0;
	let lastPayload: { messages?: { role?: string; content?: string }[] } | null = null;
	const mockFetch: typeof globalThis.fetch = async (_input, init) => {
		fetchCalls += 1;
		if (typeof init?.body === "string") {
			lastPayload = JSON.parse(init.body) as { messages?: { role?: string; content?: string }[] };
		}
		return new Response(
			JSON.stringify({ model: "gemma-3-12b-it", choices: [{ message: { content: "All systems green." } }] }),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	};
	const mk = await kindServer(
		{ name: voicePlugin.name, root: ROOT, server: createVoiceServer(mockFetch) },
		VoiceConsoleKind,
		context,
	);
	try {
		const sam = await mk.person("Sam");
		const board = await mk.thingIn(mk.pi);
		await mk.role(mk.pi, board, { kind: "person", person: sam.person }, "participant");
		await mk.holding(sam, mk.pi, board, async (ref, ctx) => {
			const filler = await ref.submitTranscript!({ text: "um uh" }, ctx);
			assert.equal(filler.accepted, false);
			assert.equal(filler.kind, "ignored_filler");

			const accepted = await ref.submitTranscript!({ text: "check build status please" }, ctx);
			assert.equal(accepted.accepted, true);
			assert.equal(accepted.kind, "accepted");

			const lead = await ref.requestLeadReply!({ text: "check build status please" }, ctx);
			assert.equal(fetchCalls, 1);
			assert.equal(lead.ok, true);
			assert.equal(lead.reply, "All systems green.");
			assert.equal(lead.reportedModel, "gemma-3-12b-it");
			const sentMatches = (lastPayload?.messages ?? []).filter(
				(m) => m.role === "user" && m.content === "check build status please",
			);
			assert.equal(sentMatches.length, 1);

			await ref.assistantStart!({ responseId: "resp-live-1" }, ctx);
			await until(ref.voiceState!, (s) => s === "speaking", within("speaking active", ctx));
			await ref.recordLeadReply!(
				{ text: lead.reply, requestedModel: lead.requestedModel, reportedModel: lead.reportedModel },
				ctx,
			);
			await until(ref.turns!, (list) => list.some((t) => t.role === "assistant"), within("reply recorded", ctx));
			assert.equal(ref.voiceState!.value, "speaking");
			assert.equal(ref.activeResponseId!.value, "resp-live-1");

			await ref.finishPlayback!({ responseId: "resp-stale" }, ctx);
			assert.equal(ref.voiceState!.value, "speaking");
			assert.equal(ref.activeResponseId!.value, "resp-live-1");

			await ref.finishPlayback!({ responseId: "resp-live-1" }, ctx);
			await until(ref.voiceState!, (s) => s === "idle", within("playback finished", ctx));
			await until(ref.activeResponseId!, (id) => id === "", within("response cleared after finish", ctx));

			for (let i = 0; i < 46; i += 1) {
				await ref.recordLeadReply!(
					{ text: `reply ${String(i)}`, requestedModel: "gemma-3-12b-it", reportedModel: "gemma-3-12b-it" },
					ctx,
				);
			}
			await until(
				ref.turns!,
				(list) => list.length === MAX_VOICE_TURNS && list.at(-1)?.text === "reply 45",
				within("capped turns", ctx),
			);
			const ids = new Set(ref.turns!.value.map((t) => t.id));
			assert.equal(ids.size, MAX_VOICE_TURNS);
		});
	} finally {
		await mk.close();
	}
});
