// Pure domain logic for `internetmatt.voice`:
// - Walkie-talkie PTT, filler/backchannel filters, and barge-in state machine
// - Local Gemma provider presets (Magnitude / MLX first, optional gateway override)
// - Fail-closed URL validation (HTTPS/WSS required off-loopback, no credentials)
// - Spoken authority tagging (`read_only_draft`) and model provenance mismatch checks

export const VOICE_PRESET_IDS = ["conversational", "patient", "no-interrupt"] as const;
export type VoicePresetId = (typeof VOICE_PRESET_IDS)[number];

export const VOICE_SESSION_STATES = ["idle", "listening_ptt", "speaking", "ducked_barge_in", "interrupted"] as const;
export type VoiceSessionState = (typeof VOICE_SESSION_STATES)[number];

export const VOICE_TRANSPORTS = ["webspeech", "realtime-ws"] as const;
export type VoiceTransport = (typeof VOICE_TRANSPORTS)[number];

export const GEMMA_PROVIDER_PRESETS = ["magnitude", "mlx", "gateway"] as const;
export type GemmaProviderPreset = (typeof GEMMA_PROVIDER_PRESETS)[number];

export const MAX_VOICE_TURNS = 40;
const MAX_SPOKEN_REPLY_CHARS = 280;

export interface VoiceTurnTakingConfig {
	readonly vadSilenceMs: number;
	readonly endpointWaitMs: number;
	readonly bargeInMinWords: number;
	readonly backchannelAllowlist: readonly string[];
	readonly interruptible: boolean;
}

export type GemmaProviderConfig = {
	readonly preset: GemmaProviderPreset;
	readonly baseUrl: string;
	readonly model: string;
	readonly transport: VoiceTransport;
	readonly realtimeWsUrl: string;
};

export interface VoiceTurnEntry {
	readonly id: string;
	readonly role: "user" | "assistant";
	readonly text: string;
	readonly authority: "read_only_draft" | "assistant_reply";
	readonly requestedModel: string;
	readonly reportedModel: string;
	readonly modelMismatch: boolean;
}

export interface VoiceTranscriptReduction {
	readonly kind: "ignored_filler" | "ignored_backchannel" | "ignored_non_interruptible" | "barge_in" | "accepted";
	readonly nextState: VoiceSessionState;
	readonly cancelledResponseId: string;
	readonly text: string;
	readonly reason: string;
}

const DEFAULT_BACKCHANNELS: readonly string[] = [
	"yeah",
	"yep",
	"uh-huh",
	"mm-hm",
	"mhm",
	"ok",
	"okay",
	"right",
	"got it",
];

const FILLER_WORDS = new Set([
	"um",
	"umm",
	"uh",
	"uhh",
	"uhm",
	"erm",
	"er",
	"ah",
	"oh",
	"eh",
	"hm",
	"hmm",
	"mm",
	"mhm",
	"huh",
	"uh-huh",
	"wait",
	"so",
	"and",
	"like",
	"okay",
	"ok",
	"you",
	"bye",
	"thank",
	"thanks",
]);

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export const VOICE_PRESETS: Readonly<Record<VoicePresetId, VoiceTurnTakingConfig>> = {
	conversational: {
		vadSilenceMs: 200,
		endpointWaitMs: 700,
		bargeInMinWords: 2,
		backchannelAllowlist: DEFAULT_BACKCHANNELS,
		interruptible: true,
	},
	patient: {
		vadSilenceMs: 350,
		endpointWaitMs: 1400,
		bargeInMinWords: 3,
		backchannelAllowlist: DEFAULT_BACKCHANNELS,
		interruptible: true,
	},
	"no-interrupt": {
		vadSilenceMs: 300,
		endpointWaitMs: 900,
		bargeInMinWords: 99,
		backchannelAllowlist: DEFAULT_BACKCHANNELS,
		interruptible: false,
	},
};

