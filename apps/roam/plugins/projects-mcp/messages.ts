// English messages for the projects-mcp built-in Pi Roam plugin.

import { projectsMcpPlugin } from "./plugin.ts";

/** Translatable UI strings for `pi.projects-mcp`. */
export const messages = projectsMcpPlugin.messages({
	en: {
		kindTitle: "Projects & ReplayCore",
		view: "Catalog",
		tickRead: "Read",
		tickManage: "Manage",
		heading: "Projects & ReplayCore Promotion",
		description: "Discover workspace projects, inspect readiness scores, and build ReplayCore promotion plans.",
		refresh: "Refresh",
		categoryAll: "All",
		categorySite: "Sites",
		categoryApp: "Apps",
		categoryPackage: "Packages",
		categoryLib: "Libs",
		categoryRepo: "Repos",
		rootLabel: "Projects Root",
		rootPlaceholder: "Path to projects folder (or leave empty to use PROJECTS_ROOT)",
		saveRoot: "Save & Scan",
		emptyProjects: "No projects scanned yet. Set a projects root and click Save & Scan.",
		promoteSite: "Plan Site",
		promoteApp: "Plan App",
		promoteProduct: "Plan Product",
		previousPage: "Previous",
		nextPage: "Next",
		pageSummary: "Showing {start}-{end} of {total}",
		planHeading: "Last Promotion Plan",
		consentNotice:
			"Read-only promotion planning inside Pi Spot. Spoken turns cannot mutate or approve ReplayCore promotions.",
	},
});
