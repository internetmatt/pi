// User-facing copy for the Slack Bridge Pi Roam plugin (English and German).

import { slackBridgePlugin } from "./plugin.ts";

/** Translatable UI strings for `internetmatt.slack-bridge`. */
export const messages = slackBridgePlugin.messages({
	en: {
		app: "Slack Bridge",
		kindTitle: "Slack Bridge Board",
		view: "Bridge",
		tickRead: "Read",
		tickManage: "Manage",
		channelsHeading: "Channel Bindings",
		channelIdPlaceholder: "Channel ID (e.g. C0123ABCD)",
		channelLabelPlaceholder: "Channel label",
		bindChannel: "Bind channel",
		emptyChannels: "No Slack channels bound yet.",
		approvalsHeading: "OpenShell Egress Approvals",
		sandboxPlaceholder: "Sandbox ID",
		hostPlaceholder: "Target host (e.g. api.example.com)",
		enqueueSample: "Queue egress request",
		emptyApprovals: "No egress approval requests queued.",
		approveButton: "Approve",
		denyButton: "Deny",
		blockKitHeading: "Block Kit Preview",
		auditHeading: "Last Audit Decision",
		consentNote:
			"Approving OpenShell egress requires an explicit click confirmation; spoken and typed turns are denied.",
	},
	de: {
		app: "Slack Bridge",
		kindTitle: "Slack-Bridge-Board",
		view: "Bridge",
		tickRead: "Lesen",
		tickManage: "Verwalten",
		channelsHeading: "Kanal-Zuordnungen",
		channelIdPlaceholder: "Kanal-ID (z. B. C0123ABCD)",
		channelLabelPlaceholder: "Kanalname",
		bindChannel: "Kanal binden",
		emptyChannels: "Noch keine Slack-Kanäle gebunden.",
		approvalsHeading: "OpenShell-Egress-Freigaben",
		sandboxPlaceholder: "Sandbox-ID",
		hostPlaceholder: "Zielhost (z. B. api.example.com)",
		enqueueSample: "Egress-Anfrage einreihen",
		emptyApprovals: "Keine Egress-Anfragen in der Warteschlange.",
		approveButton: "Freigeben",
		denyButton: "Ablehnen",
		blockKitHeading: "Block-Kit-Vorschau",
		auditHeading: "Letzte Audit-Entscheidung",
		consentNote:
			"Egress-Freigaben erfordern einen expliziten Klick; gesprochene und getippte Eingaben werden abgelehnt.",
	},
});
