// German catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "de",
	messages: {
		kindTitle: "Durable Factory",
		view: "Steuerung",
		tickRead: "Lesen",
		tickManage: "Verwalten",
		heading: "Durable Factory & Lokale Sprache",
		description:
			"Local Swarm, Pi Durable, MCP 2.0 Hub, Sprachunterbrechung, Szenarien und Kanal-Freigaben umschalten.",
		localSwarm: "Local Swarm",
		piDurable: "Pi-Durable-Workflows",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "Walkie-Talkie-Sprache",
		scenarios: "Gherkin- / Maestro- / Playwright-Szenarien",
		channelApprovals: "Kanal-Freigaben",
		enabled: "An",
		disabled: "Aus",
		mcpUrlLabel: "MCP 2.0 Hub-URL",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp oder Loopback http://",
		saveMcpUrl: "URL speichern",
		consentNotice:
			"Gesprochene Eingaben können keinen Zustand ändern oder destruktive Aktionen freigeben; ein expliziter Klick ist erforderlich.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
