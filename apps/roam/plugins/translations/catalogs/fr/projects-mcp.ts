// French catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "fr",
	messages: {
		kindTitle: "Projets et ReplayCore",
		view: "Catalogue",
		tickRead: "Lire",
		tickManage: "Gérer",
		heading: "Projets et Promotion ReplayCore",
		description: "Découvrez les projets, vérifiez leur préparation et planifiez les promotions ReplayCore.",
		refresh: "Actualiser",
		categoryAll: "Tous",
		categorySite: "Sites",
		categoryApp: "Apps",
		categoryPackage: "Paquets",
		categoryLib: "Bibliothèques",
		categoryRepo: "Dépôts",
		rootLabel: "Racine des projets",
		rootPlaceholder: "Chemin du dossier projets (vide utilise PROJECTS_ROOT)",
		saveRoot: "Enregistrer et scanner",
		emptyProjects:
			"Aucun projet scanné pour le moment. Définissez une racine puis cliquez sur Enregistrer et scanner.",
		promoteSite: "Planifier site",
		promoteApp: "Planifier app",
		promoteProduct: "Planifier produit",
		planHeading: "Dernier plan de promotion",
		consentNotice:
			"Planification en lecture seule dans Pi Spot. Les tours vocaux ne peuvent ni modifier ni approuver les promotions ReplayCore.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
