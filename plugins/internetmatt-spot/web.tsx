// Web facet for `internetmatt.spot`: registers the Spot global app and the Spot Board thing view
// using Pi Roam's Elanor components and icon catalog.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	AppsIcon,
	appView,
	CodeIcon,
	ErrorLine,
	ForumIcon,
	HomeIcon,
	ImageIcon,
	LockIcon,
	MenuBookIcon,
	MonitoringIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { SpotApp, SpotBoardKind, SpotBoardView } from "./contract.ts";
import {
	DEFAULT_WORKFLOW_DOMAIN,
	evaluateActionConsent,
	getDomainDescriptor,
	SPOT_STAGE_LAYOUTS,
	type SpotStageLayout,
	spotsForDomain,
	WORKFLOW_DOMAINS,
	type WorkflowDomainId,
} from "./domains.ts";
import { messages } from "./messages.ts";

const DOMAIN_ICONS: Readonly<Record<WorkflowDomainId, typeof HomeIcon>> = {
	home: HomeIcon,
	coding: CodeIcon,
	channels: ForumIcon,
	media: ImageIcon,
	ops: MonitoringIcon,
	vault: MenuBookIcon,
};

export default defineFacet((_host, self) => {
	appView(self, { id: SpotApp, title: messages.message("app"), icon: AppsIcon, component: SpotAppView });
	thingPage(self, SpotBoardKind, {
		title: messages.message("kindTitle"),
		icon: AppsIcon,
		views: [
			{
				id: SpotBoardView,
				title: messages.message("view"),
				area: "main",
				component: SpotBoardScreen,
				read: ["activeDomain", "layout", "spots", "selectedSpotId", "lastConsent"],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

/** Standalone global Spot app launcher view inside Pi Roam. */
function SpotAppView(_props: AppProps) {
	const { t } = useMessages(messages);
	const [domain, setDomain] = useState<WorkflowDomainId>(DEFAULT_WORKFLOW_DOMAIN);
	const [layout, setLayout] = useState<SpotStageLayout>(getDomainDescriptor(DEFAULT_WORKFLOW_DOMAIN).defaultLayout);
	const active = getDomainDescriptor(domain);
	const consentPreview = evaluateActionConsent(domain, active.destructiveActions[0] ?? "mutate", "spoken");

	return (
		<Stack gap="medium">
			<Text data-spot-app-title>{t("app")}</Text>
			<Stack direction="row" gap="small">
				{WORKFLOW_DOMAINS.map((entry) => {
					const Icon = DOMAIN_ICONS[entry.id];
					return (
						<Button
							key={entry.id}
							data-spot-domain={entry.id}
							hierarchy={entry.id === domain ? "primary" : "secondary"}
							onClick={() => {
								setDomain(entry.id);
								setLayout(entry.defaultLayout);
							}}
						>
							<Icon />
							{entry.title}
						</Button>
					);
				})}
			</Stack>
			<Stack direction="row" gap="small">
				{SPOT_STAGE_LAYOUTS.map((mode) => (
					<Button key={mode} hierarchy={mode === layout ? "primary" : "secondary"} onClick={() => setLayout(mode)}>
						{mode}
					</Button>
				))}
			</Stack>
			<Text>{active.description}</Text>
			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>{consentPreview.reason}</Text>
			</Stack>
		</Stack>
	);
}

/** Shared Spot Board thing view backed by live Chord state. */
function SpotBoardScreen({
	held,
}: ThingViewProps<typeof SpotBoardKind, ["activeDomain", "layout", "spots", "selectedSpotId", "lastConsent"]>) {
	const { activeDomain, layout, spots, selectedSpotId, lastConsent } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draftName, setDraftName] = useState("");
	const active = getDomainDescriptor(activeDomain);
	const visibleSpots = spotsForDomain(spots, activeDomain);

	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				{WORKFLOW_DOMAINS.map((entry) => {
					const Icon = DOMAIN_ICONS[entry.id];
					return (
						<Button
							key={entry.id}
							data-spot-domain={entry.id}
							hierarchy={entry.id === activeDomain ? "primary" : "secondary"}
							disabled={manage === undefined}
							pending={action.pending}
							onClick={() => manage && action.run((ctx) => manage.selectDomain({ domain: entry.id }, ctx))}
						>
							<Icon />
							{entry.title}
						</Button>
					);
				})}
			</Stack>

			<Stack direction="row" gap="small">
				{SPOT_STAGE_LAYOUTS.map((mode) => (
					<Button
						key={mode}
						hierarchy={mode === layout ? "primary" : "secondary"}
						disabled={manage === undefined}
						pending={action.pending}
						onClick={() => manage && action.run((ctx) => manage.setLayout({ layout: mode }, ctx))}
					>
						{mode === "split" ? t("layoutSplit") : mode === "canvas" ? t("layoutCanvas") : t("layoutChat")}
					</Button>
				))}
			</Stack>

			<Text>{active.description}</Text>

			<Stack gap="small">
				<Text>{t("spotsHeading")}</Text>
				{visibleSpots.length === 0 ? (
					<Text>{t("emptySpots")}</Text>
				) : (
					<Stack direction="row" gap="small">
						{visibleSpots.map((spot) => (
							<Button
								key={spot.id}
								hierarchy={spot.id === selectedSpotId ? "primary" : "secondary"}
								disabled={manage === undefined}
								onClick={() => manage && action.run((ctx) => manage.selectSpot({ id: spot.id }, ctx))}
							>
								{spot.name}
							</Button>
						))}
					</Stack>
				)}
				{manage !== undefined && (
					<Stack direction="row" gap="small">
						<Input
							value={draftName}
							placeholder={t("newSpotPlaceholder")}
							onChange={(event) => setDraftName(event.target.value)}
						/>
						<Button
							pending={action.pending}
							onClick={() => {
								const trimmed = draftName.trim();
								if (!trimmed) return;
								const slug = `${activeDomain}-${trimmed
									.toLowerCase()
									.replace(/[^a-z0-9]+/g, "-")
									.slice(0, 32)}`;
								setDraftName("");
								action.run((ctx) => manage.addSpot({ id: slug, name: trimmed, domain: activeDomain }, ctx));
							}}
						>
							{t("addSpot")}
						</Button>
					</Stack>
				)}
			</Stack>

			<Stack gap="small">
				<Stack direction="row" gap="small">
					<LockIcon />
					<Text>{t("consentHeading")}</Text>
				</Stack>
				<Text>{t("consentRule")}</Text>
				<Text>{lastConsent.reason}</Text>
			</Stack>

			<ErrorLine text={action.error} />
		</Stack>
	);
}