export const DEFAULT_GEMMA_PROVIDERS: Readonly<Record<GemmaProviderPreset, GemmaProviderConfig>> = {
	magnitude: {
		preset: "magnitude",
		baseUrl: "http://127.0.0.1:11434/v1",
		model: "gemma-3-12b-it",
		transport: "webspeech",
		realtimeWsUrl: "",
	},
	mlx: {
		preset: "mlx",
		baseUrl: "http://127.0.0.1:8080/v1",
		model: "mlx-community/gemma-3-12b-it-4bit",
		transport: "webspeech",
		realtimeWsUrl: "",
	},
	gateway: {
		preset: "gateway",
		baseUrl: "http://127.0.0.1:8000/v1",
		model: "gemma-3-12b-it",
		transport: "realtime-ws",
		realtimeWsUrl: "ws://127.0.0.1:8790/v1/realtime",
	},
};

export const DEFAULT_VOICE_PROVIDER: GemmaProviderConfig = DEFAULT_GEMMA_PROVIDERS.magnitude;

/** Strip ASCII control characters using char codes (avoids control-character regex lint errors). */
export function stripControl(value: string, max: number): string {
	let out = "";
	let lastWasSpace = false;
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) {
			if (!lastWasSpace) {
				out += " ";
				lastWasSpace = true;
			}
		} else {
			out += value[i];
			lastWasSpace = false;
		}
	}
	return out.trim().slice(0, max);
}

function wordsOf(text: string): string[] {
	return text
		.toLowerCase()
		.replace(/[^a-z' -]/g, " ")
		.split(/\s+/)
		.filter(Boolean);
}

/** True when a hostname points strictly at local loopback. */
export function isLoopbackHost(hostname: string): boolean {
	return LOOPBACK_HOSTS.has(hostname.trim().toLowerCase());
}

/** Validate an OpenAI-compatible provider base URL (HTTPS required off-loopback, no credentials). */
export function validateProviderBaseUrl(
	url: string,
): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly reason: string } {
	const trimmed = url.trim().replace(/\/+$/, "");
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return { ok: false, reason: "Provider base URL must be a valid http(s) URL." };
	}
	if (parsed.username || parsed.password) {
		return { ok: false, reason: "Provider base URL must not contain embedded credentials." };
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		return { ok: false, reason: "Provider base URL must use http:// or https://." };
	}
	if (parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) {
		return { ok: false, reason: "Non-loopback provider base URLs must use https://." };
	}
	return { ok: true, url: trimmed };
}

/** Validate an optional Realtime speech-to-speech WebSocket URL (WSS required off-loopback). */
export function validateRealtimeWsUrl(
	url: string,
): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly reason: string } {
	const trimmed = url.trim();
	if (trimmed.length === 0) return { ok: true, url: "" };
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return { ok: false, reason: "Realtime WS URL must be a valid ws(s) URL." };
	}
	if (parsed.username || parsed.password) {
		return { ok: false, reason: "Realtime WS URL must not contain embedded credentials." };
	}
	if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
		return { ok: false, reason: "Realtime WS URL must use ws:// or wss://." };
	}
	if (parsed.protocol === "ws:" && !isLoopbackHost(parsed.hostname)) {
		return { ok: false, reason: "Non-loopback Realtime WS URLs must use wss://." };
	}
	return { ok: true, url: trimmed };
}

/** Returns true when a transcript is empty or consists only of short filler tokens. */
export function isFillerUtterance(text: string): boolean {
	const words = wordsOf(text);
	if (words.length === 0) return true;
	if (words.length > 2) return false;
	return words.every((word) => FILLER_WORDS.has(word));
}

/** Returns true when a transcript matches an allowed short backchannel phrase. */
export function isBackchannelUtterance(text: string, allowlist: readonly string[] = DEFAULT_BACKCHANNELS): boolean {
	const normalized = wordsOf(text).join(" ");
	if (!normalized) return false;
	return allowlist.some((item) => wordsOf(item).join(" ") === normalized);
}

