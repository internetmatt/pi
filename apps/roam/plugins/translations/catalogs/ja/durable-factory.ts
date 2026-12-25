// Japanese catalog for pi.durable-factory.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/durable-factory";

export const catalog = {
	namespace: "pi.durable-factory",
	locale: "ja",
	messages: {
		kindTitle: "Durable Factory",
		view: "コントロール",
		tickRead: "読み取り",
		tickManage: "管理",
		heading: "Durable Factory & ローカル音声",
		description: "Local Swarm、Pi Durable、MCP 2.0 Hub、音声割り込み、シナリオ、チャネル承認を切り替えます。",
		localSwarm: "Local Swarm",
		piDurable: "Pi Durable ワークフロー",
		mcpHub: "MCP 2.0 Hub",
		voiceBargeIn: "トランシーバー音声",
		scenarios: "Gherkin / Maestro / Playwright シナリオ",
		channelApprovals: "チャネル承認",
		enabled: "オン",
		disabled: "オフ",
		mcpUrlLabel: "MCP 2.0 Hub URL",
		mcpUrlPlaceholder: "https://mcp.example.com/mcp または loopback http://",
		saveMcpUrl: "URL を保存",
		consentNotice: "音声ターンでは状態の変更や破壊的操作の承認はできません。明示的なクリック確認が必要です。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
