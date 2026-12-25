// Simplified Chinese catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "zh-Hans",
	messages: {
		kindTitle: "项目与 ReplayCore",
		view: "目录",
		tickRead: "读取",
		tickManage: "管理",
		heading: "项目与 ReplayCore 晋升",
		description: "发现工作区项目、检查就绪评分并生成 ReplayCore 晋升计划。",
		refresh: "刷新",
		categoryAll: "全部",
		categorySite: "站点",
		categoryApp: "应用",
		categoryPackage: "包",
		categoryLib: "库",
		categoryRepo: "仓库",
		rootLabel: "项目根目录",
		rootPlaceholder: "项目文件夹路径（留空则使用 PROJECTS_ROOT）",
		saveRoot: "保存并扫描",
		emptyProjects: "尚未扫描任何项目。请设置根目录并点击保存并扫描。",
		promoteSite: "规划站点",
		promoteApp: "规划应用",
		promoteProduct: "规划产品",
		planHeading: "最近晋升计划",
		consentNotice: "Pi Spot 内仅提供只读晋升规划。语音轮次无法修改或批准 ReplayCore 晋升。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
