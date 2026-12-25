// Traditional Chinese catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "zh-Hant",
	messages: {
		kindTitle: "專案與 ReplayCore",
		view: "目錄",
		tickRead: "讀取",
		tickManage: "管理",
		heading: "專案與 ReplayCore 晉升",
		description: "探索工作區專案、檢查就緒評分並產生 ReplayCore 晉升計畫。",
		refresh: "重新整理",
		categoryAll: "全部",
		categorySite: "網站",
		categoryApp: "應用程式",
		categoryPackage: "套件",
		categoryLib: "程式庫",
		categoryRepo: "儲存庫",
		rootLabel: "專案根目錄",
		rootPlaceholder: "專案資料夾路徑（留空則使用 PROJECTS_ROOT）",
		saveRoot: "儲存並掃描",
		emptyProjects: "尚未掃描任何專案。請設定根目錄並點擊儲存並掃描。",
		promoteSite: "規劃網站",
		promoteApp: "規劃應用程式",
		promoteProduct: "規劃產品",
		planHeading: "最近晉升計畫",
		consentNotice: "Pi Spot 內僅提供唯讀晉升規劃。語音回合無法變更或核准 ReplayCore 晉升。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
