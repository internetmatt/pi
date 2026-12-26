/**
 * a2a-bridge — hardened JSON-RPC A2A HTTP bridge for Pi.
 *
 * Security defaults:
 * - Requires a Bearer token (SHA-256 hashed before timingSafeEqual) unless caller
 *   explicitly opts in to `allowUnauthenticatedLoopback: true` on loopback only.
 * - Enforces Content-Type: application/json (415) and 1 MiB body limit (413).
 * - Rejects cross-origin browser requests and invalid Host headers (CSRF / DNS rebinding).
 * - Gates inbound turns through explicit consent (`confirmMessage` or `PI_A2A_AUTO_ACCEPT=1`).
 * - Passes `{ deliverAs: "followUp" }` to `pi.sendUserMessage()` so streaming turns queue cleanly.
 */
import crypto from "node:crypto";
import http from "node:http";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const MAX_BODY_BYTES = 1024 * 1024;

export function isLoopbackHost(host) {
	const normalized = String(host || "").replace(/^\[|\]$/g, "").toLowerCase();
	return LOOPBACK_HOSTS.has(normalized);
}

export function isValidPort(port) {
	return Number.isInteger(port) && port >= 0 && port <= 65535;
}

export function isSafePublicUrl(url) {
	if (!url) return true;
	try {
		const parsed = new URL(url);
		return (parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password;
	} catch {
		return false;
	}
}

export function timingSafeBearerMatch(authHeader, expectedToken) {
	if (!expectedToken) return false;
	if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) return false;
	const provided = authHeader.slice(7).trim();
	const a = crypto.createHash("sha256").update(provided, "utf8").digest();
	const b = crypto.createHash("sha256").update(expectedToken, "utf8").digest();
	return crypto.timingSafeEqual(a, b);
}

function normalizeHostname(raw) {
	const value = String(raw || "").trim().toLowerCase();
	if (!value) return "";
	const bracketed = value.match(/^\[([^\]]+)\](?::\d+)?$/);
	if (bracketed) return bracketed[1];
	if ((value.match(/:/g) || []).length > 1) return value;
	return value.replace(/:\d+$/, "");
}

function isWildcardHost(host) {
	const normalized = normalizeHostname(host);
	return normalized === "" || normalized === "0.0.0.0" || normalized === "::";
}

function parseAllowedHosts(raw) {
	if (Array.isArray(raw)) return raw.map(normalizeHostname).filter(Boolean);
	if (typeof raw === "string") return raw.split(",").map(normalizeHostname).filter(Boolean);
	return [];
}

function buildAllowedHostSet(boundHost, publicUrl, allowedHosts = []) {
	const allowed = new Set();
	if (isWildcardHost(boundHost)) {
		for (const h of LOOPBACK_HOSTS) allowed.add(h);
	} else {
		const normalized = normalizeHostname(boundHost);
		if (normalized) allowed.add(normalized);
		if (isLoopbackHost(normalized)) {
			for (const h of LOOPBACK_HOSTS) allowed.add(h);
		}
	}
	if (publicUrl) {
		try {
			const parsed = new URL(publicUrl);
			const h = normalizeHostname(parsed.hostname);
			if (h) allowed.add(h);
		} catch {
			// Invalid publicUrl is rejected by startA2aServer.
		}
	}
	for (const h of parseAllowedHosts(allowedHosts)) {
		allowed.add(h);
	}
	return allowed;
}

function isAllowedHostHeader(hostHeader, allowedHostSet) {
	if (!hostHeader) return false;
	const hostname = normalizeHostname(hostHeader);
	return allowedHostSet.has(hostname);
}

export function buildAgentCard({ name = "Pi Agent", url, skills = [] }) {
	return {
		name,
		url,
		protocolVersion: "0.3.0",
		capabilities: { streaming: false, pushNotifications: false },
		skills,
	};
}

export function buildAiCatalog({ name = "Pi Agent", url, skills = [] }) {
	return {
		schemaVersion: "1.0",
		agents: [{ name, endpoint: url, protocol: "a2a", skills }],
	};
}

