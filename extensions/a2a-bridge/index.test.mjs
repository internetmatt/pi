import assert from "node:assert/strict";
import net from "node:net";
import { test } from "node:test";
import { createA2aBridgeExtension, createA2aRequestHandler, startA2aServer, timingSafeBearerMatch } from "./index.mjs";

async function invokeHandler(handler, { method = "GET", url = "/", headers = {}, body = "" }) {
	const buf = typeof body === "string" ? Buffer.from(body, "utf8") : body;
	const req = {
		method,
		url,
		headers: { host: "127.0.0.1:4321", ...headers },
		async *[Symbol.asyncIterator]() {
			if (buf.length > 0) yield buf;
		},
	};
	let status = 200;
	let responseHeaders = {};
	let raw = "";
	const res = {
		writeHead(code, hdrs) {
			status = code;
			responseHeaders = hdrs || {};
		},
		end(chunk) {
			if (chunk !== undefined) raw += String(chunk);
		},
	};
	await handler(req, res);
	return { status, headers: responseHeaders, body: raw, json: raw ? JSON.parse(raw) : null };
}

test("rejects missing token by default and hashes tokens before comparison", async () => {
	assert.equal(timingSafeBearerMatch("Bearer test-token", "test-token"), true);
	assert.equal(timingSafeBearerMatch("Bearer wrong", "test-token"), false);
	assert.equal(timingSafeBearerMatch(undefined, ""), false);
	await assert.rejects(() => startA2aServer({ host: "127.0.0.1", port: 0, token: "" }), /PI_A2A_TOKEN/);
});

test("enforces host/origin block, bearer auth, JSON content-type, body cap, consent gate, and discovery", async () => {
	const received = [];
	const handler = createA2aRequestHandler({
		host: "127.0.0.1",
		port: 4321,
		token: "test-token",
		confirmMessage: async (text) => text !== "deny-me",
		onMessage: async (text) => received.push(text),
	});

	const res403Host = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "evil.example" },
	});
	assert.equal(res403Host.status, 403);

	const resCard = await invokeHandler(handler, { method: "GET", url: "/.well-known/agent.json" });
	assert.equal(resCard.status, 200);
	assert.equal(resCard.json.url, "http://127.0.0.1:4321/a2a");

	const resCatalog = await invokeHandler(handler, { method: "GET", url: "/.well-known/ai-catalog.json" });
	assert.equal(resCatalog.status, 200);
	assert.equal(resCatalog.json.agents[0].endpoint, "http://127.0.0.1:4321/a2a");

	const res401 = await invokeHandler(handler, {
		method: "POST",
		url: "/a2a",
		headers: { "content-type": "application/json" },
		body: "{}",
	});
	assert.equal(res401.status, 401);

	const res403Origin = await invokeHandler(handler, {
		method: "POST",
		url: "/a2a",
		headers: { authorization: "Bearer test-token", "content-type": "application/json", origin: "https://evil.example" },
		body: "{}",
	});
	assert.equal(res403Origin.status, 403);

	const res415 = await invokeHandler(handler, {
		method: "POST",
		url: "/a2a",
		headers: { authorization: "Bearer test-token", "content-type": "text/plain" },
		body: "hello",
	});
	assert.equal(res415.status, 415);

	const res413 = await invokeHandler(handler, {
		method: "POST",
		url: "/a2a",
		headers: { authorization: "Bearer test-token", "content-type": "application/json" },
		body: JSON.stringify({ data: "x".repeat(1024 * 1024 + 32) }),
	});
	assert.equal(res413.status, 413);

	const resDenied = await invokeHandler(handler, {
		method: "POST",
		url: "/a2a",
		headers: { authorization: "Bearer test-token", "content-type": "application/json" },
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "message/send",
			params: { message: { parts: [{ kind: "text", text: "deny-me" }] } },
		}),
	});
	assert.equal(resDenied.status, 403);

	const resOk = await invokeHandler(handler, {
		method: "POST",
		url: "/a2a",
		headers: { authorization: "Bearer test-token", "content-type": "application/json" },
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 2,
			method: "message/send",
			params: { message: { parts: [{ kind: "text", text: "hello" }] } },
		}),
	});
	assert.equal(resOk.status, 200);
	assert.deepEqual(received, ["hello"]);
});

