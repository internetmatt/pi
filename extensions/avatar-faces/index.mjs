/**
 * avatar-faces — lightweight lifecycle face indicator for Pi's status bar.
 * Zero I/O, zero network calls, zero environment access.
 */

export const AVATAR_FACES = Object.freeze({
	idle: "[ ^ _ ^ ]",
	thinking: "[ o _ O ]",
	working: "[ > _ < ]",
	error: "[ x _ x ]",
});

export function faceForState(state) {
	return AVATAR_FACES[state] || AVATAR_FACES.idle;
}

export function createAvatarFacesExtension() {
	return function avatarFacesExtension(pi) {
		const set = (ctx, state) => {
			ctx?.ui?.setStatus?.("avatar", faceForState(state));
		};

		pi.on("session_start", (_ev, ctx) => set(ctx, "idle"));
		pi.on("agent_start", (_ev, ctx) => set(ctx, "thinking"));
		pi.on("tool_execution_start", (_ev, ctx) => set(ctx, "working"));
		pi.on("tool_execution_end", (ev, ctx) => set(ctx, ev?.isError ? "error" : "thinking"));
		pi.on("agent_end", (_ev, ctx) => set(ctx, "idle"));
		pi.on("session_shutdown", (_ev, ctx) => ctx?.ui?.setStatus?.("avatar", undefined));
	};
}

export default createAvatarFacesExtension();
