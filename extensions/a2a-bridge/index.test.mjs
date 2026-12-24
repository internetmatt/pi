import assert from "node:assert/strict";
import { test } from "node:test";
import { createA2aBridgeExtension, startA2aServer, timingSafeBearerMatch } from "./index.mjs";

test("rejects missing token by default and hashes tokens before comparison", async () => {
	assert.equal(timingSafeBearerMatch("Bearer test-token", "test-token"), true);
	assert.equal(timingSafeBearerMatch("Bearer wrong", "test-token"), false);
	assert.equal(timingSafeBearerMatch(undefined, ""), false);
	await assert.rejects(() => startA2aServer({ host: "127.0.0.1", port: 0, token: "" }), /PI_A2A_TOKEN/);
});

test("enforces bearer auth, JSON content-type, body cap, origin block, and consent gate", async () => {
	const received = [];
	const srv = await startA2aServer({
		host: "127.0.0.1",
		port: 0,
		token: "test-token",
		confirmMessage: async (text) => text !== "deny-me",
		onMessage: async (text) => received.push(text),
	});
	try {
		const res401 = await fetch(`${srv.url}/a2a`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
		});
		assert.equal(res401.status, 401);

		const res403Origin = await fetch(`${srv.url}/a2a`, {
			method: "POST",
			headers: { authorization: "Bearer test-token", "content-type": "application/json", origin: "https://evil.example" },
			body: "{}",
		});
		assert.equal(res403Origin.status, 403);

		const res415 = await fetch(`${srv.url}/a2a`, {
			method: "POST",
			headers: { authorization: "Bearer test-token", "content-type": "text/plain" },
			body: "hello",
		});
		assert.equal(res415.status, 415);

		const res413 = await fetch(`${srv.url}/a2a`, {
			method: "POST",
			headers: { authorization: "Bearer test-token", "content-type": "application/json" },
			body: JSON.stringify({ data: "x".repeat(1024 * 1024 + 32) }),
		});
		assert.equal(res413.status, 413);

		const resDenied = await fetch(`${srv.url}/a2a`, {
			method: "POST",
			headers: { authorization: "Bearer test-token", "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "message/send", params: { message: { parts: [{ kind: "text", text: "deny-me" }] } } }),
		});
		assert.equal(resDenied.status, 403);

		const resOk = await fetch(`${srv.url}/a2a`, {
			method: "POST",
			headers: { authorization: "Bearer test-token", "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "message/send", params: { message: { parts: [{ kind: "text", text: "hello" }] } } }),
		});
		assert.equal(resOk.status, 200);
		assert.deepEqual(received, ["hello"]);
	} finally {
		await srv.close();
	}
});

test("extension queues inbound messages with deliverAs followUp", async () => {
	const sent = [];
	const commands = new Map();
	const handlers = new Map();
	const pi = {
		on: (e, fn) => handlers.set(e, fn),
		registerCommand: (n, def) => commands.set(n, def),
		sendUserMessage: (text, opts) => sent.push({ text, opts }),
	};
	const ctx = { ui: { confirm: async () => true, setStatus: () => {}, notify: () => {} } };
	createA2aBridgeExtension({ PI_A2A_TOKEN: "test-token", PI_A2A_HOST: "127.0.0.1" })(pi);
	await commands.get("a2a").handler("start 0", ctx);
	try {
		const statusNotes = [];
		ctx.ui.notify = (msg) => statusNotes.push(msg);
		await commands.get("a2a").handler("status", ctx);
		const url = statusNotes[0].match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
		assert.ok(url);
		await fetch(`${url}/a2a`, {
			method: "POST",
			headers: { authorization: "Bearer test-token", "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "message/send", params: { message: { parts: [{ kind: "text", text: "queued" }] } } }),
		});
		assert.deepEqual(sent, [{ text: "queued", opts: { deliverAs: "followUp" } }]);
	} finally {
		await handlers.get("session_shutdown")({}, ctx);
	}
});
