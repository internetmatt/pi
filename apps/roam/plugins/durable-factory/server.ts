// Server facet for the durable-factory built-in Pi Roam plugin.

import { bool, defineFacet, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DurableFactoryConfigKind } from "./contract.ts";
import { durableFactoryPlugin } from "./plugin.ts";

const LocalSwarmEnabled = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "local-swarm-enabled", {
	version: 1,
	schema: bool(),
	empty: true,
});

const PiDurableEnabled = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "pi-durable-enabled", {
	version: 1,
	schema: bool(),
	empty: true,
});

const McpHubEnabled = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "mcp-hub-enabled", {
	version: 1,
	schema: bool(),
	empty: true,
});

const VoiceBargeInEnabled = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "voice-barge-in-enabled", {
	version: 1,
	schema: bool(),
	empty: true,
});

const ScenariosEnabled = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "scenarios-enabled", {
	version: 1,
	schema: bool(),
	empty: true,
});

const ChannelApprovalsEnabled = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "channel-approvals-enabled", {
	version: 1,
	schema: bool(),
	empty: true,
});

const McpHubUrl = durableFactoryPlugin.thingValue(DurableFactoryConfigKind, "mcp-hub-url", {
	version: 1,
	schema: str(),
	empty: "",
});

export default defineFacet((host) => {
	thingServer(host, DurableFactoryConfigKind, {
		values: [
			LocalSwarmEnabled,
			PiDurableEnabled,
			McpHubEnabled,
			VoiceBargeInEnabled,
			ScenariosEnabled,
			ChannelApprovalsEnabled,
			McpHubUrl,
		],
		implement: ({ thing, self }) => {
			const localSwarmEnabled = LocalSwarmEnabled.at(self, thing);
			const piDurableEnabled = PiDurableEnabled.at(self, thing);
			const mcpHubEnabled = McpHubEnabled.at(self, thing);
			const voiceBargeInEnabled = VoiceBargeInEnabled.at(self, thing);
			const scenariosEnabled = ScenariosEnabled.at(self, thing);
			const channelApprovalsEnabled = ChannelApprovalsEnabled.at(self, thing);
			const mcpHubUrl = McpHubUrl.at(self, thing);

			const switchValues = {
				localSwarmEnabled,
				piDurableEnabled,
				mcpHubEnabled,
				voiceBargeInEnabled,
				scenariosEnabled,
				channelApprovalsEnabled,
			} as const;

			return {
				localSwarmEnabled: () => localSwarmEnabled.value,
				piDurableEnabled: () => piDurableEnabled.value,
				mcpHubEnabled: () => mcpHubEnabled.value,
				voiceBargeInEnabled: () => voiceBargeInEnabled.value,
				scenariosEnabled: () => scenariosEnabled.value,
				channelApprovalsEnabled: () => channelApprovalsEnabled.value,
				mcpHubUrl: () => mcpHubUrl.value,
				setSwitch: async ({ key, enabled }, ctx) => {
					await switchValues[key].update(() => enabled, ctx);
					return null;
				},
				setMcpHubUrl: async ({ url }, ctx) => {
					await mcpHubUrl.update(() => url.trim(), ctx);
					return null;
				},
			};
		},
	});
});
