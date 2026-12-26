// Self-contained, symlink-safe project scanner and ReplayCore promotion planner for pi.projects-mcp.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type ScannedCategory = "site" | "app" | "package" | "lib" | "repo";
export type ScannedStage = "incubating" | "verified" | "ready" | "promoted";
export type PromotionTarget = "site" | "app" | "product";

export interface ScannedProjectItem {
	readonly id: string;
	readonly name: string;
	readonly category: ScannedCategory;
	readonly relPath: string;
	readonly readinessScore: number;
	readonly stage: ScannedStage;
	readonly missingGates: string[];
}

const MAX_READ_BYTES = 64 * 1024;
const MAX_ITEMS = 80;
const CONTAINER_DIRS = new Set([
	"Sites",
	"apps",
	"packages",
	"libs",
	"docs",
	"data",
	"models",
	"scripts",
	"tools",
	"infrastructure",
	"dotfiles",
	"Skills",
	"broadcast",
	"channels",
	"node_modules",
	"dist",
	"_wt",
	"base-main",
	"copilot-worktrees",
]);
const SKIP_NAMES = new Set([
	"node_modules",
	"dist",
	"build",
	"_wt",
	"copilot-worktrees",
	"base-main",
	"__pycache__",
	"github-pages",
]);
const TOP_LEVEL_MARKERS = [".git", "package.json", "Cargo.toml", "go.mod", "pyproject.toml", "Dockerfile", "README.md"];
const HOME_DIR_TOKEN = `/${"Users"}/`;
const RFC1918_RE = /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[0-1]))\.\d{1,3}\.\d{1,3}\b/;
const CGNAT_RE = /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/;

function lstatOrNull(target: string): fs.Stats | null {
	return fs.lstatSync(target, { throwIfNoEntry: false }) ?? null;
}

function isRegularDir(target: string): boolean {
	const st = lstatOrNull(target);
	return Boolean(st?.isDirectory() && !st.isSymbolicLink());
}

function entryExists(target: string): boolean {
	return lstatOrNull(target) !== null;
}

function shouldSkipDir(name: string): boolean {
	return (
		SKIP_NAMES.has(name) || name.startsWith(".") || name.startsWith("Skills-retired-") || name.startsWith("dist.")
	);
}

function readBoundedText(filePath: string): string | null {
	const st = lstatOrNull(filePath);
	if (!st || !st.isFile() || st.isSymbolicLink()) return null;
	const fd = fs.openSync(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
	try {
		const fst = fs.fstatSync(fd);
		if (!fst.isFile()) return null;
		const len = Math.min(fst.size, MAX_READ_BYTES);
		const buf = Buffer.alloc(len);
		const bytesRead = len > 0 ? fs.readSync(fd, buf, 0, len, 0) : 0;
		return buf.subarray(0, bytesRead).toString("utf8");
	} catch {
		return null;
	} finally {
		fs.closeSync(fd);
	}
}

function isHygieneClean(text: string): boolean {
	if (!text) return true;
	return !text.includes(HOME_DIR_TOKEN) && !RFC1918_RE.test(text) && !CGNAT_RE.test(text);
}

function hasScopedDep(pkg: Record<string, unknown> | null, prefixes: readonly string[]): boolean {
	if (!pkg) return false;
	for (const field of ["dependencies", "devDependencies", "peerDependencies"] as const) {
		const deps = pkg[field];
		if (!deps || typeof deps !== "object") continue;
		for (const key of Object.keys(deps as Record<string, unknown>)) {
			if (prefixes.some((prefix) => key.startsWith(prefix))) return true;
		}
	}
	return false;
}

function detectTests(dirPath: string, pkg: Record<string, unknown> | null): boolean {
	if (entryExists(path.join(dirPath, "test")) || entryExists(path.join(dirPath, "tests"))) return true;
	const scripts = pkg?.scripts;
	if (scripts && typeof scripts === "object") {
		const testScript = (scripts as Record<string, unknown>).test;
		if (typeof testScript === "string" && testScript.trim() && !testScript.includes("no test specified")) {
			return true;
		}
	}
	try {
		return fs.readdirSync(dirPath).some((name) => name.includes(".test.") || name.includes(".spec."));
	} catch {
		return false;
	}
}

function inspectProjectDir(
	projectsRoot: string,
	category: ScannedCategory,
	name: string,
	relPath: string,
): ScannedProjectItem {
	const absDir = path.join(projectsRoot, relPath);
	const pkgText = readBoundedText(path.join(absDir, "package.json"));
	const readmeText = readBoundedText(path.join(absDir, "README.md"));
	let pkg: Record<string, unknown> | null = null;
	if (pkgText) {
		try {
			const parsed = JSON.parse(pkgText) as unknown;
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
				pkg = parsed as Record<string, unknown>;
			}
		} catch {
			pkg = null;
		}
	}

	const pkgName = typeof pkg?.name === "string" ? pkg.name : "";
	const hasReplayScope = pkgName.startsWith("@replaycore/");
	const hasReadme = readmeText !== null;
	const hasPackageJson = pkg !== null;
	const hasTests = detectTests(absDir, pkg);
	const hasGitRepo = entryExists(path.join(absDir, ".git"));
	const hasPiCompat =
		hasReplayScope ||
		entryExists(path.join(absDir, ".pi")) ||
		entryExists(path.join(absDir, "plugins")) ||
		entryExists(path.join(absDir, "src", "pi-extension.ts")) ||
		hasScopedDep(pkg, ["@earendil-works/pi-", "@replaycore/"]);
	const hasReplayCoreDescriptor =
		hasReplayScope ||
		entryExists(path.join(absDir, "project.json")) ||
		entryExists(path.join(absDir, ".projecto")) ||
		entryExists(path.join(absDir, "ssd.json")) ||
		hasScopedDep(pkg, ["@replaycore/"]);
	const hygieneClean = isHygieneClean(pkgText ?? "") && isHygieneClean(readmeText ?? "");

	let score = 0;
	const missingGates: string[] = [];
	if (hasReadme) score += 15;
	else missingGates.push("readme");
	if (hasPackageJson) score += 10;
	else missingGates.push("package-manifest");
	if (hasTests) score += 20;
	else missingGates.push("automated-tests");
	if (hasGitRepo) score += 10;
	else missingGates.push("git-history");
	if (hasPiCompat) score += 15;
	else missingGates.push("pi-compat");
	if (hasReplayCoreDescriptor) score += 15;
	else missingGates.push("replaycore-descriptor");
	if (hygieneClean) score += 15;
	else missingGates.push("public-hygiene");

	const stage: ScannedStage =
		score >= 80 && hasTests && hygieneClean ? "ready" : score >= 45 && hygieneClean ? "verified" : "incubating";
	const cleanSlug = name
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 54);
	const pathHash = crypto.createHash("sha256").update(relPath, "utf8").digest("hex").slice(0, 8);

	return {
		id: `${category}:${cleanSlug || "unnamed"}-${pathHash}`.slice(0, 96),
		name: name.slice(0, 96),
		category,
		relPath: relPath.slice(0, 160),
		readinessScore: score,
		stage,
		missingGates: missingGates.slice(0, 10),
	};
}

