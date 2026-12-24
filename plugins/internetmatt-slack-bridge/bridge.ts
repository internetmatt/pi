// Pure domain logic for `internetmatt.slack-bridge`:
// Slack Code channel bindings, OpenShell egress approval queue, deterministic Block Kit payloads,
// and fail-closed consent enforcement (approvals require an explicit click confirmation).

export const BRIDGE_DOMAINS = ["coding", "channels", "ops"] as const;
export type BridgeDomain = (typeof BRIDGE_DOMAINS)[number];

export const CHANNEL_MODES = ["observe", "code-channel", "approval-gate"] as const;
export type ChannelMode = (typeof CHANNEL_MODES)[number];

export const APPROVAL_STATUSES = ["pending", "approved", "denied"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_INPUT_KINDS = ["typed", "spoken", "click"] as const;
export type ApprovalInputKind = (typeof APPROVAL_INPUT_KINDS)[number];

export const MAX_CHANNEL_BINDINGS = 32;
export const MAX_EGRESS_APPROVALS = 64;

const SLACK_CHANNEL_ID_RE = /^[CGD][A-Z0-9]{6,15}$/;
const HOST_RE = /^[a-z0-9.-]+$/i;
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export interface ChannelBinding {
	readonly id: string;
	readonly channelId: string;
	readonly label: string;
	readonly domain: BridgeDomain;
	readonly mode: ChannelMode;
}

export interface ChannelBindingInput {
	readonly id: string;
	readonly channelId: string;
	readonly label: string;
	readonly domain: BridgeDomain;
	readonly mode: ChannelMode;
}

export interface EgressApprovalRequest {
	readonly id: string;
	readonly sandboxId: string;
	readonly targetHost: string;
	readonly port: number;
	readonly reason: string;
	readonly policyChunk: string;
	readonly status: ApprovalStatus;
	readonly decidedBy: string;
	readonly decisionNote: string;
}

export interface EgressApprovalInput {
	readonly id: string;
	readonly sandboxId: string;
	readonly targetHost: string;
	readonly port: number;
	readonly reason: string;
	readonly policyChunk: string;
}

export interface DecideEgressInput {
	readonly id: string;
	readonly decision: "approved" | "denied";
	readonly inputKind: ApprovalInputKind;
	readonly decidedBy: string;
	readonly note: string;
}

export type DecideEgressResult =
	| { readonly allowed: true; readonly approvals: readonly EgressApprovalRequest[]; readonly reason: string }
	| { readonly allowed: false; readonly approvals: readonly EgressApprovalRequest[]; readonly reason: string };

export interface SlackBlockKitButton {
	readonly type: "button";
	readonly action_id: "approve_egress" | "deny_egress";
	readonly style: "primary" | "danger";
	readonly text: { readonly type: "plain_text"; readonly text: string };
	readonly value: string;
}

export interface SlackBlockKitPayload {
	readonly text: string;
	readonly blocks: readonly Record<string, unknown>[];
}

function stripControl(value: string, max: number): string {
	let out = "";
	let lastWasSpace = false;
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) {
			if (!lastWasSpace) {
				out += " ";
				lastWasSpace = true;
			}
		} else {
			out += value[i];
			lastWasSpace = false;
		}
	}
	return out.trim().slice(0, max);
}

/** Validate a Slack channel identifier (`C...`, `G...`, or `D...`). */
export function isValidSlackChannelId(channelId: string): boolean {
	return SLACK_CHANNEL_ID_RE.test(channelId.trim());
}

/** Validate a bare hostname (no scheme, path, whitespace, or embedded credentials). */
export function isValidTargetHost(host: string): boolean {
	const trimmed = host.trim();
	if (trimmed.length === 0 || trimmed.length > 253) return false;
	if (trimmed.startsWith(".") || trimmed.endsWith(".") || trimmed.includes("..")) return false;
	return HOST_RE.test(trimmed);
}

/** Add or update a Slack channel binding, validating channel ID and capping count. */
export function upsertChannelBinding(
	existing: readonly ChannelBinding[],
	input: ChannelBindingInput,
): readonly ChannelBinding[] {
	const id = input.id.trim();
	const channelId = input.channelId.trim().toUpperCase();
	const label = stripControl(input.label, 64);

	if (!ID_RE.test(id)) {
		throw new Error(`Invalid binding id: ${id}`);
	}
	if (!isValidSlackChannelId(channelId)) {
		throw new Error(`Invalid Slack channel ID: ${channelId}`);
	}
	if (label.length === 0) {
		throw new Error("Channel label must not be empty.");
	}

	const next: ChannelBinding = { id, channelId, label, domain: input.domain, mode: input.mode };
	const filtered = existing.filter((entry) => entry.id !== id && entry.channelId !== channelId);
	return [next, ...filtered].slice(0, MAX_CHANNEL_BINDINGS);
}

