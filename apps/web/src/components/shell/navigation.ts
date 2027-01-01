import {
	BriefcaseIcon,
	CalendarIcon,
	ClockAlertIcon,
	FileTextIcon,
	ListChecksIcon,
	type LucideIcon,
	NewspaperIcon,
	SettingsIcon,
	SunIcon,
	UsersIcon,
	WalletIcon,
} from "lucide-react";

export interface NavigationItem {
	to:
		| "/hoje"
		| "/publicacoes"
		| "/prazos"
		| "/agenda"
		| "/casos"
		| "/clientes"
		| "/documentos"
		| "/financeiro"
		| "/primeiros-passos"
		| "/configuracoes";
	label: string;
	icon: LucideIcon;
}

/** As de todo dia. No celular ficam na barra de baixo. */
export const DAILY: readonly NavigationItem[] = [
	{ to: "/hoje", label: "Hoje", icon: SunIcon },
	{ to: "/publicacoes", label: "Publicações", icon: NewspaperIcon },
	{ to: "/prazos", label: "Prazos", icon: ClockAlertIcon },
	{ to: "/agenda", label: "Agenda", icon: CalendarIcon },
];

export const OFFICE: readonly NavigationItem[] = [
	{ to: "/casos", label: "Casos", icon: BriefcaseIcon },
	{ to: "/clientes", label: "Clientes", icon: UsersIcon },
	{ to: "/documentos", label: "Documentos", icon: FileTextIcon },
	{ to: "/financeiro", label: "Financeiro", icon: WalletIcon },
];

export const GUIDE: NavigationItem = {
	to: "/primeiros-passos",
	label: "Primeiros passos",
	icon: ListChecksIcon,
};

export const SETTINGS: NavigationItem = {
	to: "/configuracoes",
	label: "Configurações",
	icon: SettingsIcon,
};
