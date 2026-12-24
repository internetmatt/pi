// Unit tests for the pure Slack Bridge & OpenShell egress approval domain logic.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildApprovalBlockKit,
	decideEgressApproval,
	enqueueEgressApproval,
	isValidSlackChannelId,
	isValidTargetHost,
	upsertChannelBinding,
} from "../bridge.ts";

describe("slack-bridge domain", () => {
	it("validates Slack channel IDs and deduplicates bindings", () => {
		assert.equal(isValidSlackChannelId("C0123ABCD"), true);
		assert.equal(isValidSlackChannelId("G0987WXYZ"), true);
		assert.equal(isValidSlackChannelId("not-a-channel"), false);

		const first = upsertChannelBinding([], {
			id: "ops-gate",
			channelId: "c0123abcd",
			label: "Ops Approvals",
			domain: "ops",
			mode: "approval-gate",
		});
		assert.equal(first.length, 1);
		assert.equal(first[0]?.channelId, "C0123ABCD");

		assert.throws(() =>
			upsertChannelBinding(first, {
				id: "bad",
				channelId: "INVALID",
				label: "Bad",
				domain: "channels",
				mode: "observe",
			}),
		);
	});

	it("validates OpenShell egress targets and builds deterministic Block Kit payloads", () => {
		assert.equal(isValidTargetHost("api.example.com"), true);
		assert.equal(isValidTargetHost("https://api.example.com/path"), false);
		assert.equal(isValidTargetHost("user@api.example.com"), false);

		const queue = enqueueEgressApproval([], {
			id: "req-1",
			sandboxId: "sandbox-alpha",
			targetHost: "API.EXAMPLE.COM",
			port: 443,
			reason: "Blocked outbound HTTPS",
			policyChunk: "allow api.example.com:443",
		});
		assert.equal(queue.length, 1);
		assert.equal(queue[0]?.targetHost, "api.example.com");
		assert.equal(queue[0]?.status, "pending");

		const payload = buildApprovalBlockKit(queue[0]!);
		assert.match(payload.text, /req-1/);
		assert.equal(payload.blocks.length, 4);
		const actions = payload.blocks[3] as { type: string; elements: { action_id: string; value: string }[] };
		assert.equal(actions.type, "actions");
		assert.equal(actions.elements[0]?.action_id, "approve_egress");
		assert.equal(actions.elements[0]?.value, "req-1");
		assert.equal(actions.elements[1]?.action_id, "deny_egress");
	});

	it("enforces fail-closed click confirmation on egress approvals", () => {
		const queue = enqueueEgressApproval([], {
			id: "req-2",
			sandboxId: "sandbox-beta",
			targetHost: "registry.example.org",
			port: 443,
			reason: "Package install blocked",
			policyChunk: "allow registry.example.org:443",
		});

		const spoken = decideEgressApproval(queue, {
			id: "req-2",
			decision: "approved",
			inputKind: "spoken",
			decidedBy: "voice",
			note: "approve it",
		});
		assert.equal(spoken.allowed, false);
		assert.equal(spoken.approvals[0]?.status, "pending");

		const typed = decideEgressApproval(queue, {
			id: "req-2",
			decision: "approved",
			inputKind: "typed",
			decidedBy: "chat",
			note: "approve",
		});
		assert.equal(typed.allowed, false);
		assert.equal(typed.approvals[0]?.status, "pending");

		const clicked = decideEgressApproval(queue, {
			id: "req-2",
			decision: "approved",
			inputKind: "click",
			decidedBy: "operator",
			note: "Confirmed via Block Kit button",
		});
		assert.equal(clicked.allowed, true);
		assert.equal(clicked.approvals[0]?.status, "approved");

		const typedDeny = decideEgressApproval(queue, {
			id: "req-2",
			decision: "denied",
			inputKind: "typed",
			decidedBy: "operator",
			note: "Deny from chat",
		});
		assert.equal(typedDeny.allowed, true);
		assert.equal(typedDeny.approvals[0]?.status, "denied");
	});
});
