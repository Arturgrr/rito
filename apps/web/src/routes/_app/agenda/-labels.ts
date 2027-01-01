import {
	CalendarIcon,
	GavelIcon,
	type LucideIcon,
	StethoscopeIcon,
	UsersIcon,
} from "lucide-react";
import type { AppointmentKind } from "./-queries.ts";

export const KIND: Record<AppointmentKind, string> = {
	hearing: "Audiência",
	meeting: "Reunião",
	expert_examination: "Perícia",
	other: "Compromisso",
};

export const KIND_ICON: Record<AppointmentKind, LucideIcon> = {
	hearing: GavelIcon,
	meeting: UsersIcon,
	expert_examination: StethoscopeIcon,
	other: CalendarIcon,
};

export const KIND_OPTIONS = [
	{ value: "hearing", label: "Audiência" },
	{ value: "meeting", label: "Reunião" },
	{ value: "expert_examination", label: "Perícia" },
	{ value: "other", label: "Outro" },
] as const;
