/**
 * otlp-http — zero-dependency OTLP/HTTP log exporter for Pi turn & tool events.
 * No-ops unless OTEL_EXPORTER_OTLP_LOGS_ENDPOINT or OTEL_EXPORTER_OTLP_ENDPOINT is set.
 * Requires HTTPS for non-loopback endpoints, omits host.name unless OTEL_PI_INCLUDE_HOST=1,
 * and never exports prompts, tool arguments, tool results, or working directories.
 */
import os from "node:os";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const RESERVED_HEADERS = new Set(["content-type", "host", "content-length"]);

export function isAllowedOtlpEndpoint(endpoint) {
	if (!endpoint) return false;
	try {
		const parsed = new URL(endpoint);
		if (parsed.username || parsed.password) return false;
		if (parsed.protocol === "https:") return true;
		if (parsed.protocol === "http:") {
			const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
			return LOOPBACK_HOSTS.has(host);
		}
		return false;
	} catch {
		return false;
	}
}

export function resolveOtlpConfig(env = process.env) {
	const explicit = env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;
	const base = env.OTEL_EXPORTER_OTLP_ENDPOINT;
	const endpoint = explicit || (base ? `${base.replace(/\/+$/, "")}/v1/logs` : "");
	const serviceName = env.OTEL_SERVICE_NAME || "pi-coding-agent";
	const includeHost = env.OTEL_PI_INCLUDE_HOST === "1";
	const headers = { "content-type": "application/json" };
	if (env.OTEL_EXPORTER_OTLP_HEADERS) {
		for (const pair of env.OTEL_EXPORTER_OTLP_HEADERS.split(",")) {
			const idx = pair.indexOf("=");
			if (idx <= 0) continue;
			const key = pair.slice(0, idx).trim().toLowerCase();
			const value = pair.slice(idx + 1).trim();
			if (!key || RESERVED_HEADERS.has(key)) continue;
			headers[key] = value;
		}
	}
	return { endpoint, serviceName, includeHost, headers };
}

export function buildOtlpLogPayload({
	serviceName,
	eventName,
	includeHost = false,
	attributes = {},
	timeUnixNano = BigInt(Date.now()) * 1_000_000n,
}) {
	const toAttr = ([key, value]) => ({
		key,
		value:
			typeof value === "number"
				? { doubleValue: value }
				: typeof value === "boolean"
					? { boolValue: value }
					: { stringValue: String(value ?? "") },
	});
	const resourceAttributes = [{ key: "service.name", value: { stringValue: serviceName } }];
	if (includeHost) {
		resourceAttributes.push({ key: "host.name", value: { stringValue: os.hostname() } });
	}
	return {
		resourceLogs: [
			{
				resource: { attributes: resourceAttributes },
				scopeLogs: [
					{
						scope: { name: "@internetmatt/pi-extensions.otlp-http", version: "0.1.0" },
						logRecords: [
							{
								timeUnixNano: String(timeUnixNano),
								severityText: "INFO",
								body: { stringValue: eventName },
								attributes: Object.entries(attributes).map(toAttr),
							},
						],
					},
				],
			},
		],
	};
}

export function createOtlpHttpExtension(deps = {}) {
	const env = deps.env ?? process.env;
	const fetchImpl = deps.fetch ?? fetch;

	return function otlpHttpExtension(pi) {
		const cfg = resolveOtlpConfig(env);
		if (!cfg.endpoint || !isAllowedOtlpEndpoint(cfg.endpoint)) return;

		const emit = async (eventName, attributes = {}) => {
			try {
				await fetchImpl(cfg.endpoint, {
					method: "POST",
					headers: cfg.headers,
					body: JSON.stringify(
						buildOtlpLogPayload({
							serviceName: cfg.serviceName,
							includeHost: cfg.includeHost,
							eventName,
							attributes,
						}),
					),
					signal: AbortSignal.timeout(3000),
				});
			} catch {
				// Telemetry must never block or fail the agent loop.
			}
		};

		pi.on("turn_start", (ev) => {
			void emit("pi.turn.start", { turnIndex: ev?.turnIndex ?? 0 });
		});
		pi.on("turn_end", (ev) => {
			void emit("pi.turn.end", { turnIndex: ev?.turnIndex ?? 0 });
		});
		pi.on("tool_execution_start", (ev) => {
			void emit("pi.tool.start", { toolName: ev?.toolName ?? "unknown" });
		});
		pi.on("tool_execution_end", (ev) => {
			void emit("pi.tool.end", { toolName: ev?.toolName ?? "unknown", isError: Boolean(ev?.isError) });
		});
	};
}

export default createOtlpHttpExtension();
