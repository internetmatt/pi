// Japanese catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "ja",
	messages: {
		kindTitle: "プロジェクト & ReplayCore",
		view: "カタログ",
		tickRead: "読み取り",
		tickManage: "管理",
		heading: "プロジェクト & ReplayCore 昇格",
		description: "ワークスペースのプロジェクトを検出し、準備スコアを確認して ReplayCore 昇格計画を作成します。",
		refresh: "更新",
		categoryAll: "すべて",
		categorySite: "サイト",
		categoryApp: "アプリ",
		categoryPackage: "パッケージ",
		categoryLib: "ライブラリ",
		categoryRepo: "リポジトリ",
		rootLabel: "プロジェクトルート",
		rootPlaceholder: "プロジェクトフォルダのパス（空の場合は PROJECTS_ROOT を使用）",
		saveRoot: "保存してスキャン",
		emptyProjects: "まだスキャンされていません。ルートを設定して「保存してスキャン」を押してください。",
		promoteSite: "サイト計画",
		promoteApp: "アプリ計画",
		promoteProduct: "製品計画",
		planHeading: "最新の昇格計画",
		consentNotice: "Pi Spot 内では読み取り専用の昇格計画です。音声ターンで ReplayCore 昇格を変更・承認できません。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
