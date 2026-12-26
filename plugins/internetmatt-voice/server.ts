// Server facet for `internetmatt.voice`: persists PTT state, turn-taking preset,
// local Gemma provider settings, turn history, and fail-closed spoken-authority audit.

import { randomUUID } from "node:crypto";
import { arr, defineFacet, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	GemmaProviderSchema,
	VoiceAuditSchema,
	VoiceConsoleKind,
	VoicePresetSchema,
	VoiceStateSchema,
	VoiceTurnEntrySchema,
} from "./contract.ts";
import { voicePlugin } from "./plugin.ts";
import {
	appendVoiceTurn,
	buildGemmaLeadRequest,
	DEFAULT_VOICE_PROVIDER,
	detectModelMismatch,
	formatSpokenReply,
	type GemmaProviderConfig,
	reduceVoiceTranscript,
	stripControl,
	type VoicePresetId,
	type VoiceSessionState,
	type VoiceTurnEntry,
	validateProviderBaseUrl,
	validateRealtimeWsUrl,
} from "./voice.ts";

const VoiceState = voicePlugin.thingValue(VoiceConsoleKind, "voice-state", {
	version: 1,
	schema: VoiceStateSchema,
	empty: "idle",
});

const Preset = voicePlugin.thingValue(VoiceConsoleKind, "preset", {
	version: 1,
	schema: VoicePresetSchema,
	empty: "conversational",
});

const Provider = voicePlugin.thingValue(VoiceConsoleKind, "provider", {
	version: 1,
	schema: GemmaProviderSchema,
	empty: DEFAULT_VOICE_PROVIDER,
});

const ActiveResponseId = voicePlugin.thingValue(VoiceConsoleKind, "active-response-id", {
	version: 1,
	schema: str(),
	empty: "",
});

const Turns = voicePlugin.thingValue(VoiceConsoleKind, "turns", {
	version: 1,
	schema: arr(VoiceTurnEntrySchema),
	empty: [],
});

const LastAudit = voicePlugin.thingValue(VoiceConsoleKind, "last-audit", {
	version: 1,
	schema: VoiceAuditSchema,
	empty: {
		action: "init",
		outcome: "ready",
		authority: "read_only_draft",
		requestedModel: DEFAULT_VOICE_PROVIDER.model,
		reportedModel: "",
		modelMismatch: false,
		reason: "Voice Lead ready. Spoken turns are read-only drafts.",
	},
});

const MAX_LEAD_RESPONSE_BYTES = 128 * 1024;
const LEAD_REQUEST_TIMEOUT_MS = 30_000;

async function readBoundedJson(response: Response): Promise<unknown> {
	const text = await response.text();
	if (text.length > MAX_LEAD_RESPONSE_BYTES) {
		throw new Error("Provider response exceeded size limit.");
	}
	return JSON.parse(text) as unknown;
}

