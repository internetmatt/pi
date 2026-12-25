// Server facet for the projects-mcp built-in Pi Roam plugin.

import { arr, defineFacet, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ProjectCategoryFilter, ProjectItemSchema, ProjectsCatalogKind } from "./contract.ts";
import { projectsMcpPlugin } from "./plugin.ts";
import { buildPromotionSummary, type ScannedProjectItem, scanProjects } from "./scanner.ts";

const ProjectsRoot = projectsMcpPlugin.thingValue(ProjectsCatalogKind, "projects-root", {
	version: 1,
	schema: str(),
	empty: "",
});

const ActiveCategory = projectsMcpPlugin.thingValue(ProjectsCatalogKind, "active-category", {
	version: 1,
	schema: ProjectCategoryFilter,
	empty: "all",
});

const Projects = projectsMcpPlugin.thingValue(ProjectsCatalogKind, "projects", {
	version: 1,
	schema: arr(ProjectItemSchema),
	empty: [],
});

const LastPlanSummary = projectsMcpPlugin.thingValue(ProjectsCatalogKind, "last-plan-summary", {
	version: 1,
	schema: str(),
	empty: "",
});

export default defineFacet((host) => {
	thingServer(host, ProjectsCatalogKind, {
		values: [ProjectsRoot, ActiveCategory, Projects, LastPlanSummary],
		implement: ({ thing, self }) => {
			const projectsRoot = ProjectsRoot.at(self, thing);
			const activeCategory = ActiveCategory.at(self, thing);
			const projects = Projects.at(self, thing);
			const lastPlanSummary = LastPlanSummary.at(self, thing);

			const runScan = async (root: string, ctx: Parameters<typeof projects.update>[1]) => {
				const resolved = root.trim() || process.env.PROJECTS_ROOT || "";
				if (!resolved) {
					await projects.update(() => [], ctx);
					return;
				}
				const scanned = scanProjects(resolved);
				await projects.update(() => [...scanned], ctx);
			};

			return {
				projectsRoot: () => projectsRoot.value,
				activeCategory: () => activeCategory.value,
				projects: () => projects.value,
				lastPlanSummary: () => lastPlanSummary.value,
				setProjectsRoot: async ({ root }, ctx) => {
					const trimmed = root.trim();
					await projectsRoot.update(() => trimmed, ctx);
					await runScan(trimmed, ctx);
					return null;
				},
				setCategory: async ({ category }, ctx) => {
					await activeCategory.update(() => category, ctx);
					return null;
				},
				refresh: async (_args, ctx) => {
					let currentRoot = "";
					await projectsRoot.update((current) => {
						currentRoot = current;
						return current;
					}, ctx);
					await runScan(currentRoot, ctx);
					return null;
				},
				planPromotion: async ({ projectId, target }, ctx) => {
					let match: ScannedProjectItem | undefined;
					await projects.update((current) => {
						match = current.find((item) => item.id === projectId);
						return current;
					}, ctx);
					if (!match) return null;
					const summary = buildPromotionSummary(match, target);
					await lastPlanSummary.update(() => summary, ctx);
					return null;
				},
			};
		},
	});
});
