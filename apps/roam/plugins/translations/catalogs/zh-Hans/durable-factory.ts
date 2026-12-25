// Simplified Chinese catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "zh-Hans",
	messages: {
		kindTitle: "Durable Factory",
		view: "控制",
		tickRead: "读取",
		tickManage: "管理",
		heading: "Durable Factory 与本地语音",
		description: "切换 Local Swarm、Pi Durable、MCP 2.0 Hub、语音打断、场景与频道审批。",
		localSwarm: "Local Swarm",
		piDurable: "Pi Durable 工作流",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "对讲语音",
		scenarios: "Gherkin / Maestro / Playwright 场景",
		channelApprovals: "频道审批",
		enabled: "开启",
		disabled: "关闭",
		mcpUrlLabel: "MCP 2.0 Hub URL",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp 或回环 http://",
		saveMcpUrl: "保存 URL",
		consentNotice: "语音轮次无法修改状态或批准破坏性操作；必须通过明确点击确认。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
