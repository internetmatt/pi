// Spanish catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "es",
	messages: {
		kindTitle: "Durable Factory",
		view: "Controles",
		tickRead: "Leer",
		tickManage: "Gestionar",
		heading: "Durable Factory y Voz Local",
		description:
			"Activa o desactiva Local Swarm, Pi Durable, MCP 2.0 Hub, voz con interrupción, escenarios y aprobaciones por canal.",
		localSwarm: "Local Swarm",
		piDurable: "Flujos Pi Durable",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "Voz Walkie-Talkie",
		scenarios: "Escenarios Gherkin / Maestro / Playwright",
		channelApprovals: "Aprobaciones por canal",
		enabled: "Activado",
		disabled: "Desactivado",
		mcpUrlLabel: "URL de MCP 2.0 Hub",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp o loopback http://",
		saveMcpUrl: "Guardar URL",
		consentNotice:
			"Los turnos hablados no pueden modificar el estado ni aprobar acciones destructivas; se requiere confirmación explícita por clic.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
