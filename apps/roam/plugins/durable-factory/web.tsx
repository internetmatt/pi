// Web facet for the durable-factory built-in Pi Roam plugin: registers the Global Settings Thing page.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	LockIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { DurableFactoryConfigKind, DurableFactoryView } from "./contract.ts";
import { messages } from "./messages.ts";

const SWITCH_ITEMS = [
	{ key: "localSwarmEnabled", labelKey: "localSwarm" },
	{ key: "piDurableEnabled", labelKey: "piDurable" },
	{ key: "mcpHubEnabled", labelKey: "mcpHub" },
	{ key: "voiceBargeInEnabled", labelKey: "voiceBargeIn" },
	{ key: "scenariosEnabled", labelKey: "scenarios" },
	{ key: "channelApprovalsEnabled", labelKey: "channelApprovals" },
] as const;

const READ_FIELDS = [
	"localSwarmEnabled",
	"piDurableEnabled",
	"mcpHubEnabled",
	"voiceBargeInEnabled",
	"scenariosEnabled",
	"channelApprovalsEnabled",
	"mcpHubUrl",
] as const;

export default defineFacet((_host, self) => {
	thingPage(self, DurableFactoryConfigKind, {
		title: messages.message("kindTitle"),
		icon: LockIcon,
		views: [
			{
				id: DurableFactoryView,
				title: messages.message("view"),
				area: "main",
				component: DurableFactoryScreen,
				read: [...READ_FIELDS],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

/** Global Settings page for Durable Factory, Local Swarm, MCP 2.0 Hub, and Channel Approvals. */
function DurableFactoryScreen({ held }: ThingViewProps<typeof DurableFactoryConfigKind, typeof READ_FIELDS>) {
	const data = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draftUrl, setDraftUrl] = useState(data.mcpHubUrl);

	return (
		<Stack gap="medium">
			<Stack gap="small">
				<Text>{t("heading")}</Text>
				<Text>{t("description")}</Text>
			</Stack>

			<Stack gap="small">
				{SWITCH_ITEMS.map(({ key, labelKey }) => {
					const on = data[key];
					return (
						<Stack key={key} direction="row" gap="small">
							<Button
								hierarchy={on ? "primary" : "secondary"}
								disabled={manage === undefined}
								pending={action.pending}
								onClick={() => manage && action.run((ctx) => manage.setSwitch({ key, enabled: !on }, ctx))}
							>
								{`${t(labelKey)}: ${on ? t("enabled") : t("disabled")}`}
							</Button>
						</Stack>
					);
				})}
			</Stack>

			<Stack gap="small">
				<Text>{t("mcpUrlLabel")}</Text>
				<Stack direction="row" gap="small">
					<Input
						value={draftUrl}
						placeholder={t("mcpUrlPlaceholder")}
						disabled={manage === undefined}
						onChange={(event) => setDraftUrl(event.target.value)}
					/>
					<Button
						disabled={manage === undefined}
						pending={action.pending}
						onClick={() => manage && action.run((ctx) => manage.setMcpHubUrl({ url: draftUrl }, ctx))}
					>
						{t("saveMcpUrl")}
					</Button>
				</Stack>
			</Stack>

			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>{t("consentNotice")}</Text>
			</Stack>

			<ErrorLine text={action.error} />
		</Stack>
	);
}
