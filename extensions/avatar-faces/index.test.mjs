import assert from "node:assert/strict";
import { test } from "node:test";
import { AVATAR_FACES, createAvatarFacesExtension, faceForState } from "./index.mjs";

test("maps agent and tool lifecycle events to avatar faces", () => {
	const handlers = new Map();
	const statuses = [];
	const pi = {
		on: (e, fn) => {
			handlers.set(e, fn);
			return () => {};
		},
	};
	const ctx = { ui: { setStatus: (k, v) => statuses.push([k, v]) } };

	createAvatarFacesExtension()(pi);
	handlers.get("session_start")({}, ctx);
	handlers.get("agent_start")({}, ctx);
	handlers.get("tool_execution_start")({}, ctx);
	handlers.get("tool_execution_end")({ isError: true }, ctx);
	handlers.get("agent_end")({}, ctx);
	handlers.get("session_shutdown")({}, ctx);

	assert.deepEqual(
		statuses.map(([, v]) => v),
		[
			AVATAR_FACES.idle,
			AVATAR_FACES.thinking,
			AVATAR_FACES.working,
			AVATAR_FACES.error,
			AVATAR_FACES.idle,
			undefined,
		],
	);
	assert.equal(faceForState("unknown"), AVATAR_FACES.idle);
});