/** Reduce a user transcript through filler, backchannel, and barge-in rules. */
export function reduceVoiceTranscript(
	state: VoiceSessionState,
	preset: VoicePresetId,
	activeResponseId: string,
	rawText: string,
): VoiceTranscriptReduction {
	const text = stripControl(rawText, 400);
	const config = VOICE_PRESETS[preset];
	if (isFillerUtterance(text)) {
		return {
			kind: "ignored_filler",
			nextState: state,
			cancelledResponseId: "",
			text: "",
			reason: "Ignored empty or filler utterance.",
		};
	}
	const duringPlayback = state === "speaking" || state === "ducked_barge_in";
	if (duringPlayback && isBackchannelUtterance(text, config.backchannelAllowlist)) {
		return {
			kind: "ignored_backchannel",
			nextState: state,
			cancelledResponseId: "",
			text: "",
			reason: "Ignored short backchannel during playback.",
		};
	}
	if (duringPlayback) {
		if (!config.interruptible) {
			return {
				kind: "ignored_non_interruptible",
				nextState: state,
				cancelledResponseId: "",
				text: "",
				reason: "Preset no-interrupt ignores barge-in during playback.",
			};
		}
		if (wordsOf(text).length < config.bargeInMinWords) {
			return {
				kind: "ignored_backchannel",
				nextState: state,
				cancelledResponseId: "",
				text: "",
				reason: `Utterance shorter than barge-in minimum (${String(config.bargeInMinWords)} words).`,
			};
		}
		return {
			kind: "barge_in",
			nextState: "interrupted",
			cancelledResponseId: activeResponseId,
			text,
			reason: "Barge-in interrupted active playback; transcript queued as read-only draft.",
		};
	}
	return {
		kind: "accepted",
		nextState: state === "listening_ptt" ? "idle" : state,
		cancelledResponseId: "",
		text,
		reason: "Accepted spoken transcript as read-only draft.",
	};
}

/** Detect whether the model reported by an endpoint differs from the requested model. */
export function detectModelMismatch(requested: string, reported: string): boolean {
	const req = requested.trim();
	const rep = reported.trim();
	if (!req || !rep) return false;
	return req !== rep;
}

/** Build an OpenAI-compatible chat request for a local Gemma lead agent. */
export function buildGemmaLeadRequest(
	config: Pick<GemmaProviderConfig, "model">,
	turns: readonly Pick<VoiceTurnEntry, "role" | "text">[],
	userText: string,
): {
	readonly model: string;
	readonly reasoning_effort: "none";
	readonly messages: readonly { readonly role: "system" | "user" | "assistant"; readonly content: string }[];
} {
	const cleanUser = stripControl(userText, 400);
	const recent = turns.slice(-8).map((turn) => ({
		role: turn.role,
		content: stripControl(turn.text, 400),
	}));
	return {
		model: config.model.trim() || DEFAULT_VOICE_PROVIDER.model,
		reasoning_effort: "none",
		messages: [
			{
				role: "system",
				content:
					"You are a concise local Gemma voice lead agent. Reply in 1-2 short plain sentences suitable for speech synthesis. Spoken turns are read-only drafts and carry no authority to execute mutating or destructive actions without explicit click confirmation.",
			},
			...recent,
			{ role: "user", content: cleanUser },
		],
	};
}

/** Clamp a reply to concise spoken TTS length. */
export function formatSpokenReply(text: string): string {
	return stripControl(text, MAX_SPOKEN_REPLY_CHARS);
}

/** Append a voice turn entry and keep at most `MAX_VOICE_TURNS` entries. */
export function appendVoiceTurn(existing: readonly VoiceTurnEntry[], entry: VoiceTurnEntry): readonly VoiceTurnEntry[] {
	const fallbackId =
		globalThis.crypto?.randomUUID?.()?.slice(0, 12) ??
		`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const sanitized: VoiceTurnEntry = {
		...entry,
		id: stripControl(entry.id, 64) || `turn-${fallbackId}`,
		text: stripControl(entry.text, 400),
		requestedModel: stripControl(entry.requestedModel, 128),
		reportedModel: stripControl(entry.reportedModel, 128),
	};
	return [...existing, sanitized].slice(-MAX_VOICE_TURNS);
}
