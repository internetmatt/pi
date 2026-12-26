// Voice contract (`internetmatt.voice`): app token, console kind, typed methods, and ticks.
// Data only: shared by server, web, and tests.

import { arr, bool, editor, method, obj, oneOf, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";

/** Schema for turn-taking sensitivity presets. */
export const VoicePresetSchema = oneOf("conversational", "patient", "no-interrupt");

/** Schema for walkie-talkie and barge-in session states. */
export const VoiceStateSchema = oneOf("idle", "listening_ptt", "speaking", "ducked_barge_in", "interrupted");

/** Schema for voice transports. */
export const VoiceTransportSchema = oneOf("webspeech", "realtime-ws");

/** Schema for local Gemma provider presets. */
export const GemmaProviderPresetSchema = oneOf("magnitude", "mlx", "gateway");

/** Schema for voice turn roles. */
export const VoiceTurnRoleSchema = oneOf("user", "assistant");

/** Schema for voice turn authority tags. */
export const VoiceAuthoritySchema = oneOf("read_only_draft", "assistant_reply");

/** Schema for local Gemma provider settings (no credentials stored). */
export const GemmaProviderSchema = obj({
	preset: GemmaProviderPresetSchema,
	baseUrl: str({ max: 256 }),
	model: str({ max: 128 }),
	transport: VoiceTransportSchema,
	realtimeWsUrl: str({ max: 256 }),
});

/** Schema for one persisted voice turn entry. */
export const VoiceTurnEntrySchema = obj({
	id: str({ max: 64 }),
	role: VoiceTurnRoleSchema,
	text: str({ max: 400 }),
	authority: VoiceAuthoritySchema,
	requestedModel: str({ max: 128 }),
	reportedModel: str({ max: 128 }),
	modelMismatch: bool(),
});

/** Schema for the latest spoken-authority and model-provenance audit record. */
export const VoiceAuditSchema = obj({
	action: str({ max: 48 }),
	outcome: str({ max: 48 }),
	authority: str({ max: 32 }),
	requestedModel: str({ max: 128 }),
	reportedModel: str({ max: 128 }),
	modelMismatch: bool(),
	reason: str({ max: 240 }),
});

/** Schema for `submitTranscript` reduction results returned to the UI. */
export const SubmitTranscriptResultSchema = obj({
	accepted: bool(),
	kind: oneOf("ignored_filler", "ignored_backchannel", "ignored_non_interruptible", "barge_in", "accepted"),
	text: str({ max: 400 }),
	reason: str({ max: 240 }),
});

/** Schema for server-side `requestLeadReply` results (avoids browser CSP/CORS failures). */
export const LeadReplyResultSchema = obj({
	ok: bool(),
	reply: str({ max: 400 }),
	requestedModel: str({ max: 128 }),
	reportedModel: str({ max: 128 }),
	error: str({ max: 240 }),
});

/** Global Voice app (`internetmatt.voice.app`). */
export const VoiceApp = voicePlugin.app("app");

/** Console view (`internetmatt.voice.console`). */
export const VoiceConsoleView = voicePlugin.view("console");

/** A Voice Lead console holding PTT state, provider config, turn log, and provenance audit. */
export const VoiceConsoleKind = voicePlugin.thing("console", {
	version: 1,
	seed: { name: "Voice Lead", input: {} },
	make: { atLeast: editor },
	state: {
		voiceState: VoiceStateSchema,
		preset: VoicePresetSchema,
		provider: GemmaProviderSchema,
		activeResponseId: str(),
		turns: arr(VoiceTurnEntrySchema),
		lastAudit: VoiceAuditSchema,
	},
	methods: {
		/** Switch the turn-taking preset (`conversational`, `patient`, or `no-interrupt`). */
		setPreset: method(obj({ preset: VoicePresetSchema })),
		/** Save local Gemma provider configuration (HTTPS/WSS enforced off-loopback). */
		setProvider: method(
			obj({
				preset: GemmaProviderPresetSchema,
				baseUrl: str({ max: 256 }),
				model: str({ max: 128 }),
				transport: VoiceTransportSchema,
				realtimeWsUrl: str({ max: 256 }),
			}),
		),
		/** Start walkie-talkie push-to-talk (interrupts active playback). */
		pttDown: method(obj({})),
		/** Release walkie-talkie push-to-talk. */
		pttUp: method(obj({})),
		/** Record the start of assistant speech playback for barge-in tracking. */
		assistantStart: method(obj({ responseId: str({ max: 64 }) })),
		/** Clear active speech playback when the given response finishes speaking. */
		finishPlayback: method(obj({ responseId: str({ max: 64 }) })),
		/** Immediately interrupt active speech playback and clear the response ID. */
		interrupt: method(obj({})),
		/** Submit a spoken transcript under filler/backchannel/barge-in and read-only-draft rules. */
		submitTranscript: method(obj({ text: str({ max: 400 }) }), SubmitTranscriptResultSchema),
		/** Request a lead reply server-side from the configured local Gemma provider. */
		requestLeadReply: method(obj({ text: str({ max: 400 }) }), LeadReplyResultSchema),
		/** Record a Gemma lead reply with requested/reported model provenance. */
		recordLeadReply: method(
			obj({
				text: str({ max: 400 }),
				requestedModel: str({ max: 128 }),
				reportedModel: str({ max: 128 }),
			}),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["voiceState", "preset", "provider", "activeResponseId", "turns", "lastAudit"],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: [
				"read",
				"setPreset",
				"setProvider",
				"pttDown",
				"pttUp",
				"assistantStart",
				"finishPlayback",
				"interrupt",
				"submitTranscript",
				"requestLeadReply",
				"recordLeadReply",
			],
			atLeast: participant,
		},
	},
});
