// Pure unit tests for the durable-factory Pi Roam plugin modules (no browser or server needed).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DurableMcpClient } from "../mcp-client.ts";
import { assertSecretRoleAccess, MultiplayerRoomGuard, parseOnePasswordUri } from "../multiplayer-secrets.ts";
import { DurablePipelineState, discoverScenarios, groomScenario, normalizeExecutionReceipts } from "../scenarios.ts";
import { LocalVoiceController } from "../voice.ts";

describe("durable-factory plugin", () => {
	it("discovers, grooms, and normalizes Playwright and Maestro receipts with stable IDs", () => {
		const feature = [
			"Feature: Mobile Approval",
			"  Scenario: Operator approves request",
			"    When operator taps Approve",
			"    Then receipt is persisted",
		].join("\n");
		const first = discoverScenarios(feature);
		const second = discoverScenarios(feature);
		assert.equal(first.length, 1);
		assert.equal(first[0]?.durableScenarioId, second[0]?.durableScenarioId);
		assert.equal(first[0]?.durableScenarioId.startsWith("sc-"), true);

		const groomed = groomScenario(first[0]!, {
			runners: ["playwright", "maestro"],
			riskTier: "high",
			evidenceLevel: "fixture",
			owner: "qa-owner",
			acceptanceNotes: "Check both surfaces",
		});
		assert.equal(groomed.groomRevision, 1);
		assert.deepEqual(groomed.runners, ["playwright", "maestro"]);

		const receipts = normalizeExecutionReceipts({
			scenarioId: groomed.durableScenarioId,
			playwrightEvents: [{ action: "click", target: "Approve", status: "pass", durationMs: 25 }],
			maestroCommands: [{ command: "tapOn", target: "Approve", status: "COMPLETED", durationMs: 45 }],
		});
		assert.equal(receipts.length, 2);
		assert.deepEqual(
			receipts.map((r) => r.runner),
			["playwright", "maestro"],
		);
		assert.equal(
			receipts.every((r) => r.uiProofOnly && r.status === "passed"),
			true,
		);
	});

	it("checkpoints build stages, blocks spoken deploys, and requires exact scopeRevision approval", () => {
		const pipeline = new DurablePipelineState();
		const build1 = pipeline.runStage({
			runId: "run-1",
			targetRef: "rev-1",
			stage: "build",
			authority: "explicit_approved",
		});
		assert.equal(build1.kind, "completed");

		const buildReplay = pipeline.runStage({
			runId: "run-1",
			targetRef: "rev-1",
			stage: "build",
			authority: "explicit_approved",
		});
		assert.equal(buildReplay.kind, "completed");
		if (buildReplay.kind === "completed") {
			assert.equal(buildReplay.replayed, true);
		}

		const spokenDeploy = pipeline.runStage({
			runId: "run-1",
			targetRef: "rev-1",
			stage: "deploy",
			authority: "spoken_untrusted",
		});
		assert.equal(spokenDeploy.kind, "blocked_spoken_authority");

		const awaiting = pipeline.runStage({
			runId: "run-1",
			targetRef: "rev-1",
			stage: "deploy",
			authority: "explicit_approved",
		});
		assert.equal(awaiting.kind, "awaiting_approval");
		if (awaiting.kind !== "awaiting_approval") return;

		const deployed = pipeline.runStage({
			runId: "run-1",
			targetRef: "rev-1",
			stage: "deploy",
			authority: "explicit_approved",
			approvedScopeRevision: awaiting.scopeRevision,
		});
		assert.equal(deployed.kind, "completed");
	});

	it("handles local walkie-talkie PTT, backchannel ignore, and 2-stage barge-in", () => {
		const events: string[] = [];
		const voice = new LocalVoiceController("conversational", {
			duck: (gain, rampMs) => events.push(`duck:${gain}:${rampMs}`),
			flush: () => events.push("flush"),
			cancelServerResponse: (id) => events.push(`cancel:${id}`),
		});
		voice.assistantStart("resp-7");
		assert.equal(voice.onTranscript("yeah").kind, "ignored_backchannel");
		assert.equal(voice.onTranscript("um").kind, "ignored_filler");

		const barge = voice.onTranscript("stop check maestro");
		assert.equal(barge.kind, "barge_in");
		assert.deepEqual(events, ["duck:0.2:80", "flush", "cancel:resp-7"]);

		assert.equal(voice.pttDown(), "listening_ptt");
		assert.equal(voice.pttUp(), "idle");
	});

	it("issues device-code login and JSON-RPC 2.0 tool calls via DurableMcpClient", async () => {
		const calls: Array<{ url: string; method: string; auth?: string }> = [];
		const client = new DurableMcpClient({
			baseUrl: "http://127.0.0.1:8787",
			sessionToken: "tok-123",
			fetchImpl: async (url, init) => {
				calls.push({ url, method: init?.method ?? "GET", auth: init?.headers?.authorization });
				return {
					ok: true,
					status: 200,
					async json() {
						if (url.endsWith("/oauth/device/code")) {
							return {
								deviceCode: "dev-code",
								userCode: "ABCD-1234",
								verificationUri: "http://127.0.0.1:8787/auth/device?code=ABCD-1234",
								expiresAtEpochSeconds: 9999,
							};
						}
						return { jsonrpc: "2.0", id: 1, result: { ok: true } };
					},
				};
			},
		});

		const login = await client.startDeviceLogin({
			principalKind: "agent",
			principalId: "pi-roam",
			deviceId: "work-laptop",
			requestedTools: ["scenarios.*"],
			requestedResourcePrefixes: ["scenarios://"],
		});
		assert.equal(login.userCode, "ABCD-1234");
		await client.callTool("scenarios.list", {});
		assert.equal(calls.length, 2);
		assert.equal(calls[1]?.auth, "Bearer tok-123");
	});

	it("enforces 1Password/vault secret role split and Tailscale/VPN multiplayer room guards", () => {
		assert.deepEqual(parseOnePasswordUri("op://Work/Mcp/API_KEY"), {
			vault: "Work",
			item: "Mcp",
			field: "API_KEY",
		});
		assert.throws(() => assertSecretRoleAccess("consumer-read", "read", "identities"), /secret_role_denied/);
		assert.throws(() => assertSecretRoleAccess("identity-writer", "read", "identities"), /secret_role_denied/);

		const guard = new MultiplayerRoomGuard(["tailscale", "vpn"], "owner-a");
		guard.addMember("dev-b", "contributor");
		guard.addMember("rev-c", "reviewer");

		const deniedNet = guard.claimTask(
			"t-1",
			{ network: "loopback", peerId: "p-1", userId: "dev-b", deviceId: "d-1" },
			60,
			100,
		);
		assert.equal(deniedNet.kind, "denied");

		const claimed = guard.claimTask(
			"t-1",
			{ network: "tailscale", peerId: "p-1", userId: "dev-b", deviceId: "d-1" },
			60,
			100,
		);
		assert.equal(claimed.kind, "claimed");

		const selfApprove = guard.approveProposal("prop-1", "owner-a", {
			network: "tailscale",
			peerId: "p-0",
			userId: "owner-a",
			deviceId: "d-0",
		});
		assert.equal(selfApprove.kind, "denied");

		const peerApprove = guard.approveProposal("prop-1", "owner-a", {
			network: "vpn",
			peerId: "p-2",
			userId: "rev-c",
			deviceId: "d-2",
		});
		assert.equal(peerApprove.kind, "approved");
	});
});
