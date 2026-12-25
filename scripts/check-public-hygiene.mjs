#!/usr/bin/env node
/**
 * Public hygiene scanner for fork additions and git commits.
 * Contains only generic security/PII rules; optional personal deny-list patterns
 * are loaded from $PI_HYGIENE_PRIVATE_PATTERNS or ~/.config/hygiene/private-patterns.json.
 *
 * Modes:
 *   (default)           Scan fork addition paths in the working tree
 *   --staged            Scan current branch name, staged filenames, and staged added lines
 *   --commit-msg <file> Scan commit message (ignoring # comment lines)
 *   --range <base..head> Scan commit messages, filenames, and added lines in range
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TARGET_PATHS = [
	"GLOSSARY.md",
	"docs",
	"plugins",
	"extensions",
	"apps/roam/plugins/durable-factory",
	"apps/roam/plugins/projects-mcp",
	".pi/extensions/durable-factory-voice.ts",
	"scripts/check-public-hygiene.mjs",
];

const STRAY_FILENAMES = new Set(["unused.lock"]);

const IPV4_RE = /(?<![0-9.])([0-9]{1,3}\.){3}[0-9]{1,3}(?![0-9.])/g;
const BRANCH_IPV4_RE = /(?<![0-9])([0-9]{1,3}[-.]){3}[0-9]{1,3}(?![0-9])/;

const LINE_RULES = [
	{ name: "local-home-path", re: /(?:\/Users\/|\/home\/|C:\\Users\\)[A-Za-z0-9._-]+/ },
	{ name: "private-auth-file", re: /\b(auth\.json|mcp-auth\.json)\b/ },
	{ name: "unsafe-permission-flag", re: new RegExp("--dangerously" + "-skip-permissions") },
	{ name: "shell-cat-interpolation", re: new RegExp("!cat\\s+\\$\\{JSON" + "\\.stringify\\(") },
	{
		name: "credential-prefix",
		re: /\b(ghp_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{20,})\b/,
	},
	{ name: "private-key-header", re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

function isValidIpv4(ip) {
	const parts = ip.split(".").map(Number);
	return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

function isAllowedIpv4(ip) {
	if (ip === "127.0.0.1" || ip === "0.0.0.0") return true;
	const [a, b, c] = ip.split(".").map(Number);
	// RFC 5737 documentation/example ranges
	if (a === 192 && b === 0 && c === 2) return true;
	if (a === 198 && b === 51 && c === 100) return true;
	if (a === 203 && b === 0 && c === 113) return true;
	return false;
}

function classifyDisallowedIpv4(ip) {
	if (!isValidIpv4(ip) || isAllowedIpv4(ip)) return null;
	const [a, b] = ip.split(".").map(Number);
	if (a === 10) return "lan-ip-rfc1918";
	if (a === 192 && b === 168) return "lan-ip-rfc1918";
	if (a === 172 && b >= 16 && b <= 31) return "lan-ip-rfc1918";
	if (a === 100 && b >= 64 && b <= 127) return "tailscale-cgnat-ip";
	return null;
}

function isNonLoopbackPublicIp(ip) {
	return isValidIpv4(ip) && !isAllowedIpv4(ip);
}

export function loadPrivatePatterns(env = process.env) {
	const file = env.PI_HYGIENE_PRIVATE_PATTERNS || path.join(os.homedir(), ".config", "hygiene", "private-patterns.json");
	if (!file || !fs.existsSync(file)) return [];
	const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
	const list = Array.isArray(parsed?.patterns) ? parsed.patterns : [];
	return list
		.filter((item) => typeof item?.name === "string" && typeof item?.source === "string" && item.source.length > 0)
		.map((item) => ({ name: `private:${item.name}`, re: new RegExp(item.source, typeof item.flags === "string" ? item.flags : "") }));
}

export function scanLines(text, label, extraRules = [], { allowAllNonPrivateIpv4 = true } = {}) {
	const findings = [];
	const rules = [...LINE_RULES, ...extraRules];
	const lines = String(text ?? "").split(/\r?\n/);
	lines.forEach((line, index) => {
		const loc = `${label}:${index + 1}`;
		const ips = line.match(IPV4_RE) ?? [];
		for (const ip of ips) {
			const ruleName = allowAllNonPrivateIpv4
				? classifyDisallowedIpv4(ip)
				: isNonLoopbackPublicIp(ip)
					? "disallowed-ipv4"
					: null;
			if (ruleName) findings.push(`${loc} [${ruleName}: ${ip}]`);
		}
		for (const rule of rules) {
			if (rule.re.test(line)) findings.push(`${loc} [${rule.name}]`);
		}
	});
	return findings;
}

export function scanFilename(relPath) {
	const base = path.basename(relPath);
	if (STRAY_FILENAMES.has(base)) return [`${relPath} [stray-lock-file]`];
	return [];
}

export function scanBranch(branch, extraRules = []) {
	const value = String(branch ?? "").trim();
	if (!value) return [];
	const findings = [];
	if (BRANCH_IPV4_RE.test(value)) findings.push(`branch:${value} [ipv4-like]`);
	for (const rule of [...LINE_RULES, ...extraRules]) {
		if (rule.re.test(value)) findings.push(`branch:${value} [${rule.name}]`);
	}
	return findings;
}

export function scanCommitMessage(message, extraRules = [], label = "commit-msg") {
	const activeLines = String(message ?? "")
		.split(/\r?\n/)
		.filter((line) => !line.trimStart().startsWith("#"))
		.join("\n");
	return scanLines(activeLines, label, extraRules, { allowAllNonPrivateIpv4: false });
}

function scanUnifiedDiff(diffText, label, extraRules = []) {
	const findings = [];
	let currentFile = label;
	let lineNum = 0;
	for (const rawLine of String(diffText ?? "").split(/\r?\n/)) {
		if (rawLine.startsWith("+++ b/")) {
			currentFile = rawLine.slice(6);
			findings.push(...scanFilename(currentFile));
			continue;
		}
		if (rawLine.startsWith("@@ ")) {
			const m = /\+(\d+)/.exec(rawLine);
			lineNum = m ? Number(m[1]) - 1 : 0;
			continue;
		}
		if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
			lineNum += 1;
			const lineFindings = scanLines(rawLine.slice(1), `${currentFile}`, extraRules).map((f) =>
				f.replace(`${currentFile}:1 `, `${currentFile}:${lineNum} `),
			);
			findings.push(...lineFindings);
		}
	}
	return findings;
}

function walk(target) {
	if (!fs.existsSync(target)) return [];
	const stat = fs.statSync(target);
	if (stat.isFile()) return [target];
	const out = [];
	for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
		const full = path.join(target, entry.name);
		if (entry.isDirectory()) out.push(...walk(full));
		else out.push(full);
	}
	return out;
}

function git(args, cwd = ROOT) {
	return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function scanWorkingTree(extraRules) {
	const findings = [];
	let scanned = 0;
	for (const rel of TARGET_PATHS) {
		for (const file of walk(path.join(ROOT, rel))) {
			scanned += 1;
			const relPath = path.relative(ROOT, file);
			findings.push(...scanFilename(relPath));
			findings.push(...scanLines(fs.readFileSync(file, "utf8"), relPath, extraRules));
		}
	}
	return { findings, summary: `${scanned} file(s)` };
}

function scanStaged(extraRules) {
	const findings = [];
	const branch = git(["symbolic-ref", "--short", "HEAD"]).trim();
	findings.push(...scanBranch(branch, extraRules));
	const stagedFiles = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR"])
		.split(/\r?\n/)
		.filter(Boolean);
	for (const file of stagedFiles) findings.push(...scanFilename(file));
	const diff = git(["diff", "--cached", "-U0", "--diff-filter=ACMR"]);
	findings.push(...scanUnifiedDiff(diff, "staged", extraRules));
	return { findings, summary: `branch ${branch}, ${stagedFiles.length} staged file(s)` };
}

function scanRange(range, extraRules) {
	const findings = [];
	const commits = git(["rev-list", range])
		.split(/\r?\n/)
		.filter(Boolean);
	for (const sha of commits) {
		const short = sha.slice(0, 9);
		const msg = git(["show", "-s", "--format=%s%n%b", sha]);
		findings.push(...scanCommitMessage(msg, extraRules, `commit:${short}`));
		const files = git(["diff-tree", "--no-commit-id", "--name-only", "--diff-filter=ACMR", "-r", sha])
			.split(/\r?\n/)
			.filter(Boolean);
		for (const f of files) findings.push(...scanFilename(`${short}:${f}`));
		const diff = git(["show", "--format=", "-U0", "--diff-filter=ACMR", sha]);
		findings.push(...scanUnifiedDiff(diff, `commit:${short}`, extraRules));
	}
	return { findings, summary: `${commits.length} commit(s) in ${range}` };
}

function main() {
	const args = process.argv.slice(2);
	const extraRules = loadPrivatePatterns();
	let result;

	if (args.length === 0) {
		result = scanWorkingTree(extraRules);
	} else if (args[0] === "--staged") {
		result = scanStaged(extraRules);
	} else if (args[0] === "--commit-msg") {
		const file = args[1];
		if (!file) {
			console.error("public-hygiene: --commit-msg requires a file path");
			process.exit(2);
		}
		const content = fs.readFileSync(file, "utf8");
		result = { findings: scanCommitMessage(content, extraRules), summary: "commit message" };
	} else if (args[0] === "--range") {
		const range = args[1];
		if (!range) {
			console.error("public-hygiene: --range requires <base..head>");
			process.exit(2);
		}
		result = scanRange(range, extraRules);
	} else {
		console.error(`public-hygiene: unknown argument: ${args[0]}`);
		process.exit(2);
	}

	if (result.findings.length > 0) {
		console.error(`public-hygiene: FAILED (${result.findings.length} finding(s) across ${result.summary})`);
		for (const item of result.findings) console.error(`  ${item}`);
		process.exit(1);
	}

	console.log(`public-hygiene: OK (${result.summary} scanned, 0 findings)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main();
}
