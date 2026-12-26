// Web facet for `internetmatt.slack-bridge`: registers the Slack Bridge app and board view
// using Pi Roam's Elanor components and icon catalog.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	appView,
	ErrorLine,
	ForumIcon,
	LockIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { buildApprovalBlockKit, type EgressApprovalRequest } from "./bridge.ts";
import { SlackBridgeApp, SlackBridgeKind, SlackBridgeView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	appView(self, {
		id: SlackBridgeApp,
		title: messages.message("app"),
		icon: ForumIcon,
		component: SlackBridgeAppView,
	});
	thingPage(self, SlackBridgeKind, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		views: [
			{
				id: SlackBridgeView,
				title: messages.message("view"),
				area: "main",
				component: SlackBridgeBoardScreen,
				read: ["channels", "approvals", "lastAudit"],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

const SAMPLE_REQUEST: EgressApprovalRequest = {
	id: "req-sample-1",
	sandboxId: "sandbox-alpha",
	targetHost: "api.example.com",
	port: 443,
	reason: "Outbound HTTPS call blocked by default egress policy.",
	policyChunk: "allow api.example.com:443",
	status: "pending",
	decidedBy: "",
	decisionNote: "",
};

/** Standalone Slack Bridge app view previewing Block Kit OpenShell approvals. */
function SlackBridgeAppView(_props: AppProps) {
	const { t } = useMessages(messages);
	const preview = JSON.stringify(buildApprovalBlockKit(SAMPLE_REQUEST), null, 2);

	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<ForumIcon />
				<Text data-slack-bridge-app-title>{t("app")}</Text>
			</Stack>
			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>{t("consentNote")}</Text>
			</Stack>
			<Text>{t("blockKitHeading")}</Text>
			<Text data-slack-bridge-preview>{preview}</Text>
		</Stack>
	);
}

/** Shared Slack Bridge board view backed by live Chord state. */
function SlackBridgeBoardScreen({
	held,
}: ThingViewProps<typeof SlackBridgeKind, ["channels", "approvals", "lastAudit"]>) {
	const { channels, approvals, lastAudit } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [channelId, setChannelId] = useState("");
	const [channelLabel, setChannelLabel] = useState("");
	const [sandboxId, setSandboxId] = useState("sandbox-alpha");
	const [targetHost, setTargetHost] = useState("api.example.com");
	const pending = approvals.find((item) => item.status === "pending") ?? approvals[0];

	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<ForumIcon />
				<Text>{t("kindTitle")}</Text>
			</Stack>

			<Stack gap="small">
				<Text>{t("channelsHeading")}</Text>
				{channels.length === 0 ? (
					<Text>{t("emptyChannels")}</Text>
				) : (
					channels.map((entry) => (
						<Text key={entry.id}>
							{entry.label} ({entry.channelId} - {entry.domain} / {entry.mode})
						</Text>
					))
				)}
				{manage && (
					<Stack direction="row" gap="small">
						<Input
							aria-label={t("channelIdPlaceholder")}
							placeholder={t("channelIdPlaceholder")}
							value={channelId}
							onChange={(event) => setChannelId(event.target.value)}
						/>
						<Input
							aria-label={t("channelLabelPlaceholder")}
							placeholder={t("channelLabelPlaceholder")}
							value={channelLabel}
							onChange={(event) => setChannelLabel(event.target.value)}
						/>
						<Button
							hierarchy="primary"
							onClick={() => {
								const trimmedId = channelId.trim().toUpperCase();
								const trimmedLabel = channelLabel.trim();
								if (!trimmedId || !trimmedLabel) return;
								const slug = trimmedId.toLowerCase().slice(0, 24);
								void action.run((ctx) =>
									manage.bindChannel(
										{
											id: `ch-${slug}`,
											channelId: trimmedId,
											label: trimmedLabel,
											domain: "channels",
											mode: "approval-gate",
										},
										ctx,
									),
								);
								setChannelId("");
								setChannelLabel("");
							}}
						>
							{t("bindChannel")}
						</Button>
					</Stack>
				)}
			</Stack>

			<Stack gap="small">
				<Text>{t("approvalsHeading")}</Text>
				{manage && (
					<Stack direction="row" gap="small">
						<Input
							aria-label={t("sandboxPlaceholder")}
							placeholder={t("sandboxPlaceholder")}
							value={sandboxId}
							onChange={(event) => setSandboxId(event.target.value)}
						/>
						<Input
							aria-label={t("hostPlaceholder")}
							placeholder={t("hostPlaceholder")}
							value={targetHost}
							onChange={(event) => setTargetHost(event.target.value)}
						/>
						<Button
							hierarchy="secondary"
							onClick={() => {
								const cleanHost = targetHost.trim().toLowerCase();
								const cleanSandbox = sandboxId.trim();
								if (!cleanHost || !cleanSandbox) return;
								const uuid = globalThis.crypto?.randomUUID?.();
								const id = uuid
									? `req-${uuid.slice(0, 12)}`
									: `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
								void action.run((ctx) =>
									manage.enqueueApproval(
										{
											id,
											sandboxId: cleanSandbox,
											targetHost: cleanHost,
											port: 443,
											reason: "Blocked by default egress policy.",
											policyChunk: `allow ${cleanHost}:443`,
										},
										ctx,
									),
								);
							}}
						>
							{t("enqueueSample")}
						</Button>
					</Stack>
				)}
				{approvals.length === 0 ? (
					<Text>{t("emptyApprovals")}</Text>
				) : (
					approvals.map((entry) => (
						<Stack key={entry.id} direction="row" gap="small">
							<Text>
								{entry.sandboxId} -&gt; {entry.targetHost}:{String(entry.port)} [{entry.status}]
							</Text>
							{manage && entry.status === "pending" && (
								<>
									<Button
										hierarchy="primary"
										onClick={() =>
											void action.run((ctx) =>
												manage.decideApproval(
													{
														id: entry.id,
														decision: "approved",
														inputKind: "click",
														decidedBy: "operator",
														note: "Approved in UI",
													},
													ctx,
												),
											)
										}
									>
										{t("approveButton")}
									</Button>
									<Button
										hierarchy="secondary"
										onClick={() =>
											void action.run((ctx) =>
												manage.decideApproval(
													{
														id: entry.id,
														decision: "denied",
														inputKind: "click",
														decidedBy: "operator",
														note: "Denied in UI",
													},
													ctx,
												),
											)
										}
									>
										{t("denyButton")}
									</Button>
								</>
							)}
						</Stack>
					))
				)}
			</Stack>

			{pending && (
				<Stack gap="small">
					<Text>{t("blockKitHeading")}</Text>
					<Text>{JSON.stringify(buildApprovalBlockKit(pending), null, 2)}</Text>
				</Stack>
			)}

			<Stack gap="small">
				<Stack direction="row" gap="small">
					<LockIcon />
					<Text>{t("auditHeading")}</Text>
				</Stack>
				<Text>{t("consentNote")}</Text>
				<Text>
					{lastAudit.requestId} ({lastAudit.action} via {lastAudit.inputKind}): {lastAudit.reason}
				</Text>
			</Stack>

			{action.error && <ErrorLine text={action.error} />}
		</Stack>
	);
}
