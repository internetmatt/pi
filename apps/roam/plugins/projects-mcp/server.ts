// Server facet for the projects-mcp built-in Pi Roam plugin.

import { arr, type Ctx, defineFacet, forbidden, invalid, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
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
		implement: ({ thing, workspace, caller, self }) => {
			const projectsRoot = ProjectsRoot.at(self, thing);
			const activeCategory = ActiveCategory.at(self, thing);
			const projects = Projects.at(self, thing);
			const lastPlanSummary = LastPlanSummary.at(self, thing);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);

			const authorizeScanRoot = async (requestedRoot: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const one = await ctx.get(OneThing, { kind: ThisDevice.name });
				const machine = one.thing.value as MachineId;
				one.release();
				if (!machine) throw forbidden("projects-mcp: local machine is unavailable");
				const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
				if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
				const at = await reachMachine(things, keep.value, workspace, machine, ctx);
				if (!at) throw invalid("args", "projects-mcp: local machine cannot be reached");
				if (!requestedRoot) return "";
				return await reachablePath(at, reach, workspace, requestedRoot, ctx);
			};

			const scanAuthorized = async (allowedRoot: string, ctx: Parameters<typeof projects.update>[1]) => {
				if (!allowedRoot) {
					await projects.update(() => [], ctx);
					return;
				}
				const scanned = scanProjects(allowedRoot);
				await projects.update(() => [...scanned], ctx);
			};

			return {
				projectsRoot: () => projectsRoot.value,
				activeCategory: () => activeCategory.value,
				projects: () => projects.value,
				lastPlanSummary: () => lastPlanSummary.value,
				setProjectsRoot: async ({ root }, ctx) => {
					const trimmed = root.trim();
					const envRoot = process.env.PROJECTS_ROOT?.trim() || "";
					const allowedRoot = await authorizeScanRoot(trimmed || envRoot, ctx);
					await projectsRoot.update(() => (trimmed ? allowedRoot : ""), ctx);
					await scanAuthorized(allowedRoot, ctx);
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
					const targetRoot = currentRoot.trim() || process.env.PROJECTS_ROOT?.trim() || "";
					if (!targetRoot) {
						await projects.update(() => [], ctx);
						return null;
					}
					const allowedRoot = await authorizeScanRoot(targetRoot, ctx);
					await scanAuthorized(allowedRoot, ctx);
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