async function readBoundedJson(req, maxBytes) {
	const chunks = [];
	let total = 0;
	try {
		for await (const chunk of req) {
			total += chunk.length;
			if (total > maxBytes) return { error: "payload_too_large" };
			chunks.push(chunk);
		}
	} catch {
		return { error: "request_aborted" };
	}
	try {
		return { body: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
	} catch {
		return { error: "invalid_json" };
	}
}

function sendJson(res, status, payload) {
	if (res.writableEnded || res.destroyed) return;
	res.writeHead(status, { "content-type": "application/json" });
	res.end(JSON.stringify(payload));
}

export function createA2aRequestHandler({
	host = "127.0.0.1",
	port = 0,
	getPort = () => port,
	publicUrl,
	allowedHosts = [],
	token = "",
	allowUnauthenticatedLoopback = false,
	name = "Pi Agent",
	getSkills = () => [],
	onMessage,
	confirmMessage,
}) {
	const allowedHostSet = buildAllowedHostSet(host, publicUrl, allowedHosts);
	return async (req, res) => {
		try {
			if (!isAllowedHostHeader(req.headers.host, allowedHostSet)) {
				sendJson(res, 403, { error: "forbidden_host" });
				return;
			}
			if (req.headers.origin) {
				sendJson(res, 403, { error: "cross_origin_denied" });
				return;
			}

			const urlPath = (req.url || "/").split("?")[0];
			const activePort = getPort();
			const resolvedUrl = publicUrl
				? publicUrl.replace(/\/+$/, "")
				: isWildcardHost(host)
					? `http://${req.headers.host || `127.0.0.1:${activePort}`}`
					: `http://${host}:${activePort}`;

			if (req.method === "GET" && urlPath === "/.well-known/agent.json") {
				sendJson(res, 200, buildAgentCard({ name, url: `${resolvedUrl}/a2a`, skills: getSkills() }));
				return;
			}
			if (req.method === "GET" && urlPath === "/.well-known/ai-catalog.json") {
				sendJson(res, 200, buildAiCatalog({ name, url: `${resolvedUrl}/a2a`, skills: getSkills() }));
				return;
			}
			if (req.method === "POST" && urlPath === "/a2a") {
				const authed = token
					? timingSafeBearerMatch(req.headers.authorization, token)
					: allowUnauthenticatedLoopback && isLoopbackHost(host);
				if (!authed) {
					sendJson(res, 401, { error: "unauthorized" });
					return;
				}
				const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
				if (contentType !== "application/json") {
					sendJson(res, 415, { error: "unsupported_media_type" });
					return;
				}
				const parsed = await readBoundedJson(req, MAX_BODY_BYTES);
				if (parsed.error === "payload_too_large") {
					sendJson(res, 413, { error: "payload_too_large" });
					return;
				}
				if (parsed.error === "request_aborted") {
					sendJson(res, 400, { error: "request_aborted" });
					return;
				}
				if (parsed.error) {
					sendJson(res, 400, { error: "invalid_json" });
					return;
				}
				const body = parsed.body;
				const id = body?.id ?? null;
				if (body?.method !== "message/send") {
					sendJson(res, 400, { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
					return;
				}
				const parts = Array.isArray(body?.params?.message?.parts) ? body.params.message.parts : [];
				const text = parts
					.filter((p) => p?.kind === "text" || typeof p?.text === "string")
					.map((p) => p.text)
					.join("\n")
					.trim();
				if (!text) {
					sendJson(res, 400, { jsonrpc: "2.0", id, error: { code: -32602, message: "Missing text part" } });
					return;
				}
				if (confirmMessage) {
					const approved = await confirmMessage(text, body?.params ?? {});
					if (!approved) {
						sendJson(res, 403, { jsonrpc: "2.0", id, error: { code: -32001, message: "Consent denied" } });
						return;
					}
				}
				await onMessage?.(text, body?.params ?? {});
				sendJson(res, 200, { jsonrpc: "2.0", id, result: { status: "accepted" } });
				return;
			}
			sendJson(res, 404, { error: "not_found" });
		} catch {
			if (!res.headersSent && !res.writableEnded && !res.destroyed) {
				sendJson(res, 500, { error: "internal_error" });
			} else if (!res.writableEnded && !res.destroyed) {
				res.end();
			}
		}
	};
}

export async function startA2aServer({
	host = "127.0.0.1",
	port = 0,
	publicUrl,
	allowedHosts = [],
	token = "",
	allowUnauthenticatedLoopback = false,
	name = "Pi Agent",
	getSkills = () => [],
	onMessage,
	confirmMessage,
}) {
	if (!isValidPort(port)) throw new Error(`Invalid A2A port: ${port}`);
	if (!isSafePublicUrl(publicUrl)) throw new Error("A2A publicUrl must be an http(s) URL without credentials");
	if (!token && !(allowUnauthenticatedLoopback && isLoopbackHost(host))) {
		throw new Error("PI_A2A_TOKEN is required to start the A2A bridge");
	}

	let server;
	const handler = createA2aRequestHandler({
		host,
		port,
		getPort: () => {
			const addr = server?.address();
			return typeof addr === "object" && addr ? addr.port : port;
		},
		publicUrl,
		allowedHosts,
		token,
		allowUnauthenticatedLoopback,
		name,
		getSkills,
		onMessage,
		confirmMessage,
	});
	server = http.createServer((req, res) => {
		void handler(req, res).catch(() => {
			if (!res.writableEnded) res.destroy();
		});
	});

	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, () => {
			const addr = server.address();
			const boundPort = typeof addr === "object" && addr ? addr.port : port;
			const advertisedUrl = publicUrl || `http://${isWildcardHost(host) ? "127.0.0.1" : host}:${boundPort}`;
			resolve({
				server,
				host,
				port: boundPort,
				url: advertisedUrl,
				close: () =>
					new Promise((r) => {
						server.closeAllConnections?.();
						server.close(() => r());
					}),
			});
		});
	});
}

