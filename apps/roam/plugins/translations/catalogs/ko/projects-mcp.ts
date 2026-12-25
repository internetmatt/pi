// Korean catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "ko",
	messages: {
		kindTitle: "프로젝트 및 ReplayCore",
		view: "카탈로그",
		tickRead: "읽기",
		tickManage: "관리",
		heading: "프로젝트 및 ReplayCore 승격",
		description: "작업 공간 프로젝트를 탐색하고 준비 점수를 확인하여 ReplayCore 승격 계획을 생성합니다.",
		refresh: "새로 고침",
		categoryAll: "전체",
		categorySite: "사이트",
		categoryApp: "앱",
		categoryPackage: "패키지",
		categoryLib: "라이브러리",
		categoryRepo: "저장소",
		rootLabel: "프로젝트 루트",
		rootPlaceholder: "프로젝트 폴더 경로(비워 두면 PROJECTS_ROOT 사용)",
		saveRoot: "저장 및 스캔",
		emptyProjects: "아직 스캔된 프로젝트가 없습니다. 루트를 설정하고 저장 및 스캔을 클릭하세요.",
		promoteSite: "사이트 계획",
		promoteApp: "앱 계획",
		promoteProduct: "제품 계획",
		planHeading: "최근 승격 계획",
		consentNotice:
			"Pi Spot 내부의 읽기 전용 승격 계획입니다. 음성 턴으로 ReplayCore 승격을 변경하거나 승인할 수 없습니다.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
