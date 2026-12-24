import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOtlpLogPayload, createOtlpHttpExtension, isAllowedOtlpEndpoint, resolveOtlpConfig } from "./index.mjs";

test("enforces HTTPS on non-loopback endpoints and blocks reserved header overrides", () => {
	assert.equal(isAllowedOtlpEndpoint("https://collector.example:4318/v1/logs"), true);
	assert.equal(isAllowedOtlpEndpoint("http://127.0.0.1:4318/v1/logs"), true);
	assert.equal(isAllowedOtlpEndpoint("http://collector.example:4318/v1/logs"), false);
	assert.equal(isAllowedOtlpEndpoint("https://user:pass@collector.example/v1/logs"), false);

	const cfg = resolveOtlpConfig({
		OTEL_EXPORTER_OTLP_ENDPOINT: "https://collector.example:4318/",
		OTEL_SERVICE_NAME: "pi-example",
		OTEL_EXPORTER_OTLP_HEADERS: "content-type=text/plain,x-api-key=dummy",
	});
	assert.equal(cfg.endpoint, "https://collector.example:4318/v1/logs");
	assert.equal(cfg.serviceName, "pi-example");
	assert.equal(cfg.includeHost, false);
	assert.equal(cfg.headers["content-type"], "application/json");
	assert.equal(cfg.headers["x-api-key"], "dummy");
});

test("omits host.name by default and emits minimal event attributes only", async () => {
	const payload = buildOtlpLogPayload({ serviceName: "pi-example", eventName: "pi.tool.end", attributes: { toolName: "read", isError: false } });
	assert.deepEqual(payload.resourceLogs[0].resource.attributes.map((a) => a.key), ["service.name"]);

	const calls = [];
	const handlers = new Map();
	const pi = { on: (e, fn) => handlers.set(e, fn) };
	createOtlpHttpExtension({
		env: { OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: "https://collector.example:4318/v1/logs", OTEL_SERVICE_NAME: "pi-example" },
		fetch: async (url, init) => {
			calls.push({ url, body: JSON.parse(init.body) });
			return { ok: true };
		},
	})(pi);
	handlers.get("tool_execution_end")({ toolName: "read", isError: false, args: { secret: "never-sent" } });
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(calls.length, 1);
	assert.equal(JSON.stringify(calls[0].body).includes("never-sent"), false);
});

test("no-ops when endpoint is missing or insecure non-loopback", () => {
	let registered = 0;
	const pi = { on: () => { registered += 1; } };
	createOtlpHttpExtension({ env: {} })(pi);
	createOtlpHttpExtension({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector.example:4318" } })(pi);
	assert.equal(registered, 0);
});