function collectContainer(projectsRoot: string, relContainer: string, category: ScannedCategory): ScannedProjectItem[] {
	const absContainer = path.join(projectsRoot, relContainer);
	if (!isRegularDir(absContainer)) return [];
	const items: ScannedProjectItem[] = [];
	let names: string[];
	try {
		names = fs.readdirSync(absContainer).sort();
	} catch {
		return [];
	}
	for (const name of names) {
		if (shouldSkipDir(name)) continue;
		const relPath = path.posix.join(relContainer, name);
		if (!isRegularDir(path.join(projectsRoot, relPath))) continue;
		items.push(inspectProjectDir(projectsRoot, category, name, relPath));
	}
	return items;
}

/** Scans a projects workspace root safely and returns relative-path project entries (capped at 80). */
export function scanProjects(projectsRoot: string): ScannedProjectItem[] {
	const trimmed = projectsRoot.trim();
	if (!trimmed || !isRegularDir(trimmed)) return [];
	const items: ScannedProjectItem[] = [
		...collectContainer(trimmed, "Sites", "site"),
		...collectContainer(trimmed, "apps", "app"),
		...collectContainer(trimmed, "packages", "package"),
		...collectContainer(trimmed, "libs", "lib"),
	];
	try {
		for (const name of fs.readdirSync(trimmed).sort()) {
			if (CONTAINER_DIRS.has(name) || shouldSkipDir(name)) continue;
			const absDir = path.join(trimmed, name);
			if (!isRegularDir(absDir)) continue;
			if (!TOP_LEVEL_MARKERS.some((marker) => entryExists(path.join(absDir, marker)))) continue;
			items.push(inspectProjectDir(trimmed, "repo", name, name));
		}
	} catch {
		return items.slice(0, MAX_ITEMS);
	}
	return items.slice(0, MAX_ITEMS);
}

/** Produces a deterministic read-only ReplayCore promotion plan summary for a project and target. */
export function buildPromotionSummary(project: ScannedProjectItem, target: PromotionTarget): string {
	const manifestKind =
		target === "site"
			? "site-surface-descriptor"
			: target === "app"
				? "app-hydration-manifest"
				: "product-release-gate";
	const blocking = project.missingGates.filter((gate) => {
		if (target === "site") return gate === "readme" || gate === "public-hygiene" || gate === "replaycore-descriptor";
		if (target === "app") return gate === "automated-tests" || gate === "public-hygiene" || gate === "pi-compat";
		return gate === "readme" || gate === "automated-tests" || gate === "public-hygiene";
	});
	const hash = crypto
		.createHash("sha256")
		.update(JSON.stringify({ id: project.id, relPath: project.relPath, target, manifestKind }))
		.digest("hex")
		.slice(0, 16);
	const ready = blocking.length === 0 ? "ready" : "blocked";
	const gates = blocking.length > 0 ? blocking.join(", ") : "none";
	return `${project.id} -> ${target} (${manifestKind}) | ${ready} (${project.readinessScore}/100) | blocking: ${gates} | hash: ${hash}`.slice(
		0,
		400,
	);
}
