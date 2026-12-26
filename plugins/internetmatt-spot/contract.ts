// Spot contract (`internetmatt.spot`): app token, board kind, typed methods, and ticks.
// Data only: shared by server, web, and tests.

import { arr, bool, editor, method, obj, oneOf, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { spotPlugin } from "./plugin.ts";

/** Schema for the six workflow domain identifiers. */
export const DomainIdSchema = oneOf("home", "coding", "channels", "media", "ops", "vault");

/** Schema for stage layouts. */
export const LayoutSchema = oneOf("split", "canvas", "chat");

/** Schema for turn input channels enforced by the consent policy. */
export const InputKindSchema = oneOf("typed", "spoken", "click");

/** Schema for a typed spot stored on a board. */
export const TypedSpotSchema = obj({
	id: str({ max: 64 }),
	name: str({ max: 64 }),
	domain: DomainIdSchema,
	layout: LayoutSchema,
});

/** Schema for the most recent consent evaluation audit entry. */
export const ConsentAuditSchema = obj({
	domain: DomainIdSchema,
	actionId: str({ max: 64 }),
	inputKind: InputKindSchema,
	allowed: bool(),
	reason: str({ max: 240 }),
});

/** Global Spot app (`internetmatt.spot.app`). */
export const SpotApp = spotPlugin.app("app");

/** Board view (`internetmatt.spot.board`). */
export const SpotBoardView = spotPlugin.view("board");

/** A Spot board holding the active workflow domain, stage layout, typed spots, and consent audit. */
export const SpotBoardKind = spotPlugin.thing("board", {
	version: 1,
	seed: { name: "Spot", input: {} },
	make: { atLeast: editor },
	state: {
		activeDomain: DomainIdSchema,
		layout: LayoutSchema,
		spots: arr(TypedSpotSchema),
		selectedSpotId: str(),
		lastConsent: ConsentAuditSchema,
	},
	methods: {
		/** Switch the active workflow domain (defaults layout to that domain's default). */
		selectDomain: method(obj({ domain: DomainIdSchema })),
		/** Set the stage layout for the active board. */
		setLayout: method(obj({ layout: LayoutSchema })),
		/** Create a typed spot in the specified domain. */
		addSpot: method(
			obj({ id: str({ max: 64 }), name: str({ max: 64 }), domain: DomainIdSchema, layout: opt(LayoutSchema) }),
		),
		/** Focus a typed spot and switch to its domain and layout. */
		selectSpot: method(obj({ id: str({ max: 64 }) })),
		/** Evaluate consent for an action under the spoken-turn and destructive-action policy. */
		checkActionConsent: method(
			obj({ domain: DomainIdSchema, actionId: str({ max: 64 }), inputKind: InputKindSchema }),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["activeDomain", "layout", "spots", "selectedSpotId", "lastConsent"],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: ["read", "selectDomain", "setLayout", "addSpot", "selectSpot", "checkActionConsent"],
			atLeast: participant,
		},
	},
});
