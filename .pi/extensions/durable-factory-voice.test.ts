// Unit tests for `.pi/extensions/durable-factory-voice.ts` human approval flow.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import durableFactoryVoiceExtension from "./durable-factory-voice.ts";

type RegisteredTool = {
	name: string;
	execute: (id: string, params: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }>;
};

type RegisteredCommand = {
	handler: (
		args: string,
		ctx: {
			ui: {
				notify: (msg: string, level?: string) => void;
				confirm?: (title: string, body: string) => Promise<boolean>;
			};
		},
	) => Promise<void>;
};

function setup(confirmResult = true) {
	const tools = new Map<string, RegisteredTool>();
	const commands = new Map<string, RegisteredCommand>();
	const notices: string[] = [];
	const api = {
		registerTool: (def: RegisteredTool) => tools.set(def.name, def),
		registerCommand: (name: string, def: RegisteredCommand) => commands.set(name, def),
		on: () => {},
	};
	durableFactoryVoiceExtension(api as never);
	const ctx = {
		ui: {
			notify: (msg: string) => notices.push(msg),
			confirm: async () => confirmResult,
		},
	};
	return { tools, commands, notices, ctx };
}

describe("durable-factory-voice extension approvals", () => {
	it("blocks spoken authority even with a revision, rejects unapproved LLM retries, and completes after /approve-stage", async () => {
		const { tools, commands, notices, ctx } = setup(true);
		const runStage = tools.get("durable_pipeline_stage")!;

		// Initial non-spoken gated request returns awaiting_approval with exact scopeRevision.
		const first = await runStage.execute("c1", {
			runId: "run-1",
			targetRef: "abc123",
			stage: "deploy",
		});
		assert.equal(first.details.kind, "awaiting_approval");
		const rev = String(first.details.scopeRevision);
		assert.ok(rev.length > 0);

		// Spoken call stays strictly blocked even when supplying scopeRevision.
		const spoken = await runStage.execute("c2", {
			runId: "run-1",
			targetRef: "abc123",
			stage: "deploy",
			spoken: true,
			approvedScopeRevision: rev,
		});
		assert.equal(spoken.details.kind, "blocked_spoken_authority");

		// Agent retry passing raw scopeRevision without human /approve-stage is still awaiting_approval.
		const selfApprove = await runStage.execute("c3", {
			runId: "run-1",
			targetRef: "abc123",
			stage: "deploy",
			approvedScopeRevision: rev,
		});
		assert.equal(selfApprove.details.kind, "awaiting_approval");

		// /approvals lists the pending revision.
		await commands.get("approvals")!.handler("", ctx);
		assert.ok(notices.some((line) => line.includes(rev) && line.includes("/approve-stage")));

		// Human runs /approve-stage <scopeRevision>, then retry completes.
		await commands.get("approve-stage")!.handler(rev, ctx);
		const completed = await runStage.execute("c4", {
			runId: "run-1",
			targetRef: "abc123",
			stage: "deploy",
			approvedScopeRevision: rev,
		});
		assert.equal(completed.details.kind, "completed");
		assert.equal(completed.details.replayed, false);
	});
});
