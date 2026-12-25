// English messages for the durable-factory built-in Pi Roam plugin.

import { durableFactoryPlugin } from "./plugin.ts";

/** Translatable UI strings for `pi.durable-factory`. */
export const messages = durableFactoryPlugin.messages({
	en: {
		kindTitle: "Durable Factory",
		view: "Controls",
		tickRead: "Read",
		tickManage: "Manage",
		heading: "Durable Factory & Local Voice",
		description: "Toggle Local Swarm, Pi Durable, MCP 2.0 Hub, voice barge-in, scenarios, and Channel Approvals.",
		localSwarm: "Local Swarm",
		piDurable: "Pi Durable Workflows",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "Walkie-Talkie Voice",
		scenarios: "Gherkin / Maestro / Playwright Scenarios",
		channelApprovals: "Channel Approvals",
		enabled: "On",
		disabled: "Off",
		mcpUrlLabel: "MCP 2.0 Hub URL",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp or loopback http://",
		saveMcpUrl: "Save URL",
		consentNotice:
			"Spoken turns cannot mutate state or approve destructive actions; explicit click confirmation is required.",
	},
});
