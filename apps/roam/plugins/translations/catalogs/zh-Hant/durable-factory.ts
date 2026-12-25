// Traditional Chinese catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "zh-Hant",
	messages: {
		kindTitle: "Durable Factory",
		view: "控制",
		tickRead: "讀取",
		tickManage: "管理",
		heading: "Durable Factory 與本機語音",
		description: "切換 Local Swarm、Pi Durable、MCP 2.0 Hub、語音插話、場景與頻道核准。",
		localSwarm: "Local Swarm",
		piDurable: "Pi Durable 工作流程",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "對講語音",
		scenarios: "Gherkin / Maestro / Playwright 場景",
		channelApprovals: "頻道核准",
		enabled: "開啟",
		disabled: "關閉",
		mcpUrlLabel: "MCP 2.0 Hub URL",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp 或迴環 http://",
		saveMcpUrl: "儲存 URL",
		consentNotice: "語音回合無法變更狀態或核准破壞性操作；必須透過明確點擊確認。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
