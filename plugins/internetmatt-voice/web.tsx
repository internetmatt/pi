// Web facet for `internetmatt.voice`: registers the Voice global app and Voice Lead console
// with walkie-talkie PTT, Web Speech STT/TTS, barge-in interrupt, and local Gemma provider controls.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	AutoAwesomeIcon,
	appView,
	BoltIcon,
	ChatBubbleIcon,
	ErrorLine,
	LockIcon,
	SettingsIcon,
	StopCircleIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { VoiceApp, VoiceConsoleKind, VoiceConsoleView } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	DEFAULT_GEMMA_PROVIDERS,
	DEFAULT_VOICE_PROVIDER,
	formatSpokenReply,
	GEMMA_PROVIDER_PRESETS,
	type GemmaProviderPreset,
	VOICE_PRESET_IDS,
	type VoiceTransport,
} from "./voice.ts";

interface SpeechRecognitionLike {
	lang: string;
	interimResults: boolean;
	maxAlternatives: number;
	onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
	onerror: ((event: { error: string }) => void) | null;
	onend: (() => void) | null;
	start: () => void;
	stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
	const win = globalThis as unknown as {
		SpeechRecognition?: SpeechRecognitionCtor;
		webkitSpeechRecognition?: SpeechRecognitionCtor;
	};
	return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function makeResponseId(): string {
	const uuid = globalThis.crypto?.randomUUID?.();
	if (uuid) return `resp-${uuid.slice(0, 12)}`;
	return `resp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function speakText(text: string, onDone: () => void): boolean {
	const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
	if (!synth) return false;
	let settled = false;
	const finish = () => {
		if (settled) return;
		settled = true;
		onDone();
	};
	synth.cancel();
	const utterance = new SpeechSynthesisUtterance(formatSpokenReply(text));
	utterance.onend = finish;
	utterance.onerror = finish;
	synth.speak(utterance);
	return true;
}

function cancelSpeech(): void {
	const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
	synth?.cancel();
}

export default defineFacet((_host, self) => {
	appView(self, { id: VoiceApp, title: messages.message("app"), icon: ChatBubbleIcon, component: VoiceAppView });
	thingPage(self, VoiceConsoleKind, {
		title: messages.message("kindTitle"),
		icon: ChatBubbleIcon,
		views: [
			{
				id: VoiceConsoleView,
				title: messages.message("view"),
				area: "main",
				component: VoiceConsoleScreen,
				read: ["voiceState", "preset", "provider", "activeResponseId", "turns", "lastAudit"],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

/** Standalone global Voice app overview inside Pi Roam. */
function VoiceAppView(_props: AppProps) {
	const { t } = useMessages(messages);
	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<ChatBubbleIcon />
				<Text data-voice-app-title>{t("app")}</Text>
			</Stack>
			<Text>
				Default local Gemma lead: {DEFAULT_VOICE_PROVIDER.model} ({DEFAULT_VOICE_PROVIDER.baseUrl})
			</Text>
			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>{t("consentRule")}</Text>
			</Stack>
		</Stack>
	);
}

/** Shared Voice Lead Console backed by live Chord state. */
function VoiceConsoleScreen({
	held,
}: ThingViewProps<
	typeof VoiceConsoleKind,
	["voiceState", "preset", "provider", "activeResponseId", "turns", "lastAudit"]
>) {
	const { voiceState, preset, provider, activeResponseId, turns, lastAudit } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const { t } = useMessages(messages);

	const [draft, setDraft] = useState("");
	const [ttsEnabled, setTtsEnabled] = useState(true);
	const [listening, setListening] = useState(false);
	const [statusNote, setStatusNote] = useState("");
	const [providerPreset, setProviderPreset] = useState<GemmaProviderPreset>(provider.preset);
	const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
	const [model, setModel] = useState(provider.model);
	const [transport, setTransport] = useState<VoiceTransport>(provider.transport);
	const [realtimeWsUrl, setRealtimeWsUrl] = useState(provider.realtimeWsUrl);
	const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

	function startWebSpeech(): void {
		const Ctor = getSpeechRecognitionCtor();
		if (!Ctor) {
			setStatusNote("Web Speech recognition is unavailable in this browser; type a draft or use Realtime WS.");
			return;
		}
		cancelSpeech();
		const rec = new Ctor();
		rec.lang = "en-US";
		rec.interimResults = false;
		rec.maxAlternatives = 1;
		rec.onresult = (event) => {
			const spoken = event.results[0]?.[0]?.transcript ?? "";
			if (spoken) setDraft(spoken);
		};
		rec.onerror = (event) => {
			setStatusNote(`Speech recognition error: ${event.error}`);
			setListening(false);
		};
		rec.onend = () => {
			setListening(false);
			recognitionRef.current = null;
		};
		recognitionRef.current = rec;
		setListening(true);
		setStatusNote("Listening via Web Speech...");
		if (manage) {
			void action.run((ctx) => manage.pttDown({}, ctx));
		}
		rec.start();
	}

	function stopWebSpeech(): void {
		recognitionRef.current?.stop();
		recognitionRef.current = null;
		setListening(false);
		if (manage) {
			void action.run((ctx) => manage.pttUp({}, ctx));
		}
	}

	async function sendToGemmaLead(): Promise<void> {
		if (!manage) return;
		const clean = draft.trim();
		if (!clean) return;
		setDraft("");
		const submitted = await action.run((ctx) => manage.submitTranscript({ text: clean }, ctx));
		if (!submitted || !submitted.accepted) {
			if (submitted?.reason) setStatusNote(submitted.reason);
			return;
		}

		setStatusNote(`Contacting ${provider.model}...`);
		const lead = await action.run((ctx) => manage.requestLeadReply({ text: clean }, ctx));
		if (!lead) {
			setStatusNote("Voice lead request failed.");
			return;
		}
		if (!lead.ok) {
			setStatusNote(lead.error || "Gemma endpoint returned an error.");
			return;
		}
		const reply = formatSpokenReply(lead.reply);
		const respId = makeResponseId();
		await action.run((ctx) =>
			manage.recordLeadReply(
				{
					text: reply,
					requestedModel: lead.requestedModel,
					reportedModel: lead.reportedModel,
				},
				ctx,
			),
		);
		if (ttsEnabled) {
			await action.run((ctx) => manage.assistantStart({ responseId: respId }, ctx));
			const queued = speakText(reply, () => {
				void action.run((ctx) => manage.finishPlayback({ responseId: respId }, ctx));
			});
			if (!queued) {
				await action.run((ctx) => manage.finishPlayback({ responseId: respId }, ctx));
			}
		}
		setStatusNote("");
	}

	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<ChatBubbleIcon />
				<Text>
					{t("kindTitle")} [{voiceState}]{activeResponseId ? ` (${activeResponseId})` : ""}
				</Text>
			</Stack>

			<Stack gap="small">
				<Text>{t("presetsHeading")}</Text>
				<Stack direction="row" gap="small">
					{VOICE_PRESET_IDS.map((id) => (
						<Button
							key={id}
							hierarchy={id === preset ? "primary" : "secondary"}
							onClick={() => manage && void action.run((ctx) => manage.setPreset({ preset: id }, ctx))}
						>
							{id}
						</Button>
					))}
				</Stack>
			</Stack>

			<Stack gap="small">
				<Text>{t("controlsHeading")}</Text>
				<Stack direction="row" gap="small">
					{manage && (
						<>
							<Button hierarchy="primary" onClick={() => void action.run((ctx) => manage.pttDown({}, ctx))}>
								<BoltIcon />
								{t("pttHold")}
							</Button>
							<Button hierarchy="secondary" onClick={() => void action.run((ctx) => manage.pttUp({}, ctx))}>
								{t("pttRelease")}
							</Button>
							<Button hierarchy="secondary" onClick={() => (listening ? stopWebSpeech() : startWebSpeech())}>
								{listening ? t("stopListening") : t("listenWebSpeech")}
							</Button>
							<Button
								hierarchy="secondary"
								onClick={() => {
									cancelSpeech();
									void action.run((ctx) => manage.interrupt({}, ctx));
								}}
							>
								<StopCircleIcon />
								{t("interruptButton")}
							</Button>
						</>
					)}
					<Button hierarchy="secondary" onClick={() => setTtsEnabled((v) => !v)}>
						{ttsEnabled ? t("ttsOn") : t("ttsOff")}
					</Button>
				</Stack>
				{manage && (
					<Stack direction="row" gap="small">
						<Input
							aria-label={t("transcriptPlaceholder")}
							placeholder={t("transcriptPlaceholder")}
							value={draft}
							onChange={(event) => setDraft(event.target.value)}
						/>
						<Button hierarchy="primary" onClick={() => void sendToGemmaLead()}>
							<AutoAwesomeIcon />
							{t("sendToLead")}
						</Button>
					</Stack>
				)}
				{statusNote && <Text>{statusNote}</Text>}
			</Stack>

			<Stack gap="small">
				<Stack direction="row" gap="small">
					<SettingsIcon />
					<Text>{t("providerHeading")}</Text>
				</Stack>
				<Stack direction="row" gap="small">
					{GEMMA_PROVIDER_PRESETS.map((id) => (
						<Button
							key={id}
							hierarchy={id === providerPreset ? "primary" : "secondary"}
							onClick={() => {
								const defaults = DEFAULT_GEMMA_PROVIDERS[id];
								setProviderPreset(defaults.preset);
								setBaseUrl(defaults.baseUrl);
								setModel(defaults.model);
								setTransport(defaults.transport);
								setRealtimeWsUrl(defaults.realtimeWsUrl);
							}}
						>
							{id}
						</Button>
					))}
				</Stack>
				{manage && (
					<Stack gap="small">
						<Input
							aria-label={t("baseUrlPlaceholder")}
							placeholder={t("baseUrlPlaceholder")}
							value={baseUrl}
							onChange={(event) => setBaseUrl(event.target.value)}
						/>
						<Input
							aria-label={t("modelPlaceholder")}
							placeholder={t("modelPlaceholder")}
							value={model}
							onChange={(event) => setModel(event.target.value)}
						/>
						<Input
							aria-label={t("realtimeWsPlaceholder")}
							placeholder={t("realtimeWsPlaceholder")}
							value={realtimeWsUrl}
							onChange={(event) => setRealtimeWsUrl(event.target.value)}
						/>
						<Button
							hierarchy="secondary"
							onClick={() =>
								void action.run((ctx) =>
									manage.setProvider(
										{ preset: providerPreset, baseUrl, model, transport, realtimeWsUrl },
										ctx,
									),
								)
							}
						>
							{t("saveProvider")}
						</Button>
					</Stack>
				)}
				<Text>
					Active: {provider.preset} / {provider.model} ({provider.baseUrl}, {provider.transport})
				</Text>
			</Stack>

			<Stack gap="small">
				<Text>{t("turnsHeading")}</Text>
				{turns.length === 0 ? (
					<Text>{t("emptyTurns")}</Text>
				) : (
					turns.map((turn) => (
						<Text key={turn.id}>
							[{turn.role} / {turn.authority}] {turn.text}
							{turn.modelMismatch ? ` (mismatch: ${turn.requestedModel} != ${turn.reportedModel})` : ""}
						</Text>
					))
				)}
			</Stack>

			<Stack gap="small">
				<Stack direction="row" gap="small">
					<LockIcon />
					<Text>{t("auditHeading")}</Text>
				</Stack>
				<Text>{t("consentRule")}</Text>
				<Text>
					{lastAudit.action} [{lastAudit.outcome}]: {lastAudit.reason}
				</Text>
			</Stack>

			{action.error && <ErrorLine text={action.error} />}
		</Stack>
	);
}
