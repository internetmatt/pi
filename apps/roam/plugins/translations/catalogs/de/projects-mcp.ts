// German catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "de",
	messages: {
		kindTitle: "Projekte & ReplayCore",
		view: "Katalog",
		tickRead: "Lesen",
		tickManage: "Verwalten",
		heading: "Projekte & ReplayCore-Promotion",
		description: "Workspace-Projekte entdecken, Bereitschaft prüfen und ReplayCore-Promotions planen.",
		refresh: "Aktualisieren",
		categoryAll: "Alle",
		categorySite: "Sites",
		categoryApp: "Apps",
		categoryPackage: "Pakete",
		categoryLib: "Bibliotheken",
		categoryRepo: "Repos",
		rootLabel: "Projekt-Ordner",
		rootPlaceholder: "Pfad zum Projekte-Ordner (leer für PROJECTS_ROOT)",
		saveRoot: "Speichern & Scannen",
		emptyProjects: "Noch keine Projekte gescannt. Lege einen Projekt-Ordner fest und klicke auf Speichern & Scannen.",
		promoteSite: "Site planen",
		promoteApp: "App planen",
		promoteProduct: "Produkt planen",
		planHeading: "Letzter Promotionsplan",
		consentNotice:
			"Nur-Lese-Planung in Pi Spot. Gesprochene Eingaben können keine ReplayCore-Promotions ändern oder freigeben.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
