// Transport-agnostic local walkie-talkie PTT and full-duplex barge-in voice state machine.

export type VoiceTurnTakingPreset = "conversational" | "patient" | "no-interrupt";
export type VoiceSessionState = "idle" | "listening_ptt" | "speaking" | "ducked_barge_in" | "interrupted";

export interface VoiceTurnTakingConfig {
	readonly vadSilenceMs: number;
	readonly endpointWaitMs: number;
	readonly bargeInMinWords: number;
	readonly backchannelAllowlist: readonly string[];
	readonly interruptible: boolean;
}

export interface LocalVoiceCallbacks {
	readonly duck?: (gain: number, rampMs: number) => void;
	readonly flush?: () => void;
	readonly cancelServerResponse?: (responseId: string) => void;
}

export type VoiceTranscriptResult =
	| { readonly kind: "ignored_filler"; readonly state: VoiceSessionState }
	| { readonly kind: "ignored_backchannel"; readonly state: VoiceSessionState }
	| { readonly kind: "ignored_non_interruptible"; readonly state: VoiceSessionState }
	| { readonly kind: "barge_in"; readonly state: VoiceSessionState; readonly cancelledResponseId?: string }
	| { readonly kind: "accepted"; readonly state: VoiceSessionState; readonly text: string };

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

export const VOICE_PRESETS: Record<VoiceTurnTakingPreset, VoiceTurnTakingConfig> = {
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

function wordsOf(text: string): string[] {
	return text
		.toLowerCase()
		.replace(/[^a-z' -]/g, " ")
		.split(/\s+/)
		.filter(Boolean);
}

/** Returns true when a transcript is empty or consists only of filler tokens. */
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

/** Manages local walkie-talkie PTT, 2-stage duck/flush barge-in, and hard interrupts. */
export class LocalVoiceController {
	private state: VoiceSessionState = "idle";
	private preset: VoiceTurnTakingPreset;
	private activeResponseId: string | undefined;
	private lastTranscript = "";
	private readonly callbacks: LocalVoiceCallbacks;

	constructor(preset: VoiceTurnTakingPreset = "conversational", callbacks: LocalVoiceCallbacks = {}) {
		this.preset = preset;
		this.callbacks = callbacks;
	}

	/** Changes turn-taking sensitivity preset. */
	setPreset(preset: VoiceTurnTakingPreset): VoiceTurnTakingConfig {
		this.preset = preset;
		return VOICE_PRESETS[this.preset];
	}

	/** Marks the beginning of assistant playback for barge-in cancellation tracking. */
	assistantStart(responseId: string): VoiceSessionState {
		this.activeResponseId = responseId;
		this.state = "speaking";
		return this.state;
	}

	/** Presses walkie-talkie push-to-talk, immediately interrupting active playback. */
	pttDown(): VoiceSessionState {
		if (this.state === "speaking" || this.state === "ducked_barge_in") {
			this.interrupt();
		}
		this.state = "listening_ptt";
		return this.state;
	}

	/** Releases walkie-talkie push-to-talk and returns to idle. */
	pttUp(): VoiceSessionState {
		if (this.state === "listening_ptt") {
			this.state = "idle";
		}
		return this.state;
	}

	/** Immediately ducks, flushes playback, and cancels the active server response. */
	interrupt(): { readonly state: VoiceSessionState; readonly cancelledResponseId?: string } {
		const cancelledResponseId = this.activeResponseId;
		this.callbacks.duck?.(0, 20);
		this.callbacks.flush?.();
		if (cancelledResponseId) {
			this.callbacks.cancelServerResponse?.(cancelledResponseId);
		}
		this.activeResponseId = undefined;
		this.state = "interrupted";
		return { state: this.state, cancelledResponseId };
	}

	/** Processes a user transcript with filler, backchannel, and 2-stage barge-in rules. */
	onTranscript(text: string): VoiceTranscriptResult {
		const config = VOICE_PRESETS[this.preset];
		if (isFillerUtterance(text)) {
			return { kind: "ignored_filler", state: this.state };
		}
		const duringPlayback = this.state === "speaking" || this.state === "ducked_barge_in";
		if (duringPlayback && isBackchannelUtterance(text, config.backchannelAllowlist)) {
			return { kind: "ignored_backchannel", state: this.state };
		}
		if (duringPlayback) {
			if (!config.interruptible) {
				return { kind: "ignored_non_interruptible", state: this.state };
			}
			if (wordsOf(text).length < config.bargeInMinWords) {
				return { kind: "ignored_backchannel", state: this.state };
			}
			this.state = "ducked_barge_in";
			this.callbacks.duck?.(0.2, 80);
			const cancelledResponseId = this.activeResponseId;
			this.callbacks.flush?.();
			if (cancelledResponseId) {
				this.callbacks.cancelServerResponse?.(cancelledResponseId);
			}
			this.activeResponseId = undefined;
			this.lastTranscript = text.trim();
			this.state = "interrupted";
			return { kind: "barge_in", state: this.state, cancelledResponseId };
		}
		this.lastTranscript = text.trim();
		return { kind: "accepted", state: this.state, text: this.lastTranscript };
	}

	/** Returns a plain snapshot of current voice state. */
	snapshot(): {
		readonly state: VoiceSessionState;
		readonly preset: VoiceTurnTakingPreset;
		readonly activeResponseId: string | undefined;
		readonly lastTranscript: string;
	} {
		return {
			state: this.state,
			preset: this.preset,
			activeResponseId: this.activeResponseId,
			lastTranscript: this.lastTranscript,
		};
	}
}
