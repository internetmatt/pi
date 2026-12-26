// Work-safe pi coding-agent extension providing durable MCP 2.0 hub access,
// durable Gherkin/Maestro/Playwright scenarios, HITL-gated pipelines, and local barge-in voice.

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { DurableMcpClient } from "../../apps/roam/plugins/durable-factory/mcp-client.ts";
import {
	DurablePipelineState,
	discoverScenarios,
	groomScenario,
	type DurableScenario,
	type PipelineStage,
} from "../../apps/roam/plugins/durable-factory/scenarios.ts";
import { LocalVoiceController, type VoiceTurnTakingPreset } from "../../apps/roam/plugins/durable-factory/voice.ts";
import {
	MultiplayerRoomGuard,
	type PeerNetworkKind,
} from "../../apps/roam/plugins/durable-factory/multiplayer-secrets.ts";

const DEFAULT_HUB_URL = "http://127.0.0.1:8787";
const DEFAULT_VOICE_URL = "ws://127.0.0.1:8765/v1/realtime";

const DISCOVER_PARAMS = Type.Object({
	featureText: Type.String({ description: "Gherkin .feature text to discover into durable scenario IDs" }),
});

const GROOM_PARAMS = Type.Object({
	durableScenarioId: Type.String({ description: "Durable scenario ID returned by discovery" }),
	riskTier: Type.Optional(Type.Union([Type.Literal("low"), Type.Literal("medium"), Type.Literal("high")])),
	owner: Type.Optional(Type.String({ description: "Owner role for the scenario" })),
	acceptanceNotes: Type.Optional(Type.String({ description: "Grooming notes" })),
});

const PIPELINE_PARAMS = Type.Object({
	runId: Type.String({ description: "Pipeline run ID" }),
	targetRef: Type.String({ description: "Commit or revision identifier" }),
	stage: Type.Union([
		Type.Literal("build"),
		Type.Literal("test"),
		Type.Literal("deploy"),
		Type.Literal("runtime_verify"),
	]),
	spoken: Type.Optional(Type.Boolean({ description: "True if triggered from an untrusted spoken turn" })),
	approvedScopeRevision: Type.Optional(
		Type.String({ description: "Exact human-approved scopeRevision from /approve-stage (required for deploy and runtime_verify)" }),
	),
});

const VOICE_PARAMS = Type.Object({
	action: Type.Union([
		Type.Literal("ptt_down"),
		Type.Literal("ptt_up"),
		Type.Literal("interrupt"),
		Type.Literal("transcript"),
		Type.Literal("set_preset"),
		Type.Literal("status"),
	]),
	text: Type.Optional(Type.String({ description: "User transcript text" })),
	preset: Type.Optional(
		Type.Union([Type.Literal("conversational"), Type.Literal("patient"), Type.Literal("no-interrupt")]),
	),
});

