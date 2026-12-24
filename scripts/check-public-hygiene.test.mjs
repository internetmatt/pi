import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadPrivatePatterns, scanBranch, scanCommitMessage, scanFilename, scanLines } from "./check-public-hygiene.mjs";

const LAN_10 = ["10", "0", "0", "42"].join(".");
const LAN_192 = ["192", "168", "1", "10"].join(".");
const LAN_172 = ["172", "16", "5", "4"].join(".");
const CGNAT = ["100", "100", "10", "2"].join(".");
const HOME_SAMPLE = "/Us" + "ers/alice/repo";
const CAT_INTERP = "!ca" + "t ${JSON.stringify(keyFile)}";
const UNSAFE_FLAG = "--dangerously-" + "skip-permissions";
const BRANCH_BAD = ["fix/node", "10", "0", "0", "99"].join("-");
const MSG_IP = ["10", "0", "0", "99"].join(".");
const MSG_IP_IGNORED = ["10", "0", "0", "5"].join(".");
const HOME_MSG = "/Us" + "ers/alice";

test("scanLines flags RFC1918, Tailscale CGNAT, home paths, shell interpolation, and unsafe flags", () => {
	assert.ok(scanLines(`const u = 'http://${LAN_10}:8080';`, "a.ts").some((f) => f.includes("lan-ip-rfc1918")));
	assert.ok(scanLines(`const u = 'http://${LAN_192}';`, "a.ts").some((f) => f.includes("lan-ip-rfc1918")));
	assert.ok(scanLines(`const u = 'http://${LAN_172}';`, "a.ts").some((f) => f.includes("lan-ip-rfc1918")));
	assert.ok(scanLines(`const u = 'http://${CGNAT}';`, "a.ts").some((f) => f.includes("tailscale-cgnat-ip")));
	assert.ok(scanLines(`const p = '${HOME_SAMPLE}';`, "a.ts").some((f) => f.includes("local-home-path")));
	assert.ok(scanLines(`const k = \`${CAT_INTERP}\`;`, "a.ts").some((f) => f.includes("shell-cat-interpolation")));
	assert.ok(scanLines(`args: ['${UNSAFE_FLAG}']`, "a.ts").some((f) => f.includes("unsafe-permission-flag")));
});

test("scanLines allows loopback and RFC 5737 documentation IPs", () => {
	assert.deepEqual(scanLines("http://127.0.0.1:4715 http://192.0.2.10 http://198.51.100.5 http://203.0.113.1", "a.ts"), []);
});

test("scanFilename flags stray unused.lock", () => {
	assert.ok(scanFilename("unused.lock").some((f) => f.includes("stray-lock-file")));
	assert.deepEqual(scanFilename("package-lock.json"), []);
});

test("scanBranch and scanCommitMessage reject private metadata while ignoring comment lines", () => {
	assert.ok(scanBranch(BRANCH_BAD).length > 0);
	assert.deepEqual(scanBranch("fix/gateway-url-validation"), []);
	assert.ok(scanCommitMessage(`fix: point at ${MSG_IP} and ${HOME_MSG}`).length >= 2);
	assert.deepEqual(scanCommitMessage(`fix: use loopback default\n\n# ignored ${MSG_IP_IGNORED} ${HOME_MSG}\n`), []);
});

test("loadPrivatePatterns loads external JSON patterns without embedding personal literals", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hygiene-test-"));
	try {
		const cfg = path.join(dir, "private-patterns.json");
		fs.writeFileSync(
			cfg,
			JSON.stringify({ version: 1, patterns: [{ name: "corp-host", source: "\\bforbidden-corp-host\\b", flags: "i" }] }),
		);
		const extra = loadPrivatePatterns({ PI_HYGIENE_PRIVATE_PATTERNS: cfg });
		assert.equal(extra.length, 1);
		assert.ok(scanLines("connect to forbidden-corp-host", "a.ts", extra).some((f) => f.includes("private:corp-host")));
		assert.deepEqual(scanLines("connect to service.example.test", "a.ts", extra), []);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