test("extension queues inbound messages with deliverAs followUp", async () => {
	const sent = [];
	const commands = new Map();
	const handlers = new Map();
	let activeHandler = null;
	let closed = false;
	const pi = {
		on: (e, fn) => handlers.set(e, fn),
		registerCommand: (n, def) => commands.set(n, def),
		sendUserMessage: (text, opts) => sent.push({ text, opts }),
	};
	const ctx = { ui: { confirm: async () => true, setStatus: () => {}, notify: () => {} } };
	createA2aBridgeExtension(
		{ PI_A2A_TOKEN: "test-token", PI_A2A_HOST: "127.0.0.1" },
		{
			serverFactory: async (opts) => {
				activeHandler = createA2aRequestHandler({ ...opts, port: 4321 });
				return {
					host: opts.host,
					port: 4321,
					url: `http://${opts.host}:4321`,
					close: async () => {
						closed = true;
					},
				};
			},
		},
	)(pi);

	await commands.get("a2a").handler("start 0", ctx);
	try {
		const res = await invokeHandler(activeHandler, {
			method: "POST",
			url: "/a2a",
			headers: { authorization: "Bearer test-token", "content-type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 3,
				method: "message/send",
				params: { message: { parts: [{ kind: "text", text: "queued" }] } },
			}),
		});
		assert.equal(res.status, 200);
		assert.deepEqual(sent, [{ text: "queued", opts: { deliverAs: "followUp" } }]);
	} finally {
		await handlers.get("session_shutdown")({}, ctx);
	}
	assert.equal(closed, true);
});

test("handles aborted request streams gracefully without throwing", async () => {
	const handler = createA2aRequestHandler({
		host: "127.0.0.1",
		port: 4321,
		token: "test-token",
	});
	const req = {
		method: "POST",
		url: "/a2a",
		headers: { host: "127.0.0.1:4321", authorization: "Bearer test-token", "content-type": "application/json" },
		async *[Symbol.asyncIterator]() {
			yield Buffer.from('{"jsonrpc":"2.0"', "utf8");
			const err = new Error("read ECONNRESET");
			err.code = "ECONNRESET";
			throw err;
		},
	};
	let status = 0;
	let raw = "";
	const res = {
		headersSent: false,
		writableEnded: false,
		destroyed: false,
		writeHead(code) {
			status = code;
			this.headersSent = true;
		},
		end(chunk) {
			if (chunk !== undefined) raw += String(chunk);
			this.writableEnded = true;
		},
	};
	await handler(req, res);
	assert.equal(status, 400);
	assert.deepEqual(JSON.parse(raw), { error: "request_aborted" });

	const live = await startA2aServer({ host: "127.0.0.1", port: 0, token: "test-token" });
	try {
		await new Promise((resolve) => {
			const socket = net.createConnection({ host: "127.0.0.1", port: live.port }, () => {
				socket.write(
					`POST /a2a HTTP/1.1\r\nHost: 127.0.0.1:${live.port}\r\nAuthorization: Bearer test-token\r\nContent-Type: application/json\r\nContent-Length: 200\r\n\r\n{"partial":`,
				);
				setTimeout(() => {
					socket.destroy();
					resolve();
				}, 20);
			});
			socket.on("error", () => resolve());
		});
		const health = await fetch(`http://127.0.0.1:${live.port}/.well-known/agent.json`);
		assert.equal(health.status, 200);
	} finally {
		await live.close();
	}
});

test("supports wildcard bind host with loopback, publicUrl, and allowedHosts", async () => {
	const handler = createA2aRequestHandler({
		host: "0.0.0.0",
		port: 4321,
		publicUrl: "https://agent.example.test",
		allowedHosts: ["internal.example.test:4321"],
		token: "test-token",
	});

	const loopback = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "127.0.0.1:4321" },
	});
	assert.equal(loopback.status, 200);
	assert.equal(loopback.json.url, "https://agent.example.test/a2a");

	const pub = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "agent.example.test" },
	});
	assert.equal(pub.status, 200);

	const extra = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "internal.example.test:4321" },
	});
	assert.equal(extra.status, 200);

	const evil = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "evil.example" },
	});
	assert.equal(evil.status, 403);

	const wildcardNoPublic = createA2aRequestHandler({
		host: "0.0.0.0",
		port: 4321,
		token: "test-token",
	});
	const card = await invokeHandler(wildcardNoPublic, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "127.0.0.1:4321" },
	});
	assert.equal(card.status, 200);
	assert.equal(card.json.url, "http://127.0.0.1:4321/a2a");
});

test("preserves bare IPv6 bind addresses when normalizing hosts", async () => {
	const handler = createA2aRequestHandler({
		host: "::1",
		port: 8787,
		token: "test-token",
	});

	const bracketed = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "[::1]:8787" },
	});
	assert.equal(bracketed.status, 200);

	const bare = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "::1" },
	});
	assert.equal(bare.status, 200);

	const evil = await invokeHandler(handler, {
		method: "GET",
		url: "/.well-known/agent.json",
		headers: { host: "evil.example" },
	});
	assert.equal(evil.status, 403);
});
