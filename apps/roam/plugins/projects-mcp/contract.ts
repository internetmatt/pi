// Contract for the projects-mcp built-in Pi Roam plugin Thing.

import { arr, editor, method, num, obj, oneOf, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { projectsMcpPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Category filter values for the Projects catalog Thing. */
export const ProjectCategoryFilter = oneOf("all", "site", "app", "package", "lib", "repo");

/** Promotion target kinds managed through ReplayCore. */
export const PromotionTargetSchema = oneOf("site", "app", "product");

/** Persisted summary record for one discovered workspace project. */
export const ProjectItemSchema = obj({
	id: str({ max: 96 }),
	name: str({ max: 96 }),
	category: oneOf("site", "app", "package", "lib", "repo"),
	relPath: str({ max: 160 }),
	readinessScore: num(),
	stage: oneOf("incubating", "verified", "ready", "promoted"),
	missingGates: arr(str({ max: 48 })),
});

/** View identifier for the Projects catalog Thing page. */
export const ProjectsCatalogView = projectsMcpPlugin.view("catalog");

/** Global Settings Thing showing workspace projects and ReplayCore promotion plans. */
export const ProjectsCatalogKind = projectsMcpPlugin.thing("catalog", {
	version: 1,
	seed: { name: "Projects MCP", input: {} },
	make: { atLeast: editor },
	state: {
		projectsRoot: str(),
		activeCategory: ProjectCategoryFilter,
		projects: arr(ProjectItemSchema),
		lastPlanSummary: str(),
	},
	methods: {
		/** Set the projects workspace root and trigger a safe scan. */
		setProjectsRoot: method(obj({ root: str({ max: 256 }) })),
		/** Filter displayed projects by category. */
		setCategory: method(obj({ category: ProjectCategoryFilter })),
		/** Re-scan the configured workspace root (or PROJECTS_ROOT). */
		refresh: method(obj({})),
		/** Compute a read-only ReplayCore promotion plan summary for a project. */
		planPromotion: method(obj({ projectId: str({ max: 96 }), target: PromotionTargetSchema })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["projectsRoot", "activeCategory", "projects", "lastPlanSummary"],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: ["read", "setProjectsRoot", "setCategory", "refresh", "planPromotion"],
			atLeast: participant,
		},
	},
});
