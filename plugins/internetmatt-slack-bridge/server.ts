// Server facet for `internetmatt.slack-bridge`: persists channel bindings,
// OpenShell egress approvals, and the last consent audit decision.

import { arr, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { decideEgressApproval, enqueueEgressApproval, upsertChannelBinding } from "./bridge.ts";
import { BridgeAuditSchema, ChannelBindingSchema, EgressApprovalSchema, SlackBridgeKind } from "./contract.ts";
import { slackBridgePlugin } from "./plugin.ts";

const Channels = slackBridgePlugin.thingValue(SlackBridgeKind, "channels", {
	version: 1,
	schema: arr(ChannelBindingSchema),
	empty: [],
});

const Approvals = slackBridgePlugin.thingValue(SlackBridgeKind, "approvals", {
	version: 1,
	schema: arr(EgressApprovalSchema),
	empty: [],
});

const LastAudit = slackBridgePlugin.thingValue(SlackBridgeKind, "last-audit", {
	version: 1,
	schema: BridgeAuditSchema,
	empty: {
		requestId: "none",
		action: "none",
		inputKind: "typed",
		allowed: true,
		reason: "No egress approval decisions evaluated yet.",
	},
});

export default defineFacet((host) => {
	thingServer(host, SlackBridgeKind, {
		values: [Channels, Approvals, LastAudit],
		implement: ({ thing, self }) => {
			const channels = Channels.at(self, thing);
			const approvals = Approvals.at(self, thing);
			const lastAudit = LastAudit.at(self, thing);

			return {
				channels: () => channels.value,
				approvals: () => approvals.value,
				lastAudit: () => lastAudit.value,
				bindChannel: async (input, ctx) => {
					await channels.update((current) => [...upsertChannelBinding(current, input)], ctx);
					return null;
				},
				enqueueApproval: async (input, ctx) => {
					await approvals.update((current) => [...enqueueEgressApproval(current, input)], ctx);
					return null;
				},
				decideApproval: async (input, ctx) => {
					let allowed = false;
					let reason = "Approval decision was not evaluated.";
					await approvals.update((current) => {
						const result = decideEgressApproval(current, input);
						allowed = result.allowed;
						reason = result.reason.slice(0, 240);
						return [...result.approvals];
					}, ctx);
					await lastAudit.update(
						() => ({
							requestId: input.id,
							action: input.decision,
							inputKind: input.inputKind,
							allowed,
							reason,
						}),
						ctx,
					);
					return null;
				},
			};
		},
	});
});
