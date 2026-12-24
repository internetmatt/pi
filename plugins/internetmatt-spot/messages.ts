// User-facing copy for the Spot Pi Roam plugin (English and German).

import { spotPlugin } from "./plugin.ts";

/** Translatable UI strings for `internetmatt.spot`. */
export const messages = spotPlugin.messages({
	en: {
		app: "Spot",
		kindTitle: "Spot Board",
		view: "Board",
		tickRead: "Read",
		tickManage: "Manage",
		domainsHeading: "Domains",
		layoutHeading: "Layout",
		layoutSplit: "Split",
		layoutCanvas: "Canvas",
		layoutChat: "Chat",
		spotsHeading: "Typed Spots",
		newSpotPlaceholder: "New spot name",
		addSpot: "Add spot",
		emptySpots: "No typed spots in this domain yet.",
		consentHeading: "Consent Policy",
		consentRule: "Spoken turns carry no mutating authority; destructive actions require an explicit click.",
	},
	de: {
		app: "Spot",
		kindTitle: "Spot-Board",
		view: "Board",
		tickRead: "Lesen",
		tickManage: "Verwalten",
		domainsHeading: "Bereiche",
		layoutHeading: "Ansicht",
		layoutSplit: "Geteilt",
		layoutCanvas: "Canvas",
		layoutChat: "Chat",
		spotsHeading: "Typisierte Spots",
		newSpotPlaceholder: "Neuer Spot-Name",
		addSpot: "Spot hinzufügen",
		emptySpots: "Noch keine Spots in diesem Bereich.",
		consentHeading: "Zustimmung",
		consentRule: "Gesprochene Eingaben lösen keine Änderungen aus; destruktive Aktionen erfordern einen Klick.",
	},
});
