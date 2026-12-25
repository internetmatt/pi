// Korean catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "ko",
	messages: {
		kindTitle: "Durable Factory",
		view: "제어",
		tickRead: "읽기",
		tickManage: "관리",
		heading: "Durable Factory 및 로컬 음성",
		description: "Local Swarm, Pi Durable, MCP 2.0 Hub, 음성 끼어들기, 시나리오, 채널 승인을 전환합니다.",
		localSwarm: "Local Swarm",
		piDurable: "Pi Durable 워크플로",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "무전기 음성",
		scenarios: "Gherkin / Maestro / Playwright 시나리오",
		channelApprovals: "채널 승인",
		enabled: "켜짐",
		disabled: "꺼짐",
		mcpUrlLabel: "MCP 2.0 Hub URL",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp 또는 loopback http://",
		saveMcpUrl: "URL 저장",
		consentNotice: "음성 턴은 상태를 변경하거나 위험한 작업을 승인할 수 없으며, 명시적인 클릭 확인이 필요합니다.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
