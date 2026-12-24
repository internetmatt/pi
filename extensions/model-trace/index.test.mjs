import assert from "node:assert/strict";
import { test } from "node:test";
import { buildModelTraceRecord, createModelTraceExtension } from "./index.mjs";

test("detects model mismatch without storing message content", () => {
	const match = buildModelTraceRecord({ requestedModel: "m-a", message: { responseModel: "m-a", content: "secret" } });
	assert.deepEqual(match, { requested: "m-a", reported: "m-a", mismatch: false });

	const mismatch = buildModelTraceRecord({ requestedModel: "m-a", message: { responseModel: "m-b", content: "secret" } });
	assert.deepEqual(mismatch, { requested: "m-a", reported: "m-b", mismatch: true });
	assert.equal("content" in mismatch, false);
});

test("appends trace entry and updates status on assistant message_end", () => {
	const handlers = new Map();
	const entries = [];
	const statuses = [];
	const pi = {
		on: (e, fn) => handlers.set(e, fn),
		appendEntry: (type, data) => entries.push({ type, data }),
	};
	const ctx = {
		model: { id: "m-expected" },
		ui: { setStatus: (k, v) => statuses.push([k, v]) },
	};
	createModelTraceExtension()(pi);
	handlers.get("message_end")({ message: { role: "user", text: "ignored" } }, ctx);
	handlers.get("message_end")({ message: { role: "assistant", responseModel: "m-actual" } }, ctx);
	assert.equal(entries.length, 1);
	assert.equal(entries[0].type, "model-trace");
	assert.equal(entries[0].data.mismatch, true);
	assert.equal(statuses[0][1], "model mismatch: m-actual");
});
