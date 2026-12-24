// Pure unit tests for the Loop & Spot workflow domain model and consent policy.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	appendTypedSpot,
	evaluateActionConsent,
	getDomainDescriptor,
	isWorkflowDomainId,
	spotsForDomain,
	WORKFLOW_DOMAINS,
} from "../domains.ts";

describe("workflow domains", () => {
	it("declares all six domains with defaults", () => {
		assert.deepEqual(
			WORKFLOW_DOMAINS.map((domain) => domain.id),
			["home", "coding", "channels", "media", "ops", "vault"],
		);
		assert.equal(isWorkflowDomainId("channels"), true);
		assert.equal(isWorkflowDomainId("unknown"), false);
		assert.equal(getDomainDescriptor("media").defaultLayout, "canvas");
	});

	it("enforces spoken-turn deny and destructive click confirmation", () => {
		const spoken = evaluateActionConsent("coding", "read-diff", "spoken");
		assert.equal(spoken.allowed, false);
		if (!spoken.allowed) assert.equal(spoken.requiresClickConfirm, true);

		const destructiveTyped = evaluateActionConsent("coding", "merge-pr", "typed");
		assert.equal(destructiveTyped.allowed, false);
		if (!destructiveTyped.allowed) assert.equal(destructiveTyped.requiresClickConfirm, true);

		assert.equal(evaluateActionConsent("coding", "merge-pr", "click").allowed, true);
		assert.equal(evaluateActionConsent("coding", "read-diff", "typed").allowed, true);
	});

	it("adds, deduplicates, and filters typed spots by domain", () => {
		const once = appendTypedSpot([], { id: "s1", name: "Main Branch", domain: "coding" });
		const dup = appendTypedSpot(once, { id: "s1", name: "Duplicate", domain: "coding" });
		const two = appendTypedSpot(dup, { id: "s2", name: "Living Room", domain: "home" });
		assert.equal(two.length, 2);
		assert.equal(spotsForDomain(two, "coding").length, 1);
		assert.equal(spotsForDomain(two, "home")[0]?.name, "Living Room");
	});
});
