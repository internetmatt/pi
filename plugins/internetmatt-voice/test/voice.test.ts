// Unit tests for pure Voice Lead state machine, URL safety, and Gemma provenance logic.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildGemmaLeadRequest,
	DEFAULT_GEMMA_PROVIDERS,
	detectModelMismatch,
	isBackchannelUtterance,
	isFillerUtterance,
	reduceVoiceTranscript,
	validateProviderBaseUrl,
	validateRealtimeWsUrl,
} from "../voice.ts";

describe("voice domain", () => {
	it("filters fillers and backchannels and enforces barge-in rules", () => {
		assert.equal(isFillerUtterance("um uh"), true);
		assert.equal(isFillerUtterance("check the build status"), false);
		assert.equal(isBackchannelUtterance("mm-hm"), true);
		assert.equal(isBackchannelUtterance("stop and check logs"), false);

		const filler = reduceVoiceTranscript("speaking", "conversational", "r1", "uh");
		assert.equal(filler.kind, "ignored_filler");
		assert.equal(filler.nextState, "speaking");

		const backchannel = reduceVoiceTranscript("speaking", "conversational", "r1", "yeah");
		assert.equal(backchannel.kind, "ignored_backchannel");
		assert.equal(backchannel.nextState, "speaking");

		const bargeIn = reduceVoiceTranscript("speaking", "conversational", "r1", "hold on check tests");
		assert.equal(bargeIn.kind, "barge_in");
		assert.equal(bargeIn.nextState, "interrupted");
		assert.equal(bargeIn.cancelledResponseId, "r1");

		const blocked = reduceVoiceTranscript("speaking", "no-interrupt", "r1", "hold on check tests");
		assert.equal(blocked.kind, "ignored_non_interruptible");
		assert.equal(blocked.nextState, "speaking");
	});

	it("enforces HTTPS/WSS off loopback and rejects embedded credentials", () => {
		assert.equal(validateProviderBaseUrl("http://127.0.0.1:11434/v1").ok, true);
		assert.equal(validateProviderBaseUrl("http://remote.example.com/v1").ok, false);
		assert.equal(validateProviderBaseUrl("https://remote.example.com/v1").ok, true);
		assert.equal(validateProviderBaseUrl("https://user:pass@remote.example.com/v1").ok, false);

		assert.equal(validateRealtimeWsUrl("").ok, true);
		assert.equal(validateRealtimeWsUrl("ws://127.0.0.1:8790/v1/realtime").ok, true);
		assert.equal(validateRealtimeWsUrl("ws://voice.example.com/v1/realtime").ok, false);
		assert.equal(validateRealtimeWsUrl("wss://voice.example.com/v1/realtime").ok, true);
	});

	it("builds Gemma lead requests and detects model mismatch", () => {
		const req = buildGemmaLeadRequest(DEFAULT_GEMMA_PROVIDERS.magnitude, [], "Summarize the test run");
		assert.equal(req.model, "gemma-3-12b-it");
		assert.equal(req.reasoning_effort, "none");
		assert.equal(req.messages[0]?.role, "system");
		assert.match(req.messages[0]?.content ?? "", /read-only drafts/i);
		assert.equal(req.messages[1]?.content, "Summarize the test run");

		assert.equal(detectModelMismatch("gemma-3-12b-it", "gemma-3-12b-it"), false);
		assert.equal(detectModelMismatch("gemma-3-12b-it", "other-model"), true);
	});

	it("keeps the neutral loopback gateway preset defaults", () => {
		assert.equal(DEFAULT_GEMMA_PROVIDERS.gateway.baseUrl, "http://127.0.0.1:8000/v1");
		assert.equal(DEFAULT_GEMMA_PROVIDERS.gateway.realtimeWsUrl, "ws://127.0.0.1:8790/v1/realtime");
	});
});
