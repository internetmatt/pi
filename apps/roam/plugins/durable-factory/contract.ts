// Contract for the durable-factory built-in Pi Roam plugin Thing.

import { bool, editor, method, obj, oneOf, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { durableFactoryPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Toggleable capability keys on the Durable Factory settings Thing. */
export const DurableFactorySwitchKey = oneOf(
	"localSwarmEnabled",
	"piDurableEnabled",
	"mcpHubEnabled",
	"voiceBargeInEnabled",
	"scenariosEnabled",
	"channelApprovalsEnabled",
);

/** View identifier for the Durable Factory settings page. */
export const DurableFactoryView = durableFactoryPlugin.view("config");

/** Global Settings Thing holding switches for Durable Factory, Local Swarm, and Channel Approvals. */
export const DurableFactoryConfigKind = durableFactoryPlugin.thing("config", {
	version: 1,
	seed: { name: "Durable Factory", input: {} },
	make: { atLeast: editor },
	state: {
		localSwarmEnabled: bool(),
		piDurableEnabled: bool(),
		mcpHubEnabled: bool(),
		voiceBargeInEnabled: bool(),
		scenariosEnabled: bool(),
		channelApprovalsEnabled: bool(),
		mcpHubUrl: str(),
	},
	methods: {
		/** Flip a single Durable Factory switch on or off. */
		setSwitch: method(obj({ key: DurableFactorySwitchKey, enabled: bool() })),
		/** Save the optional MCP 2.0 Hub URL (empty string clears it). */
		setMcpHubUrl: method(obj({ url: str({ max: 256 }) })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"localSwarmEnabled",
				"piDurableEnabled",
				"mcpHubEnabled",
				"voiceBargeInEnabled",
				"scenariosEnabled",
				"channelApprovalsEnabled",
				"mcpHubUrl",
			],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: ["read", "setSwitch", "setMcpHubUrl"],
			atLeast: participant,
		},
	},
});
