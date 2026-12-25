// Server facet for `internetmatt.spot`: persists domain, layout, typed spots, and consent audit.

import { arr, defineFacet, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ConsentAuditSchema, DomainIdSchema, LayoutSchema, SpotBoardKind, TypedSpotSchema } from "./contract.ts";
import {
	appendTypedSpot,
	DEFAULT_WORKFLOW_DOMAIN,
	evaluateActionConsent,
	getDomainDescriptor,
	type TypedSpot,
} from "./domains.ts";
import { spotPlugin } from "./plugin.ts";

const ActiveDomain = spotPlugin.thingValue(SpotBoardKind, "active-domain", {
	version: 1,
	schema: DomainIdSchema,
	empty: DEFAULT_WORKFLOW_DOMAIN,
});

const Layout = spotPlugin.thingValue(SpotBoardKind, "layout", {
	version: 1,
	schema: LayoutSchema,
	empty: getDomainDescriptor(DEFAULT_WORKFLOW_DOMAIN).defaultLayout,
});

const Spots = spotPlugin.thingValue(SpotBoardKind, "spots", {
	version: 1,
	schema: arr(TypedSpotSchema),
	empty: [],
});

const SelectedSpotId = spotPlugin.thingValue(SpotBoardKind, "selected-spot-id", {
	version: 1,
	schema: str(),
	empty: "",
});

const LastConsent = spotPlugin.thingValue(SpotBoardKind, "last-consent", {
	version: 1,
	schema: ConsentAuditSchema,
	empty: {
		domain: DEFAULT_WORKFLOW_DOMAIN,
		actionId: "none",
		inputKind: "typed",
		allowed: true,
		reason: "No actions evaluated yet.",
	},
});

export default defineFacet((host) => {
	thingServer(host, SpotBoardKind, {
		values: [ActiveDomain, Layout, Spots, SelectedSpotId, LastConsent],
		implement: ({ thing, self }) => {
			const activeDomain = ActiveDomain.at(self, thing);
			const layout = Layout.at(self, thing);
			const spots = Spots.at(self, thing);
			const selectedSpotId = SelectedSpotId.at(self, thing);
			const lastConsent = LastConsent.at(self, thing);

			return {
				activeDomain: () => activeDomain.value,
				layout: () => layout.value,
				spots: () => spots.value,
				selectedSpotId: () => selectedSpotId.value,
				lastConsent: () => lastConsent.value,
				selectDomain: async ({ domain }, ctx) => {
					await activeDomain.update(() => domain, ctx);
					await layout.update(() => getDomainDescriptor(domain).defaultLayout, ctx);
					return null;
				},
				setLayout: async ({ layout: next }, ctx) => {
					await layout.update(() => next, ctx);
					return null;
				},
				addSpot: async (input, ctx) => {
					await spots.update((current) => [...appendTypedSpot(current, input)], ctx);
					return null;
				},
				selectSpot: async ({ id }, ctx) => {
					let matched: Pick<TypedSpot, "id" | "domain" | "layout"> | undefined;
					await spots.update((current) => {
						const entry = current.find((item) => item.id === id);
						if (entry) {
							matched = { id: entry.id, domain: entry.domain, layout: entry.layout };
						}
						return current;
					}, ctx);
					if (!matched) return null;
					const { id: spotId, domain, layout: spotLayout } = matched;
					await selectedSpotId.update(() => spotId, ctx);
					await activeDomain.update(() => domain, ctx);
					await layout.update(() => spotLayout, ctx);
					return null;
				},
				checkActionConsent: async ({ domain, actionId, inputKind }, ctx) => {
					const decision = evaluateActionConsent(domain, actionId, inputKind);
					await lastConsent.update(
						() => ({
							domain,
							actionId,
							inputKind,
							allowed: decision.allowed,
							reason: decision.reason.slice(0, 240),
						}),
						ctx,
					);
					return null;
				},
			};
		},
	});
});