export default function durableFactoryVoiceExtension(pi: ExtensionAPI) {
	const hubUrl = process.env.MCP_HUB_URL || DEFAULT_HUB_URL;
	const voiceUrl = process.env.VOICE_REALTIME_URL || DEFAULT_VOICE_URL;
	const client = new DurableMcpClient({
		baseUrl: hubUrl,
		sessionToken: process.env.MCP_SESSION_TOKEN,
	});
	const scenarios = new Map<string, DurableScenario>();
	const pipeline = new DurablePipelineState();
	const pendingApprovals = new Map<
		string,
		{ readonly runId: string; readonly targetRef: string; readonly stage: PipelineStage; readonly scopeRevision: string }
	>();
	const approvedRevisions = new Set<string>();
	const voice = new LocalVoiceController("conversational");
	const secretProvider = process.env.SECRET_PROVIDER === "vault" ? "vault" : "1password";
	const peerNetwork = (
		process.env.PEER_NETWORK === "tailscale" || process.env.PEER_NETWORK === "vpn"
			? process.env.PEER_NETWORK
			: "loopback"
	) as PeerNetworkKind;
	const room = new MultiplayerRoomGuard([peerNetwork], process.env.MCP_USER_ID || "operator");

	pi.registerTool({
		name: "durable_scenarios_discover",
		label: "Discover Durable Scenarios",
		description: "Parse Gherkin feature text and assign deterministic durable scenario IDs.",
		parameters: DISCOVER_PARAMS,
		async execute(_toolCallId, params) {
			const discovered = discoverScenarios(params.featureText);
			for (const s of discovered) {
				scenarios.set(s.durableScenarioId, s);
			}
			return {
				content: [{ type: "text", text: JSON.stringify(discovered, null, 2) }],
				details: { count: discovered.length },
			};
		},
	});

	pi.registerTool({
		name: "durable_scenarios_groom",
		label: "Groom Durable Scenario",
		description: "Update a discovered durable scenario's risk tier, owner, and notes.",
		parameters: GROOM_PARAMS,
		async execute(_toolCallId, params) {
			const current = scenarios.get(params.durableScenarioId);
			if (!current) {
				return {
					content: [{ type: "text", text: `Scenario not found: ${params.durableScenarioId}` }],
					details: { ok: false, groomRevision: undefined as number | undefined },
				};
			}
			const updated = groomScenario(current, {
				riskTier: params.riskTier,
				owner: params.owner,
				acceptanceNotes: params.acceptanceNotes,
			});
			scenarios.set(updated.durableScenarioId, updated);
			return {
				content: [{ type: "text", text: JSON.stringify(updated, null, 2) }],
				details: { ok: true, groomRevision: updated.groomRevision },
			};
		},
	});

	pi.registerTool({
		name: "durable_pipeline_stage",
		label: "Run Durable Pipeline Stage",
		description: "Advance build, test, deploy, or runtime_verify with HITL and spoken-authority gates.",
		parameters: PIPELINE_PARAMS,
		async execute(_toolCallId, params) {
			const stage = params.stage as PipelineStage;
			const suppliedRev = params.approvedScopeRevision?.trim() || "";
			const approvalKey = !params.spoken && suppliedRev ? `${params.runId}::${stage}::${suppliedRev}` : "";
			const humanConfirmed = approvalKey !== "" && approvedRevisions.has(approvalKey);
			const result = pipeline.runStage({
				runId: params.runId,
				targetRef: params.targetRef,
				stage,
				authority: params.spoken ? "spoken_untrusted" : "explicit_approved",
				approvedScopeRevision: humanConfirmed ? suppliedRev : undefined,
			});
			if (result.kind === "awaiting_approval") {
				pendingApprovals.set(result.scopeRevision, {
					runId: params.runId,
					targetRef: params.targetRef,
					stage,
					scopeRevision: result.scopeRevision,
				});
			} else if (result.kind === "completed" && humanConfirmed) {
				approvedRevisions.delete(approvalKey);
				pendingApprovals.delete(suppliedRev);
			}
			return {
				content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
				details: result,
			};
		},
	});

	pi.registerTool({
		name: "local_voice_control",
		label: "Local Voice Control",
		description: "Drive local walkie-talkie PTT, barge-in transcript processing, interrupt, or preset changes.",
		parameters: VOICE_PARAMS,
		async execute(_toolCallId, params) {
			let outcome: unknown;
			switch (params.action) {
				case "ptt_down":
					outcome = { state: voice.pttDown() };
					break;
				case "ptt_up":
					outcome = { state: voice.pttUp() };
					break;
				case "interrupt":
					outcome = voice.interrupt();
					break;
				case "transcript":
					outcome = voice.onTranscript(params.text ?? "");
					break;
				case "set_preset":
					outcome = voice.setPreset((params.preset ?? "conversational") as VoiceTurnTakingPreset);
					break;
				case "status":
					outcome = voice.snapshot();
					break;
			}
			return {
				content: [{ type: "text", text: JSON.stringify(outcome, null, 2) }],
				details: { action: params.action, voiceUrl },
			};
		},
	});

	pi.registerCommand("mcp-login", {
		description: "Start OAuth device-code login against MCP_HUB_URL",
		handler: async (_args, ctx) => {
			try {
				const started = await client.startDeviceLogin({
					principalKind: "agent",
					principalId: "pi-coding-agent",
					deviceId: process.env.MCP_DEVICE_ID || "pi-workstation",
					requestedTools: ["skills.*", "files.*", "state.*", "scenarios.*", "pipeline.*", "voice.*"],
					requestedResourcePrefixes: ["skills://", "scenarios://", "files://", "state://"],
				});
				ctx.ui.notify(`Open ${started.verificationUri} (code ${started.userCode})`, "info");
			} catch (err) {
				ctx.ui.notify(`MCP login failed: ${err instanceof Error ? err.message : String(err)}`, "warning");
			}
		},
	});

	pi.registerCommand("scenarios", {
		description: "List discovered durable scenarios",
		handler: async (_args, ctx) => {
			ctx.ui.notify(`Durable scenarios tracked: ${scenarios.size}`, "info");
		},
	});

	pi.registerCommand("groom", {
		description: "Show grooming summary for durable scenarios",
		handler: async (_args, ctx) => {
			const groomedCount = [...scenarios.values()].filter((s) => s.groomRevision > 0).length;
			ctx.ui.notify(`Groomed scenarios: ${groomedCount}/${scenarios.size}`, "info");
		},
	});

	pi.registerCommand("maestro", {
		description: "Show Maestro runner hint for UI scenario receipts",
		handler: async (_args, ctx) => {
			ctx.ui.notify("Use durable MCP scenarios.execute with maestroReport to record uiProofOnly receipts.", "info");
		},
	});

	pi.registerCommand("pipeline", {
		description: "Show durable pipeline gate policy",
		handler: async (_args, ctx) => {
			ctx.ui.notify("Stages: build -> test -> deploy (HITL) -> runtime_verify (HITL); spoken turns blocked.", "info");
		},
	});

	pi.registerCommand("voice", {
		description: "Show local realtime voice status",
		handler: async (_args, ctx) => {
			const snap = voice.snapshot();
			ctx.ui.notify(`Voice ${snap.state} (${snap.preset}) endpoint ${voiceUrl}`, "info");
		},
	});

	pi.registerCommand("ptt", {
		description: "Toggle walkie-talkie push-to-talk (down/up)",
		handler: async (args, ctx) => {
			const mode = args.trim().toLowerCase();
			const state = mode === "up" ? voice.pttUp() : voice.pttDown();
			ctx.ui.notify(`PTT state: ${state}`, "info");
		},
	});

	pi.registerCommand("barge-in", {
		description: "Trigger immediate local voice barge-in / interrupt",
		handler: async (_args, ctx) => {
			const res = voice.interrupt();
			ctx.ui.notify(`Interrupted playback (state=${res.state})`, "info");
		},
	});

	pi.registerCommand("approvals", {
		description: "Show pending stage approvals and approval gate rule for mutating actions",
		handler: async (_args, ctx) => {
			if (pendingApprovals.size === 0) {
				ctx.ui.notify("Deploy and runtime_verify require exact scopeRevision approval from a non-voice session.", "info");
				return;
			}
			const lines = [...pendingApprovals.values()].map(
				(entry) =>
					`${entry.stage} run=${entry.runId} ref=${entry.targetRef} revision=${entry.scopeRevision} -> /approve-stage ${entry.scopeRevision}`,
			);
			ctx.ui.notify(`Pending approvals:\n${lines.join("\n")}`, "info");
		},
	});

	pi.registerCommand("approve-stage", {
		description: "Approve a pending gated pipeline stage revision: /approve-stage <scopeRevision>",
		handler: async (args, ctx) => {
			const rev = args.trim();
			if (!rev) {
				ctx.ui.notify("Usage: /approve-stage <scopeRevision>", "warning");
				return;
			}
			const entry = pendingApprovals.get(rev);
			if (!entry) {
				ctx.ui.notify(`No pending approval found for scopeRevision: ${rev}`, "warning");
				return;
			}
			if (typeof ctx.ui.confirm === "function") {
				const ok = await ctx.ui.confirm(
					`Approve ${entry.stage}?`,
					`run=${entry.runId} ref=${entry.targetRef} revision=${entry.scopeRevision}`,
				);
				if (!ok) {
					ctx.ui.notify(`Approval cancelled for ${entry.scopeRevision}`, "info");
					return;
				}
			}
			approvedRevisions.add(`${entry.runId}::${entry.stage}::${entry.scopeRevision}`);
			ctx.ui.notify(`Approved ${entry.stage} (${entry.runId}) scopeRevision=${entry.scopeRevision}`, "info");
		},
	});

	pi.registerCommand("room", {
		description: "Show multiplayer room network policy",
		handler: async (_args, ctx) => {
			ctx.ui.notify(`Multiplayer room active (network=${peerNetwork}, independent verifier required)`, "info");
		},
	});

	pi.registerCommand("claim", {
		description: "Claim a durable room task lease: /claim <task-id>",
		handler: async (args, ctx) => {
			const taskId = args.trim();
			if (!taskId) {
				ctx.ui.notify("Usage: /claim <task-id>", "warning");
				return;
			}
			const result = room.claimTask(
				taskId,
				{
					network: peerNetwork,
					peerId: process.env.MCP_PEER_ID || "local-peer",
					userId: process.env.MCP_USER_ID || "operator",
					deviceId: process.env.MCP_DEVICE_ID || "pi-workstation",
				},
				300,
				Math.floor(Date.now() / 1000),
			);
			ctx.ui.notify(
				result.kind === "claimed" ? `Claimed ${taskId}` : `Claim denied: ${result.reason}`,
				result.kind === "claimed" ? "info" : "warning",
			);
		},
	});

	pi.registerCommand("secrets-status", {
		description: "Show configured secret provider mode (1Password or external vault; never prints values)",
		handler: async (_args, ctx) => {
			ctx.ui.notify(`Secret provider=${secretProvider} (role-split enforced, values never exposed to agents)`, "info");
		},
	});

	pi.on("session_start", (_event, ctx) => {
		ctx.ui.notify(`Durable Factory ready (hub=${hubUrl}, voice=${voiceUrl})`, "info");
	});
}
