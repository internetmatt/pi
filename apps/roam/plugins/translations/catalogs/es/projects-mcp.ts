// Spanish catalog for pi.projects-mcp.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/projects-mcp";

export const catalog = {
	namespace: "pi.projects-mcp",
	locale: "es",
	messages: {
		kindTitle: "Proyectos y ReplayCore",
		view: "Catálogo",
		tickRead: "Leer",
		tickManage: "Gestionar",
		heading: "Proyectos y Promoción ReplayCore",
		description:
			"Descubre proyectos del espacio de trabajo, revisa su preparación y planifica promociones ReplayCore.",
		refresh: "Actualizar",
		categoryAll: "Todos",
		categorySite: "Sitios",
		categoryApp: "Apps",
		categoryPackage: "Paquetes",
		categoryLib: "Bibliotecas",
		categoryRepo: "Repos",
		rootLabel: "Raíz de proyectos",
		rootPlaceholder: "Ruta a la carpeta de proyectos (vacío usa PROJECTS_ROOT)",
		saveRoot: "Guardar y escanear",
		emptyProjects: "Aún no se han escaneado proyectos. Define una raíz y pulsa Guardar y escanear.",
		promoteSite: "Planificar sitio",
		promoteApp: "Planificar app",
		promoteProduct: "Planificar producto",
		planHeading: "Último plan de promoción",
		consentNotice:
			"Planificación de solo lectura en Pi Spot. Los turnos hablados no pueden modificar ni aprobar promociones de ReplayCore.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