/** Queue a pending OpenShell network-egress approval request. */
export function enqueueEgressApproval(
	existing: readonly EgressApprovalRequest[],
	input: EgressApprovalInput,
): readonly EgressApprovalRequest[] {
	const id = input.id.trim();
	const sandboxId = stripControl(input.sandboxId, 64);
	const targetHost = input.targetHost.trim().toLowerCase();
	const reason = stripControl(input.reason, 200);
	const policyChunk = stripControl(input.policyChunk, 400);

	if (!ID_RE.test(id)) {
		throw new Error(`Invalid approval id: ${id}`);
	}
	if (sandboxId.length === 0) {
		throw new Error("Sandbox ID must not be empty.");
	}
	if (!isValidTargetHost(targetHost)) {
		throw new Error(`Invalid target host: ${targetHost}`);
	}
	if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
		throw new Error(`Invalid target port: ${String(input.port)}`);
	}

	const entry: EgressApprovalRequest = {
		id,
		sandboxId,
		targetHost,
		port: input.port,
		reason: reason.length > 0 ? reason : "Network egress denied by sandbox policy.",
		policyChunk: policyChunk.length > 0 ? policyChunk : `allow ${targetHost}:${String(input.port)}`,
		status: "pending",
		decidedBy: "",
		decisionNote: "",
	};
	const filtered = existing.filter((item) => item.id !== id);
	return [entry, ...filtered].slice(0, MAX_EGRESS_APPROVALS);
}

/** Apply a fail-closed consent decision to a queued egress approval request. */
export function decideEgressApproval(
	existing: readonly EgressApprovalRequest[],
	input: DecideEgressInput,
): DecideEgressResult {
	const target = existing.find((item) => item.id === input.id);
	if (!target) {
		return { allowed: false, approvals: existing, reason: `Approval request not found: ${input.id}` };
	}
	if (input.inputKind === "spoken") {
		return {
			allowed: false,
			approvals: existing,
			reason: "Spoken turns carry no authority over OpenShell egress approvals.",
		};
	}
	if (input.decision === "approved" && input.inputKind !== "click") {
		return {
			allowed: false,
			approvals: existing,
			reason: "Egress approvals require an explicit click confirmation (Block Kit button or Pi Roam UI).",
		};
	}
	if (target.status !== "pending") {
		return {
			allowed: false,
			approvals: existing,
			reason: `Approval request ${target.id} is already ${target.status}.`,
		};
	}

	const decidedBy = stripControl(input.decidedBy, 64) || "operator";
	const decisionNote = stripControl(input.note, 200);
	const updated = existing.map((item) =>
		item.id === input.id
			? {
					...item,
					status: input.decision,
					decidedBy,
					decisionNote,
				}
			: item,
	);
	return {
		allowed: true,
		approvals: updated,
		reason: `${input.decision === "approved" ? "Approved" : "Denied"} ${target.targetHost}:${String(target.port)} via ${input.inputKind}.`,
	};
}

/** Build a deterministic Slack Block Kit approval message for an OpenShell egress denial. */
export function buildApprovalBlockKit(request: EgressApprovalRequest): SlackBlockKitPayload {
	const fallback = `OpenShell egress request ${request.id}: ${request.sandboxId} -> ${request.targetHost}:${String(request.port)}`;
	const buttons: readonly SlackBlockKitButton[] = [
		{
			type: "button",
			action_id: "approve_egress",
			style: "primary",
			text: { type: "plain_text", text: "Approve" },
			value: request.id,
		},
		{
			type: "button",
			action_id: "deny_egress",
			style: "danger",
			text: { type: "plain_text", text: "Deny" },
			value: request.id,
		},
	];
	return {
		text: fallback,
		blocks: [
			{
				type: "header",
				text: { type: "plain_text", text: "OpenShell Egress Approval" },
			},
			{
				type: "section",
				fields: [
					{ type: "mrkdwn", text: `*Sandbox*\n\`${request.sandboxId}\`` },
					{ type: "mrkdwn", text: `*Destination*\n\`${request.targetHost}:${String(request.port)}\`` },
					{ type: "mrkdwn", text: `*Status*\n${request.status}` },
					{ type: "mrkdwn", text: `*Request ID*\n\`${request.id}\`` },
				],
			},
			{
				type: "section",
				text: {
					type: "mrkdwn",
					text: `*Reason:* ${request.reason}\n*Draft policy:*\n\`\`\`\n${request.policyChunk}\n\`\`\``,
				},
			},
			{
				type: "actions",
				block_id: `egress_approval_${request.id}`,
				elements: buttons,
			},
		],
	};
}
