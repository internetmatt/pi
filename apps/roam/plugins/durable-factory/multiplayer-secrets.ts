// Work-safe 1Password / external-vault secret-role checks and Tailscale/VPN multiplayer room guards.

export type SecretRole = "consumer-read" | "identity-reader" | "identity-writer";
export type SecretNamespace = "app" | "identities";
export type PeerNetworkKind = "tailscale" | "vpn" | "loopback";
export type RoomRole = "owner" | "contributor" | "reviewer" | "observer";

export interface OnePasswordReference {
	readonly vault: string;
	readonly item: string;
	readonly field: string;
}

export interface PeerIdentity {
	readonly network: PeerNetworkKind;
	readonly peerId: string;
	readonly userId: string;
	readonly deviceId: string;
}

export type ClaimResult =
	| { readonly kind: "claimed"; readonly taskId: string; readonly holderUserId: string; readonly expiresAt: number }
	| { readonly kind: "denied"; readonly reason: string };

export type ApproveResult =
	| { readonly kind: "approved"; readonly proposalId: string; readonly verifierUserId: string }
	| { readonly kind: "denied"; readonly reason: string };

/** Parses a strict `op://<vault>/<item>/<field>` reference. */
export function parseOnePasswordUri(uri: string): OnePasswordReference {
	const trimmed = uri.trim();
	if (!trimmed.startsWith("op://")) {
		throw new Error("invalid_op_uri:missing_scheme");
	}
	const parts = trimmed.slice("op://".length).split("/");
	if (parts.length !== 3 || parts.some((part) => !part.trim())) {
		throw new Error("invalid_op_uri:expected_vault_item_field");
	}
	return {
		vault: parts[0]!.trim(),
		item: parts[1]!.trim(),
		field: parts[2]!.trim(),
	};
}

/** Enforces external-vault / 1Password least-privilege role separation. */
export function assertSecretRoleAccess(
	role: SecretRole,
	operation: "read" | "write",
	namespace: SecretNamespace,
): void {
	const allowed =
		(role === "consumer-read" && operation === "read" && namespace === "app") ||
		(role === "identity-reader" && operation === "read" && namespace === "identities") ||
		(role === "identity-writer" && operation === "write" && namespace === "identities");
	if (!allowed) {
		throw new Error(`secret_role_denied:${role}:${operation}:${namespace}`);
	}
}

/** Manages Tailscale/VPN peer admission, task leases, and independent approvals in a multiplayer room. */
export class MultiplayerRoomGuard {
	private readonly allowedNetworks: readonly PeerNetworkKind[];
	private readonly members = new Map<string, RoomRole>();
	private readonly leases = new Map<string, { holderUserId: string; expiresAt: number }>();

	constructor(allowedNetworks: readonly PeerNetworkKind[], ownerUserId: string) {
		this.allowedNetworks = allowedNetworks;
		this.members.set(ownerUserId, "owner");
	}

	/** Adds or updates a member's room role. */
	addMember(userId: string, role: RoomRole): void {
		this.members.set(userId, role);
	}

	/** Attempts an atomic task lease claim for an admitted peer. */
	claimTask(taskId: string, peer: PeerIdentity, leaseSeconds: number, nowEpochSeconds: number): ClaimResult {
		const role = this.members.get(peer.userId);
		if (!role) return { kind: "denied", reason: "not_a_room_member" };
		if (!this.allowedNetworks.includes(peer.network)) {
			return { kind: "denied", reason: `network_not_allowed:${peer.network}` };
		}
		if (role !== "owner" && role !== "contributor") {
			return { kind: "denied", reason: `role_cannot_claim:${role}` };
		}
		const existing = this.leases.get(taskId);
		if (existing && nowEpochSeconds < existing.expiresAt) {
			return { kind: "denied", reason: `lease_held_by:${existing.holderUserId}` };
		}
		const expiresAt = nowEpochSeconds + leaseSeconds;
		this.leases.set(taskId, { holderUserId: peer.userId, expiresAt });
		return { kind: "claimed", taskId, holderUserId: peer.userId, expiresAt };
	}

	/** Enforces independent verifier approval (`builder !== verifier`). */
	approveProposal(proposalId: string, builderUserId: string, verifierPeer: PeerIdentity): ApproveResult {
		const role = this.members.get(verifierPeer.userId);
		if (!role) return { kind: "denied", reason: "not_a_room_member" };
		if (!this.allowedNetworks.includes(verifierPeer.network)) {
			return { kind: "denied", reason: `network_not_allowed:${verifierPeer.network}` };
		}
		if (role !== "owner" && role !== "reviewer") {
			return { kind: "denied", reason: `role_cannot_approve:${role}` };
		}
		if (verifierPeer.userId.toLowerCase() === builderUserId.toLowerCase()) {
			return { kind: "denied", reason: "independent_verifier_required" };
		}
		return { kind: "approved", proposalId, verifierUserId: verifierPeer.userId };
	}
}