/** Build the server facet with an injectable `fetch` implementation for deterministic tests. */
export function createVoiceServer(fetchImpl: typeof globalThis.fetch = globalThis.fetch) {
	return defineFacet((host) => {
		thingServer(host, VoiceConsoleKind, {
			values: [VoiceState, Preset, Provider, ActiveResponseId, Turns, LastAudit],
			implement: ({ thing, self }) => {
				const voiceState = VoiceState.at(self, thing);
				const preset = Preset.at(self, thing);
				const provider = Provider.at(self, thing);
				const activeResponseId = ActiveResponseId.at(self, thing);
				const turns = Turns.at(self, thing);
				const lastAudit = LastAudit.at(self, thing);

				return {
					voiceState: () => voiceState.value,
					preset: () => preset.value,
					provider: () => provider.value,
					activeResponseId: () => activeResponseId.value,
					turns: () => turns.value,
					lastAudit: () => lastAudit.value,
					setPreset: async ({ preset: next }, ctx) => {
						await preset.update(() => next, ctx);
						await lastAudit.update(
							(current) => ({
								...current,
								action: "setPreset",
								outcome: next,
								reason: `Turn-taking preset set to ${next}.`,
							}),
							ctx,
						);
						return null;
					},
					setProvider: async (input, ctx) => {
						const baseCheck = validateProviderBaseUrl(input.baseUrl);
						if (!baseCheck.ok) {
							await lastAudit.update(
								(current) => ({
									...current,
									action: "setProvider",
									outcome: "rejected",
									reason: baseCheck.reason.slice(0, 240),
								}),
								ctx,
							);
							return null;
						}
						const wsCheck = validateRealtimeWsUrl(input.realtimeWsUrl);
						if (!wsCheck.ok) {
							await lastAudit.update(
								(current) => ({
									...current,
									action: "setProvider",
									outcome: "rejected",
									reason: wsCheck.reason.slice(0, 240),
								}),
								ctx,
							);
							return null;
						}
						const cleanModel = stripControl(input.model, 128) || DEFAULT_VOICE_PROVIDER.model;
						await provider.update(
							() => ({
								preset: input.preset,
								baseUrl: baseCheck.url,
								model: cleanModel,
								transport: input.transport,
								realtimeWsUrl: wsCheck.url,
							}),
							ctx,
						);
						await lastAudit.update(
							() => ({
								action: "setProvider",
								outcome: "saved",
								authority: "read_only_draft",
								requestedModel: cleanModel,
								reportedModel: "",
								modelMismatch: false,
								reason: `Saved ${input.preset} provider (${cleanModel}) over ${input.transport}.`,
							}),
							ctx,
						);
						return null;
					},
					pttDown: async (_args, ctx) => {
						let cancelled = "";
						await activeResponseId.update((current) => {
							cancelled = current;
							return "";
						}, ctx);
						await voiceState.update(() => "listening_ptt", ctx);
						await lastAudit.update(
							(current) => ({
								...current,
								action: "pttDown",
								outcome: cancelled ? "interrupted_and_listening" : "listening_ptt",
								authority: "read_only_draft",
								reason: cancelled ? `PTT interrupted response ${cancelled}.` : "PTT listening started.",
							}),
							ctx,
						);
						return null;
					},
					pttUp: async (_args, ctx) => {
						await voiceState.update((current) => (current === "listening_ptt" ? "idle" : current), ctx);
						return null;
					},
					assistantStart: async ({ responseId }, ctx) => {
						const cleanId = stripControl(responseId, 64) || `resp-${randomUUID().slice(0, 12)}`;
						await activeResponseId.update(() => cleanId, ctx);
						await voiceState.update(() => "speaking", ctx);
						return null;
					},
					finishPlayback: async ({ responseId }, ctx) => {
						const cleanId = stripControl(responseId, 64);
						if (!cleanId) return null;
						let matched = false;
						await activeResponseId.update((current) => {
							if (current === cleanId) {
								matched = true;
								return "";
							}
							return current;
						}, ctx);
						if (matched) {
							await voiceState.update((current) => (current === "speaking" ? "idle" : current), ctx);
						}
						return null;
					},
					interrupt: async (_args, ctx) => {
						let cancelled = "";
						await activeResponseId.update((current) => {
							cancelled = current;
							return "";
						}, ctx);
						await voiceState.update(() => "interrupted", ctx);
						await lastAudit.update(
							(current) => ({
								...current,
								action: "interrupt",
								outcome: "interrupted",
								authority: "read_only_draft",
								reason: cancelled ? `Interrupted active response ${cancelled}.` : "Playback interrupted.",
							}),
							ctx,
						);
						return null;
					},
					submitTranscript: async ({ text }, ctx) => {
						let curState: VoiceSessionState = "idle";
						let curPreset: VoicePresetId = "conversational";
						let curResponseId = "";
						let curModel = DEFAULT_VOICE_PROVIDER.model;

						await voiceState.update((current) => {
							curState = current;
							return current;
						}, ctx);
						await preset.update((current) => {
							curPreset = current;
							return current;
						}, ctx);
						await activeResponseId.update((current) => {
							curResponseId = current;
							return current;
						}, ctx);
						await provider.update((current) => {
							curModel = current.model;
							return current;
						}, ctx);

						const reduced = reduceVoiceTranscript(curState, curPreset, curResponseId, text);
						await voiceState.update(() => reduced.nextState, ctx);
						if (reduced.kind === "barge_in") {
							await activeResponseId.update(() => "", ctx);
						}
						if (reduced.kind === "barge_in" || reduced.kind === "accepted") {
							await turns.update(
								(current) => [
									...appendVoiceTurn(current, {
										id: `user-${randomUUID().slice(0, 12)}`,
										role: "user",
										text: reduced.text,
										authority: "read_only_draft",
										requestedModel: curModel,
										reportedModel: "",
										modelMismatch: false,
									}),
								],
								ctx,
							);
						}
						await lastAudit.update(
							() => ({
								action: "submitTranscript",
								outcome: reduced.kind,
								authority: "read_only_draft",
								requestedModel: curModel,
								reportedModel: "",
								modelMismatch: false,
								reason: reduced.reason.slice(0, 240),
							}),
							ctx,
						);
						return {
							accepted: reduced.kind === "accepted" || reduced.kind === "barge_in",
							kind: reduced.kind,
							text: reduced.text,
							reason: reduced.reason.slice(0, 240),
						};
					},
					requestLeadReply: async ({ text }, ctx) => {
						let curProvider: GemmaProviderConfig = DEFAULT_VOICE_PROVIDER;
						let curTurns: readonly VoiceTurnEntry[] = [];
						await provider.update((current) => {
							curProvider = {
								preset: current.preset,
								baseUrl: current.baseUrl,
								model: current.model,
								transport: current.transport,
								realtimeWsUrl: current.realtimeWsUrl,
							};
							return current;
						}, ctx);
						await turns.update((current) => {
							curTurns = current.map((entry) => ({
								id: entry.id,
								role: entry.role,
								text: entry.text,
								authority: entry.authority,
								requestedModel: entry.requestedModel,
								reportedModel: entry.reportedModel,
								modelMismatch: entry.modelMismatch,
							}));
							return current;
						}, ctx);

						const urlCheck = validateProviderBaseUrl(curProvider.baseUrl);
						if (!urlCheck.ok) {
							return {
								ok: false,
								reply: "",
								requestedModel: curProvider.model,
								reportedModel: "",
								error: urlCheck.reason.slice(0, 240),
							};
						}

						const cleanText = stripControl(text, 400);
						const endpoint = `${urlCheck.url}/chat/completions`;
						const history =
							curTurns.length > 0 && curTurns.at(-1)?.role === "user" && curTurns.at(-1)?.text === cleanText
								? curTurns.slice(0, -1)
								: curTurns;
						const payload = buildGemmaLeadRequest(curProvider, history, cleanText);
						try {
							const response = await fetchImpl(endpoint, {
								method: "POST",
								headers: { "content-type": "application/json" },
								body: JSON.stringify(payload),
								redirect: "error",
								signal: AbortSignal.timeout(LEAD_REQUEST_TIMEOUT_MS),
							});
							if (!response.ok) {
								return {
									ok: false,
									reply: "",
									requestedModel: curProvider.model,
									reportedModel: "",
									error: `Gemma endpoint returned HTTP ${String(response.status)}.`,
								};
							}
							const data = (await readBoundedJson(response)) as {
								model?: unknown;
								choices?: { message?: { content?: unknown } }[];
							};
							const rawContent =
								typeof data.choices?.[0]?.message?.content === "string" ? data.choices[0].message.content : "";
							const reply = formatSpokenReply(rawContent);
							const reportedModel = typeof data.model === "string" ? stripControl(data.model, 128) : "";
							if (!reply) {
								return {
									ok: false,
									reply: "",
									requestedModel: curProvider.model,
									reportedModel,
									error: "Gemma endpoint returned an empty reply.",
								};
							}
							return {
								ok: true,
								reply,
								requestedModel: curProvider.model,
								reportedModel,
								error: "",
							};
						} catch {
							return {
								ok: false,
								reply: "",
								requestedModel: curProvider.model,
								reportedModel: "",
								error: `Could not reach ${endpoint}. Ensure the local Gemma server is running.`,
							};
						}
					},
					recordLeadReply: async ({ text, requestedModel, reportedModel }, ctx) => {
						const cleanReq = stripControl(requestedModel, 128);
						const cleanRep = stripControl(reportedModel, 128);
						const mismatch = detectModelMismatch(cleanReq, cleanRep);
						const cleanText = stripControl(text, 400);
						await turns.update(
							(current) => [
								...appendVoiceTurn(current, {
									id: `assistant-${randomUUID().slice(0, 12)}`,
									role: "assistant",
									text: cleanText,
									authority: "assistant_reply",
									requestedModel: cleanReq,
									reportedModel: cleanRep,
									modelMismatch: mismatch,
								}),
							],
							ctx,
						);
						await lastAudit.update(
							() => ({
								action: "recordLeadReply",
								outcome: mismatch ? "model_mismatch" : "recorded",
								authority: "assistant_reply",
								requestedModel: cleanReq,
								reportedModel: cleanRep,
								modelMismatch: mismatch,
								reason: mismatch
									? `Model mismatch: requested ${cleanReq}, reported ${cleanRep}.`
									: `Lead reply recorded from ${cleanRep || cleanReq}.`,
							}),
							ctx,
						);
						return null;
					},
				};
			},
		});
	});
}

export default createVoiceServer();
