// Durable Gherkin discovery, grooming, Maestro/Playwright receipt normalization,
// and HITL-gated build/test/deploy/runtime_verify pipeline state.

import { createHash } from "node:crypto";

export type StepRunnerKind = "replay" | "playwright" | "maestro" | "api";
export type EvidenceLevel = "local" | "fixture" | "emulator" | "real-cluster" | "live-model";
export type PipelineStage = "build" | "test" | "deploy" | "runtime_verify";
export type PipelineAuthority = "spoken_untrusted" | "explicit_approved";

export interface DurableScenario {
	readonly durableScenarioId: string;
	readonly feature: string;
	readonly name: string;
	readonly steps: readonly string[];
	readonly contentSha256: string;
	readonly groomRevision: number;
	readonly runners: readonly StepRunnerKind[];
	readonly riskTier: "low" | "medium" | "high";
	readonly evidenceLevel: EvidenceLevel;
	readonly owner: string;
	readonly acceptanceNotes: string;
}

export interface PlaywrightEventInput {
	readonly action: string;
	readonly target: string;
	readonly status: "pass" | "fail";
	readonly durationMs: number;
}

export interface MaestroCommandInput {
	readonly command: string;
	readonly target: string;
	readonly status: "COMPLETED" | "FAILED";
	readonly durationMs: number;
}

export interface NormalizedExecutionReceipt {
	readonly scenarioId: string;
	readonly runner: "playwright" | "maestro";
	readonly action: string;
	readonly target: string;
	readonly status: "passed" | "failed";
	readonly durationMs: number;
	readonly uiProofOnly: true;
	readonly digest: string;
}

export type PipelineStageResult =
	| {
			readonly kind: "completed";
			readonly runId: string;
			readonly stage: PipelineStage;
			readonly replayed: boolean;
			readonly digest: string;
	  }
	| {
			readonly kind: "awaiting_approval";
			readonly runId: string;
			readonly stage: PipelineStage;
			readonly scopeRevision: string;
	  }
	| {
			readonly kind: "blocked_spoken_authority";
			readonly runId: string;
			readonly stage: PipelineStage;
			readonly reason: string;
	  };

function sha256Short(input: string, length: number): string {
	return createHash("sha256").update(input, "utf8").digest("hex").slice(0, length);
}

/** Computes a stable durable identifier from feature and scenario names. */
export function computeDurableScenarioId(feature: string, name: string): string {
	return `sc-${sha256Short(`${feature.trim()}::${name.trim()}`, 12)}`;
}

/** Parses Gherkin feature text into deterministic durable scenario records. */
export function discoverScenarios(featureText: string): DurableScenario[] {
	const lines = featureText.split(/\r?\n/);
	let featureName = "Unnamed Feature";
	let currentName: string | undefined;
	let currentSteps: string[] = [];
	const results: DurableScenario[] = [];

	const flush = () => {
		if (!currentName) return;
		const durableScenarioId = computeDurableScenarioId(featureName, currentName);
		const contentSha256 = sha256Short(`${featureName}\n${currentName}\n${currentSteps.join("\n")}`, 64);
		results.push({
			durableScenarioId,
			feature: featureName,
			name: currentName,
			steps: currentSteps,
			contentSha256,
			groomRevision: 0,
			runners: ["api"],
			riskTier: "low",
			evidenceLevel: "fixture",
			owner: "unassigned",
			acceptanceNotes: "",
		});
		currentName = undefined;
		currentSteps = [];
	};

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#") || line.startsWith("@")) continue;
		if (line.startsWith("Feature:")) {
			flush();
			featureName = line.slice("Feature:".length).trim();
			continue;
		}
		if (line.startsWith("Scenario:")) {
			flush();
			currentName = line.slice("Scenario:".length).trim();
			continue;
		}
		if (currentName && /^(Given|When|Then|And|But)\s+/.test(line)) {
			currentSteps.push(line);
		}
	}
	flush();
	return results;
}

