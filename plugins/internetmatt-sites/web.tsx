// Web facet for `internetmatt.sites`: registers the Sites global app, the viewer-safe
// Backstage split-pane view, and the participant-only Internal Notes view.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	AppsIcon,
	appView,
	CloudIcon,
	ErrorLine,
	ForumIcon,
	LockIcon,
	SettingsIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { SitesApp, SitesBoardKind, SitesBoardView, SitesInternalView } from "./contract.ts";
import { messages } from "./messages.ts";
import { isMemberOnline } from "./sites.ts";

export default defineFacet((_host, self) => {
	appView(self, { id: SitesApp, title: messages.message("app"), icon: AppsIcon, component: SitesAppView });
	thingPage(self, SitesBoardKind, {
		title: messages.message("kindTitle"),
		icon: AppsIcon,
		views: [
			{
				id: SitesBoardView,
				title: messages.message("view"),
				area: "main",
				component: SitesBackstageScreen,
				read: [
					"scope",
					"sites",
					"activeSiteId",
					"activePath",
					"members",
					"sharedAnnotations",
					"proposals",
					"adminHandoffs",
					"lastAudit",
				],
			},
			{
				id: SitesInternalView,
				title: messages.message("internalView"),
				area: "main",
				component: SitesInternalNotesScreen,
				read: ["scope", "activeSiteId", "internalAnnotations"],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

/** Standalone global Sites app overview inside Pi Roam. */
function SitesAppView(_props: AppProps) {
	const { t } = useMessages(messages);
	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<AppsIcon />
				<Text data-sites-app-title>{t("app")}</Text>
			</Stack>
			<Text>Create separate Sites Boards for home and work Scopes with local, private, and public Sites.</Text>
			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>
					Public Sites serve outside Pi Roam via an external Delivery Target; Public Facades hold zero tools.
				</Text>
			</Stack>
		</Stack>
	);
}

/** Viewer-safe side-by-side Backstage split pane for a SitesBoard. */
function SitesBackstageScreen({
	held,
}: ThingViewProps<
	typeof SitesBoardKind,
	[
		"scope",
		"sites",
		"activeSiteId",
		"activePath",
		"members",
		"sharedAnnotations",
		"proposals",
		"adminHandoffs",
		"lastAudit",
	]
>) {
	const { scope, sites, activeSiteId, activePath, members, sharedAnnotations, proposals, adminHandoffs, lastAudit } =
		held.data;
	const manage = held.can.manage;
	const decide = held.can.decide;
	const action = useAction(held);
	const { t } = useMessages(messages);

	const [navInput, setNavInput] = useState(activePath || "/");
	const [noteInput, setNoteInput] = useState("");
	const [importInput, setImportInput] = useState("");
	const activeSite = sites.find((item) => item.id === activeSiteId) ?? sites[0];
	const nowMs = Date.now();
	const previewSrc = activeSite ? new URL(activePath || "/", activeSite.entryUrl).toString() : "";

	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<CloudIcon />
				<Text>
					{t("kindTitle")} [{t("scopeHeading")}: {scope}]
				</Text>
			</Stack>

			<Stack direction="row" gap="medium">
				{/* Left pane: Site Preview (sandboxed iframe or external-open fallback card) */}
				<Stack gap="small">
					<Text>{t("previewHeading")}</Text>
					{!activeSite ? (
						<Text>{t("emptySites")}</Text>
					) : (
						<>
							<Text>
								{activeSite.title} ({activeSite.visibility} / {activeSite.domain})
							</Text>
							{manage && (
								<Stack direction="row" gap="small">
									<Input
										aria-label={t("navPlaceholder")}
										placeholder={t("navPlaceholder")}
										value={navInput}
										onChange={(event) => setNavInput(event.target.value)}
									/>
									<Button
										hierarchy="secondary"
										onClick={() => void action.run((ctx) => manage.navigate({ path: navInput }, ctx))}
									>
										{t("navigateButton")}
									</Button>
								</Stack>
							)}
							{activeSite.renderMode === "iframe" ? (
								<Stack gap="small">
									<iframe
										title={activeSite.title}
										src={previewSrc}
										sandbox={activeSite.sandbox.join(" ")}
										referrerPolicy="no-referrer"
									/>
									<a href={previewSrc} target="_blank" rel="noopener noreferrer">
										{t("openExternal")}: {previewSrc}
									</a>
								</Stack>
							) : (
								<Stack gap="small">
									<Text>{t("externalFallback")}</Text>
									<a href={previewSrc} target="_blank" rel="noopener noreferrer">
										{t("openExternal")}: {previewSrc}
									</a>
								</Stack>
							)}
						</>
					)}
				</Stack>

				{/* Right pane: Backstage controls */}
				<Stack gap="medium">
					<Stack gap="small">
						<Text>{t("sitesHeading")}</Text>
						{sites.length === 0 ? (
							<Text>{t("emptySites")}</Text>
						) : (
							sites.map((site) => (
								<Button
									key={site.id}
									hierarchy={site.id === activeSite?.id ? "primary" : "secondary"}
									onClick={() =>
										manage && void action.run((ctx) => manage.setActiveSite({ id: site.id }, ctx))
									}
								>
									{site.title} [{site.visibility}]
								</Button>
							))
						)}
					</Stack>

					<Stack gap="small">
						<Stack direction="row" gap="small">
							<ForumIcon />
							<Text>{t("membersHeading")}</Text>
						</Stack>
						{members.length === 0 ? (
							<Text>{t("emptyMembers")}</Text>
						) : (
							members.map((member) => (
								<Text key={member.id}>
									{member.label} ({member.kind} / {member.role}) [
									{isMemberOnline(member, nowMs) ? "online" : "offline"}]
								</Text>
							))
						)}
					</Stack>

					<Stack gap="small">
						<Text>{t("annotationsHeading")}</Text>
						{sharedAnnotations.length === 0 ? (
							<Text>{t("emptyAnnotations")}</Text>
						) : (
							sharedAnnotations.map((note) => (
								<Text key={note.id}>
									[{note.authorKind}] {note.path}: {note.text}
								</Text>
							))
						)}
						{manage && activeSite && (
							<Stack direction="row" gap="small">
								<Input
									aria-label={t("annotationPlaceholder")}
									placeholder={t("annotationPlaceholder")}
									value={noteInput}
									onChange={(event) => setNoteInput(event.target.value)}
								/>
								<Button
									hierarchy="secondary"
									onClick={() => {
										const clean = noteInput.trim();
										if (!clean) return;
										void action.run((ctx) =>
											manage.addAnnotation(
												{
													siteId: activeSite.id,
													path: activePath || "/",
													authorId: "operator",
													authorKind: "person",
													tier: "shared",
													text: clean,
												},
												ctx,
											),
										);
										setNoteInput("");
									}}
								>
									{t("addSharedAnnotation")}
								</Button>
								<Button
									hierarchy="secondary"
									onClick={() => {
										const clean = noteInput.trim();
										if (!clean) return;
										void action.run((ctx) =>
											manage.addAnnotation(
												{
													siteId: activeSite.id,
													path: activePath || "/",
													authorId: "operator",
													authorKind: "person",
													tier: "internal",
													text: clean,
												},
												ctx,
											),
										);
										setNoteInput("");
									}}
								>
									{t("addInternalAnnotation")}
								</Button>
							</Stack>
						)}
					</Stack>

					<Stack gap="small">
						<Text>{t("proposalsHeading")}</Text>
						{proposals.length === 0 ? (
							<Text>{t("emptyProposals")}</Text>
						) : (
							proposals.map((prop) => (
								<Stack key={prop.id} direction="row" gap="small">
									<Text>
										{prop.id} ({prop.kind}) [{prop.status}]: {prop.summary}
									</Text>
									{decide && prop.status === "pending" && (
										<>
											<Button
												hierarchy="primary"
												onClick={() =>
													void action.run((ctx) =>
														decide.decideProposal(
															{
																id: prop.id,
																decision: "approved",
																inputKind: "click",
																actorKind: "person",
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
														decide.decideProposal(
															{
																id: prop.id,
																decision: "denied",
																inputKind: "click",
																actorKind: "person",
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

					<Stack gap="small">
						<Stack direction="row" gap="small">
							<SettingsIcon />
							<Text>{t("handoffsHeading")}</Text>
						</Stack>
						{adminHandoffs.length === 0 ? (
							<Text>{t("emptyHandoffs")}</Text>
						) : (
							adminHandoffs.map((handoff) => (
								<Text key={handoff.id}>
									{handoff.domain}: {handoff.instructions}
								</Text>
							))
						)}
					</Stack>

					{manage && (
						<Stack gap="small">
							<Text>{t("importHeading")}</Text>
							<Input
								aria-label={t("importPlaceholder")}
								placeholder={t("importPlaceholder")}
								value={importInput}
								onChange={(event) => setImportInput(event.target.value)}
							/>
							<Button
								hierarchy="secondary"
								onClick={() => {
									const clean = importInput.trim();
									if (!clean) return;
									void action.run((ctx) => manage.importDescriptors({ json: clean }, ctx));
									setImportInput("");
								}}
							>
								{t("importButton")}
							</Button>
						</Stack>
					)}

					<Stack gap="small">
						<Stack direction="row" gap="small">
							<LockIcon />
							<Text>{t("auditHeading")}</Text>
						</Stack>
						<Text>
							{lastAudit.action} [{lastAudit.outcome}]: {lastAudit.reason}
						</Text>
					</Stack>
				</Stack>
			</Stack>

			{action.error && <ErrorLine text={action.error} />}
		</Stack>
	);
}

/** Participant+ only view for internal Backstage annotations (never exposed to `viewer`). */
function SitesInternalNotesScreen({
	held,
}: ThingViewProps<typeof SitesBoardKind, ["scope", "activeSiteId", "internalAnnotations"]>) {
	const { scope, activeSiteId, internalAnnotations } = held.data;
	const { t } = useMessages(messages);
	const filtered = activeSiteId ? internalAnnotations.filter((n) => n.siteId === activeSiteId) : internalAnnotations;
	return (
		<Stack gap="medium">
			<Stack direction="row" gap="small">
				<LockIcon />
				<Text>
					{t("internalAnnotationsHeading")} [{scope}]
				</Text>
			</Stack>
			{filtered.length === 0 ? (
				<Text>{t("emptyAnnotations")}</Text>
			) : (
				filtered.map((note) => (
					<Text key={note.id}>
						[{note.authorKind}] {note.siteId} {note.path}: {note.text}
					</Text>
				))
			)}
		</Stack>
	);
}
