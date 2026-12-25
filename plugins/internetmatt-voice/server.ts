// Server facet for `internetmatt.voice`: persists PTT state, turn-taking preset,
// local Gemma provider settings, turn history, and fail-closed spoken-authority audit.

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
	DEFAULT_VOICE_PROVIDER,
	detectModelMismatch,
	reduceVoiceTranscript,
	stripControl,
	type VoicePresetId,
	type VoiceSessionState,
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

export default defineFacet((host) => {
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
					const cleanId = stripControl(responseId, 64) || "resp-1";
					await activeResponseId.update(() => cleanId, ctx);
					await voiceState.update(() => "speaking", ctx);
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
									id: `user-${String(current.length + 1)}`,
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
					return null;
				},
				recordLeadReply: async ({ text, requestedModel, reportedModel }, ctx) => {
					const cleanReq = stripControl(requestedModel, 128);
					const cleanRep = stripControl(reportedModel, 128);
					const mismatch = detectModelMismatch(cleanReq, cleanRep);
					const cleanText = stripControl(text, 400);
					await turns.update(
						(current) => [
							...appendVoiceTurn(current, {
								id: `assistant-${String(current.length + 1)}`,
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
					await voiceState.update(() => "idle", ctx);
					await activeResponseId.update(() => "", ctx);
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