/** Updates a discovered scenario with grooming metadata and bumps groomRevision. */
export function groomScenario(
	scenario: DurableScenario,
	update: {
		readonly runners?: readonly StepRunnerKind[];
		readonly riskTier?: "low" | "medium" | "high";
		readonly evidenceLevel?: EvidenceLevel;
		readonly owner?: string;
		readonly acceptanceNotes?: string;
	},
): DurableScenario {
	return {
		...scenario,
		groomRevision: scenario.groomRevision + 1,
		runners: update.runners ? [...new Set(update.runners)] : scenario.runners,
		riskTier: update.riskTier ?? scenario.riskTier,
		evidenceLevel: update.evidenceLevel ?? scenario.evidenceLevel,
		owner: update.owner ?? scenario.owner,
		acceptanceNotes: update.acceptanceNotes ?? scenario.acceptanceNotes,
	};
}

/** Normalizes Playwright and Maestro UI outputs into uniform uiProofOnly receipts. */
export function normalizeExecutionReceipts(input: {
	readonly scenarioId: string;
	readonly playwrightEvents?: readonly PlaywrightEventInput[];
	readonly maestroCommands?: readonly MaestroCommandInput[];
}): NormalizedExecutionReceipt[] {
	const receipts: NormalizedExecutionReceipt[] = [];
	for (const [index, ev] of (input.playwrightEvents ?? []).entries()) {
		receipts.push({
			scenarioId: input.scenarioId,
			runner: "playwright",
			action: ev.action,
			target: ev.target,
			status: ev.status === "pass" ? "passed" : "failed",
			durationMs: ev.durationMs,
			uiProofOnly: true,
			digest: sha256Short(`pw:${input.scenarioId}:${index}:${ev.action}:${ev.target}:${ev.status}`, 16),
		});
	}
	for (const [index, cmd] of (input.maestroCommands ?? []).entries()) {
		receipts.push({
			scenarioId: input.scenarioId,
			runner: "maestro",
			action: cmd.command,
			target: cmd.target,
			status: cmd.status === "COMPLETED" ? "passed" : "failed",
			durationMs: cmd.durationMs,
			uiProofOnly: true,
			digest: sha256Short(`maestro:${input.scenarioId}:${index}:${cmd.command}:${cmd.target}:${cmd.status}`, 16),
		});
	}
	return receipts;
}

/** Tracks idempotent pipeline stage checkpoints and enforces approval gates for deploy and runtime_verify. */
export class DurablePipelineState {
	private readonly completed = new Map<string, string>();

	private key(runId: string, stage: PipelineStage): string {
		return `${runId}::${stage}`;
	}

	runStage(input: {
		readonly runId: string;
		readonly targetRef: string;
		readonly stage: PipelineStage;
		readonly authority: PipelineAuthority;
		readonly approvedScopeRevision?: string;
	}): PipelineStageResult {
		const k = this.key(input.runId, input.stage);
		const priorDigest = this.completed.get(k);
		if (priorDigest) {
			return {
				kind: "completed",
				runId: input.runId,
				stage: input.stage,
				replayed: true,
				digest: priorDigest,
			};
		}

		const gated = input.stage === "deploy" || input.stage === "runtime_verify";
		if (gated) {
			if (input.authority === "spoken_untrusted") {
				return {
					kind: "blocked_spoken_authority",
					runId: input.runId,
					stage: input.stage,
					reason: `spoken_authority_blocked:pipeline.${input.stage}`,
				};
			}
			const scopeRevision = sha256Short(`pipeline.${input.stage}:${input.runId}:${input.targetRef}`, 24);
			if (input.approvedScopeRevision !== scopeRevision) {
				return {
					kind: "awaiting_approval",
					runId: input.runId,
					stage: input.stage,
					scopeRevision,
				};
			}
		}

		const digest = sha256Short(`${input.runId}:${input.targetRef}:${input.stage}`, 16);
		this.completed.set(k, digest);
		return {
			kind: "completed",
			runId: input.runId,
			stage: input.stage,
			replayed: false,
			digest,
		};
	}
}