export function createA2aBridgeExtension(env = process.env, { serverFactory = startA2aServer } = {}) {
	return function a2aBridgeExtension(pi) {
		let active = null;

		async function start(ctx, overrides = {}) {
			if (active) return active;
			const host = overrides.host || env.PI_A2A_HOST || "127.0.0.1";
			const rawPort = overrides.port ?? env.PI_A2A_PORT ?? 0;
			const port = Number(rawPort);
			if (!isValidPort(port)) throw new Error(`Invalid port: ${rawPort}`);
			const token = overrides.token ?? env.PI_A2A_TOKEN ?? "";
			const autoAccept = env.PI_A2A_AUTO_ACCEPT === "1";
			const publicUrl = overrides.publicUrl || env.PI_A2A_PUBLIC_URL || undefined;
			const allowedHosts = overrides.allowedHosts ?? parseAllowedHosts(env.PI_A2A_ALLOWED_HOSTS);
			active = await serverFactory({
				host,
				port,
				publicUrl,
				allowedHosts,
				token,
				name: env.PI_A2A_NAME || "Pi Agent",
				confirmMessage: autoAccept
					? undefined
					: async (text) => Boolean(await ctx?.ui?.confirm?.("Incoming A2A message", text.slice(0, 240))),
				onMessage: async (text) => {
					pi.sendUserMessage(text, { deliverAs: "followUp" });
				},
			});
			ctx?.ui?.setStatus?.("a2a", `A2A :${active.port}`);
			return active;
		}

		async function stop(ctx) {
			if (!active) return;
			const current = active;
			active = null;
			await current.close();
			ctx?.ui?.setStatus?.("a2a", undefined);
		}

		pi.on("session_start", async (_event, ctx) => {
			if (env.PI_A2A_PORT) {
				try {
					await start(ctx);
				} catch (err) {
					ctx?.ui?.notify?.(`A2A bridge failed to start: ${err.message}`, "warning");
				}
			}
		});
		pi.on("session_shutdown", async (_event, ctx) => {
			await stop(ctx);
		});

		pi.registerCommand("a2a", {
			description: "Control the Pi A2A bridge (status | start [port] | stop)",
			handler: async (args, ctx) => {
				const parts = (typeof args === "string" ? args.trim() : "").split(/\s+/).filter(Boolean);
				const sub = parts[0] || "status";
				if (sub === "start") {
					try {
						const srv = await start(ctx, parts[1] ? { port: Number(parts[1]) } : {});
						ctx?.ui?.notify?.(`A2A bridge listening on ${srv.url}`, "info");
					} catch (err) {
						ctx?.ui?.notify?.(`A2A bridge error: ${err.message}`, "warning");
					}
					return;
				}
				if (sub === "stop") {
					await stop(ctx);
					ctx?.ui?.notify?.("A2A bridge stopped", "info");
					return;
				}
				ctx?.ui?.notify?.(active ? `A2A bridge running at ${active.url}` : "A2A bridge stopped (run /a2a start)", "info");
			},
		});
	};
}

export default createA2aBridgeExtension();
