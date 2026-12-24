#!/usr/bin/env node
/**
 * Public hygiene scanner for fork additions (`plugins/internetmatt-spot/`, `extensions/`).
 * Fails on personal domains, real LAN/Tailscale IPs, home paths, homelab hostnames,
 * private credential files, dangerous permission flags, or real secret prefixes.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TARGET_DIRS = ["plugins", "extensions"];

const RULES = [
	{ name: "personal-domain", re: /404matt/i },
	{ name: "lan-ip-10-0-0", re: /\b10\.0\.0\.\d+\b/ },
	{ name: "lan-ip-192-168", re: /\b192\.168\.\d+\.\d+\b/ },
	{ name: "tailscale-cgnat-ip", re: /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+\b/ },
	{ name: "local-home-path", re: /\/Users\/matt\b/ },
	{ name: "homelab-hostname", re: /\b(qa60|igloo|igloo-3|outpost|pipi|macmini)\b/i },
	{ name: "private-auth-file", re: /\b(auth\.json|mcp-auth\.json)\b/ },
	{ name: "unsafe-permission-flag", re: /--dangerously-skip-permissions/ },
	{ name: "credential-prefix", re: /\b(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|xoxb-[A-Za-z0-9-]{20,}|xoxp-[A-Za-z0-9-]{20,}|xoxe-[A-Za-z0-9-]{20,}|xapp-[A-Za-z0-9-]{20,})/ },
	{ name: "private-key-header", re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

function walk(dir) {
	if (!fs.existsSync(dir)) return [];
	const out = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === "dist") continue;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) out.push(...walk(full));
		else out.push(full);
	}
	return out;
}

const findings = [];
let scanned = 0;

for (const rel of TARGET_DIRS) {
	for (const file of walk(path.join(ROOT, rel))) {
		scanned += 1;
		const relPath = path.relative(ROOT, file);
		const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
		lines.forEach((line, index) => {
			for (const rule of RULES) {
				if (rule.re.test(line)) {
					findings.push(`${relPath}:${index + 1} [${rule.name}]`);
				}
			}
		});
	}
}

if (findings.length > 0) {
	console.error(`public-hygiene: FAILED (${findings.length} finding(s) across ${scanned} file(s))`);
	for (const item of findings) console.error(`  ${item}`);
	process.exit(1);
}

console.log(`public-hygiene: OK (${scanned} file(s) scanned, 0 findings)`);
