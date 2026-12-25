// Web facet for the projects-mcp built-in Pi Roam plugin: displays workspace projects and ReplayCore plans.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	AppsIcon,
	ErrorLine,
	LockIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { ProjectsCatalogKind, ProjectsCatalogView } from "./contract.ts";
import { messages } from "./messages.ts";

const READ_FIELDS = ["projectsRoot", "activeCategory", "projects", "lastPlanSummary"] as const;

const CATEGORY_FILTERS = [
	{ id: "all", labelKey: "categoryAll" },
	{ id: "site", labelKey: "categorySite" },
	{ id: "app", labelKey: "categoryApp" },
	{ id: "package", labelKey: "categoryPackage" },
	{ id: "lib", labelKey: "categoryLib" },
	{ id: "repo", labelKey: "categoryRepo" },
] as const;

export default defineFacet((_host, self) => {
	thingPage(self, ProjectsCatalogKind, {
		title: messages.message("kindTitle"),
		icon: AppsIcon,
		views: [
			{
				id: ProjectsCatalogView,
				title: messages.message("view"),
				area: "main",
				component: ProjectsCatalogScreen,
				read: [...READ_FIELDS],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

/** Global Settings page listing discovered projects and ReplayCore promotion plan controls. */
function ProjectsCatalogScreen({ held }: ThingViewProps<typeof ProjectsCatalogKind, typeof READ_FIELDS>) {
	const data = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draftRoot, setDraftRoot] = useState(data.projectsRoot);

	const visible = data.projects.filter(
		(item) => data.activeCategory === "all" || item.category === data.activeCategory,
	);

	return (
		<Stack gap="medium">
			<Stack gap="small">
				<Text>{t("heading")}</Text>
				<Text>{t("description")}</Text>
			</Stack>

			<Stack gap="small">
				<Text>{t("rootLabel")}</Text>
				<Stack direction="row" gap="small">
					<Input
						value={draftRoot}
						placeholder={t("rootPlaceholder")}
						disabled={manage === undefined}
						onChange={(event) => setDraftRoot(event.target.value)}
					/>
					<Button
						hierarchy="primary"
						disabled={manage === undefined}
						pending={action.pending}
						onClick={() => manage && action.run((ctx) => manage.setProjectsRoot({ root: draftRoot }, ctx))}
					>
						{t("saveRoot")}
					</Button>
					<Button
						hierarchy="secondary"
						disabled={manage === undefined}
						pending={action.pending}
						onClick={() => manage && action.run((ctx) => manage.refresh({}, ctx))}
					>
						{t("refresh")}
					</Button>
				</Stack>
			</Stack>

			<Stack direction="row" gap="small">
				{CATEGORY_FILTERS.map(({ id, labelKey }) => (
					<Button
						key={id}
						hierarchy={data.activeCategory === id ? "primary" : "secondary"}
						disabled={manage === undefined}
						pending={action.pending}
						onClick={() => manage && action.run((ctx) => manage.setCategory({ category: id }, ctx))}
					>
						{t(labelKey)}
					</Button>
				))}
			</Stack>

			{data.lastPlanSummary && (
				<Stack gap="small">
					<Text>{t("planHeading")}</Text>
					<Text>{data.lastPlanSummary}</Text>
				</Stack>
			)}

			<Stack gap="small">
				{visible.length === 0 ? (
					<Text>{t("emptyProjects")}</Text>
				) : (
					visible.slice(0, 40).map((project) => (
						<Stack key={project.id} gap="small">
							<Text>
								{`${project.name} (${project.relPath}) · ${project.stage} ${project.readinessScore}/100`}
								{project.missingGates.length > 0 ? ` · missing: ${project.missingGates.join(", ")}` : ""}
							</Text>
							<Stack direction="row" gap="small">
								<Button
									hierarchy="secondary"
									disabled={manage === undefined}
									pending={action.pending}
									onClick={() =>
										manage &&
										action.run((ctx) => manage.planPromotion({ projectId: project.id, target: "site" }, ctx))
									}
								>
									{t("promoteSite")}
								</Button>
								<Button
									hierarchy="secondary"
									disabled={manage === undefined}
									pending={action.pending}
									onClick={() =>
										manage &&
										action.run((ctx) => manage.planPromotion({ projectId: project.id, target: "app" }, ctx))
									}
								>
									{t("promoteApp")}
								</Button>
								<Button
									hierarchy="secondary"
									disabled={manage === undefined}
									pending={action.pending}
									onClick={() =>
										manage &&
										action.run((ctx) =>
											manage.planPromotion({ projectId: project.id, target: "product" }, ctx),
										)
									}
								>
									{t("promoteProduct")}
								</Button>
							</Stack>
						</Stack>
					))
				)}
			</Stack>

			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>{t("consentNotice")}</Text>
			</Stack>

			<ErrorLine text={action.error} />
		</Stack>
	);
}
