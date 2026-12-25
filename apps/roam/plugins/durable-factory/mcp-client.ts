// Portable Streamable HTTP MCP 2.0 client with OAuth device-code initiation.

export type FetchLike = (
	url: string,
	init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{
	readonly ok: boolean;
	readonly status: number;
	json(): Promise<unknown>;
}>;

export interface DurableMcpClientConfig {
	readonly baseUrl: string;
	readonly sessionToken?: string;
	readonly fetchImpl?: FetchLike;
}

export interface DeviceCodeStartResponse {
	readonly deviceCode: string;
	readonly userCode: string;
	readonly verificationUri: string;
	readonly expiresAtEpochSeconds: number;
}

/** Sends device-auth and JSON-RPC 2.0 calls to a Durable MCP 2.0 Hub. */
export class DurableMcpClient {
	private readonly baseUrl: string;
	private readonly sessionToken: string | undefined;
	private readonly fetchImpl: FetchLike;
	private nextId = 1;

	constructor(config: DurableMcpClientConfig) {
		this.baseUrl = config.baseUrl.replace(/\/+$/, "");
		this.sessionToken = config.sessionToken;
		this.fetchImpl = config.fetchImpl ?? (globalThis.fetch as FetchLike);
	}

	/** Starts OAuth 2.1 device authorization for a principal and device. */
	async startDeviceLogin(input: {
		readonly principalKind: "user" | "device" | "node" | "fleet" | "agent" | "entity";
		readonly principalId: string;
		readonly deviceId: string;
		readonly requestedTools: readonly string[];
		readonly requestedResourcePrefixes: readonly string[];
	}): Promise<DeviceCodeStartResponse> {
		const res = await this.fetchImpl(`${this.baseUrl}/oauth/device/code`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(input),
		});
		if (!res.ok) {
			throw new Error(`mcp_device_code_failed:${res.status}`);
		}
		return (await res.json()) as DeviceCodeStartResponse;
	}

	/** Invokes a tool on the MCP 2.0 Streamable HTTP endpoint. */
	async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
		const headers: Record<string, string> = { "content-type": "application/json" };
		if (this.sessionToken) {
			headers.authorization = `Bearer ${this.sessionToken}`;
		}
		const id = this.nextId;
		this.nextId += 1;
		const res = await this.fetchImpl(`${this.baseUrl}/mcp`, {
			method: "POST",
			headers,
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method: "tools/call",
				params: { name, arguments: args },
			}),
		});
		if (!res.ok) {
			throw new Error(`mcp_http_failed:${res.status}`);
		}
		return res.json();
	}

	/** Reads a resource URI (`skills://`, `scenarios://`, `files://`, `state://`). */
	async readResource(uri: string): Promise<unknown> {
		const headers: Record<string, string> = { "content-type": "application/json" };
		if (this.sessionToken) {
			headers.authorization = `Bearer ${this.sessionToken}`;
		}
		const id = this.nextId;
		this.nextId += 1;
		const res = await this.fetchImpl(`${this.baseUrl}/mcp`, {
			method: "POST",
			headers,
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method: "resources/read",
				params: { uri },
			}),
		});
		if (!res.ok) {
			throw new Error(`mcp_http_failed:${res.status}`);
		}
		return res.json();
	}
}
