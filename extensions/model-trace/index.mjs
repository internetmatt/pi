/**
 * model-trace — records requested vs reported model provenance per assistant turn.
 * Detects silent alias routing or model mismatches without logging prompts, outputs, or secrets.
 */

export function buildModelTraceRecord({ requestedModel, message }) {
	const requested = typeof requestedModel === "string" ? requestedModel : "unknown";
	const reported =
		typeof message?.responseModel === "string"
			? message.responseModel
			: typeof message?.model === "string"
				? message.model
				: "unknown";
	const mismatch = requested !== "unknown" && reported !== "unknown" && requested !== reported;
	return { requested, reported, mismatch };
}

export function createModelTraceExtension() {
	return function modelTraceExtension(pi) {
		pi.on("message_end", (event, ctx) => {
			if (event?.message?.role !== "assistant") return;
			const record = buildModelTraceRecord({
				requestedModel: ctx?.model?.id,
				message: event.message,
			});
			pi.appendEntry?.("model-trace", record);
			if (record.mismatch) {
				ctx?.ui?.setStatus?.("model-trace", `model mismatch: ${record.reported}`);
			} else {
				ctx?.ui?.setStatus?.("model-trace", record.reported);
			}
		});
		pi.on("session_shutdown", (_event, ctx) => {
			ctx?.ui?.setStatus?.("model-trace", undefined);
		});
	};
}

export default createModelTraceExtension();
