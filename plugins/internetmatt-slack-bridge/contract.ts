// Slack Bridge contract (`internetmatt.slack-bridge`): app token, board kind, typed methods, and ticks.
// Data only: shared by server, web, and tests.

import { arr, bool, editor, method, num, obj, oneOf, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { slackBridgePlugin } from "./plugin.ts";

/** Schema for supported workflow domains. */
export const BridgeDomainSchema = oneOf("coding", "channels", "ops");

/** Schema for Slack channel bridge modes. */
export const ChannelModeSchema = oneOf("observe", "code-channel", "approval-gate");

/** Schema for egress approval statuses. */
export const ApprovalStatusSchema = oneOf("pending", "approved", "denied");

/** Schema for input channels evaluated by the fail-closed consent gate. */
export const ApprovalInputKindSchema = oneOf("typed", "spoken", "click");

/** Schema for approval decisions. */
export const ApprovalDecisionSchema = oneOf("approved", "denied");

/** Schema for a bound Slack channel. */
export const ChannelBindingSchema = obj({
	id: str({ max: 64 }),
	channelId: str({ max: 32 }),
	label: str({ max: 64 }),
	domain: BridgeDomainSchema,
	mode: ChannelModeSchema,
});

/** Schema for a queued OpenShell network-egress approval request. */
export const EgressApprovalSchema = obj({
	id: str({ max: 64 }),
	sandboxId: str({ max: 64 }),
	targetHost: str({ max: 253 }),
	port: num(),
	reason: str({ max: 200 }),
	policyChunk: str({ max: 400 }),
	status: ApprovalStatusSchema,
	decidedBy: str({ max: 64 }),
	decisionNote: str({ max: 200 }),
});

/** Schema for the most recent bridge consent audit entry. */
export const BridgeAuditSchema = obj({
	requestId: str({ max: 64 }),
	action: str({ max: 32 }),
	inputKind: ApprovalInputKindSchema,
	allowed: bool(),
	reason: str({ max: 240 }),
});

/** Global Slack Bridge app (`internetmatt.slack-bridge.app`). */
export const SlackBridgeApp = slackBridgePlugin.app("app");

/** Board view (`internetmatt.slack-bridge.bridge`). */
export const SlackBridgeView = slackBridgePlugin.view("bridge");

/** A Slack Bridge board holding channel bindings, OpenShell egress approvals, and the last consent audit. */
export const SlackBridgeKind = slackBridgePlugin.thing("bridge", {
	version: 1,
	seed: { name: "Slack Bridge", input: {} },
	make: { atLeast: editor },
	state: {
		channels: arr(ChannelBindingSchema),
		approvals: arr(EgressApprovalSchema),
		lastAudit: BridgeAuditSchema,
	},
	methods: {
		/** Bind or update a Slack Code or approval-gate channel. */
		bindChannel: method(
			obj({
				id: str({ max: 64 }),
				channelId: str({ max: 32 }),
				label: str({ max: 64 }),
				domain: BridgeDomainSchema,
				mode: ChannelModeSchema,
			}),
		),
		/** Enqueue a pending OpenShell egress approval request. */
		enqueueApproval: method(
			obj({
				id: str({ max: 64 }),
				sandboxId: str({ max: 64 }),
				targetHost: str({ max: 253 }),
				port: num(),
				reason: str({ max: 200 }),
				policyChunk: str({ max: 400 }),
			}),
		),
		/** Attempt to approve or deny a queued egress request under fail-closed consent rules. */
		decideApproval: method(
			obj({
				id: str({ max: 64 }),
				decision: ApprovalDecisionSchema,
				inputKind: ApprovalInputKindSchema,
				decidedBy: str({ max: 64 }),
				note: str({ max: 200 }),
			}),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["channels", "approvals", "lastAudit"],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: ["read", "bindChannel", "enqueueApproval", "decideApproval"],
			atLeast: participant,
		},
	},
});
