// French catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "fr",
	messages: {
		kindTitle: "Durable Factory",
		view: "Contrôles",
		tickRead: "Lire",
		tickManage: "Gérer",
		heading: "Durable Factory et Voix Locale",
		description:
			"Activez ou désactivez Local Swarm, Pi Durable, MCP 2.0 Hub, l'interruption vocale, les scénarios et les approbations par canal.",
		localSwarm: "Local Swarm",
		piDurable: "Workflows Pi Durable",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "Voix Talkie-Walkie",
		scenarios: "Scénarios Gherkin / Maestro / Playwright",
		channelApprovals: "Approbations par canal",
		enabled: "Activé",
		disabled: "Désactivé",
		mcpUrlLabel: "URL MCP 2.0 Hub",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp ou loopback http://",
		saveMcpUrl: "Enregistrer l'URL",
		consentNotice:
			"Les tours vocaux ne peuvent ni modifier l'état ni approuver d'actions destructrices ; une confirmation explicite par clic est requise.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
