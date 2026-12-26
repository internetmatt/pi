// Pure unit tests for the projects-mcp built-in Pi Roam plugin scanner and promotion planner.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { buildPromotionSummary, scanProjects } from "../scanner.ts";

const tempDirs: string[] = [];

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) fs.rmSync(dir, { recursive: true, force: true });
	}
});

describe("pi.projects-mcp scanner", () => {
	it("discovers workspace projects safely and builds ReplayCore promotion summaries", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-projects-mcp-"));
		tempDirs.push(root);

		const pkgDir = path.join(root, "packages", "sample-kit");
		fs.mkdirSync(path.join(pkgDir, "test"), { recursive: true });
		fs.mkdirSync(path.join(pkgDir, ".git"), { recursive: true });
		fs.writeFileSync(
			path.join(pkgDir, "package.json"),
			JSON.stringify({ name: "@replaycore/sample-kit", version: "0.1.0", scripts: { test: "node --test" } }),
		);
		fs.writeFileSync(path.join(pkgDir, "README.md"), "# Sample Kit\n");

		const siteDir = path.join(root, "Sites", "demo.example");
		fs.mkdirSync(siteDir, { recursive: true });
		const leakedPath = ["/", "Users", "/", "demo"].join("");
		fs.writeFileSync(path.join(siteDir, "README.md"), `Legacy ${leakedPath}\n`);

		const outside = fs.mkdtempSync(path.join(os.tmpdir(), "pi-projects-outside-"));
		tempDirs.push(outside);
		fs.writeFileSync(path.join(outside, "README.md"), "# Skip\n");
		fs.symlinkSync(outside, path.join(root, "packages", "symlinked"));

		const items = scanProjects(root);
		assert.equal(items.length, 2);
		assert.equal(JSON.stringify(items).includes(root), false);

		const pkg = items.find((item) => item.relPath === "packages/sample-kit");
		assert.ok(pkg);
		assert.match(pkg.id, /^package:sample-kit-[0-9a-f]{8}$/);
		assert.equal(pkg.stage, "ready");
		assert.equal(pkg.readinessScore, 100);
		assert.ok(buildPromotionSummary(pkg, "product").includes("product-release-gate"));

		const site = items.find((item) => item.relPath === "Sites/demo.example");
		assert.ok(site);
		assert.match(site.id, /^site:demo\.example-[0-9a-f]{8}$/);
		assert.ok(site.missingGates.includes("public-hygiene"));
		assert.ok(buildPromotionSummary(site, "site").includes("blocked"));
	});

	it("assigns distinct collision-resistant IDs for similarly slugged paths", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-projects-collision-"));
		tempDirs.push(root);

		fs.mkdirSync(path.join(root, "packages", "my lib"), { recursive: true });
		fs.mkdirSync(path.join(root, "packages", "my-lib"), { recursive: true });

		const items = scanProjects(root);
		const spaceItem = items.find((item) => item.relPath === "packages/my lib");
		const dashItem = items.find((item) => item.relPath === "packages/my-lib");
		assert.ok(spaceItem);
		assert.ok(dashItem);
		assert.notEqual(spaceItem.id, dashItem.id);
		assert.notEqual(buildPromotionSummary(spaceItem, "app"), buildPromotionSummary(dashItem, "app"));
	});
});
