import { defineEvent, type RequestContext } from "@rito/module-kit";
import { z } from "zod";

export const brazilianState = z.enum([
	"AC",
	"AL",
	"AP",
	"AM",
	"BA",
	"CE",
	"DF",
	"ES",
	"GO",
	"MA",
	"MT",
	"MS",
	"MG",
	"PA",
	"PB",
	"PR",
	"PE",
	"PI",
	"RJ",
	"RN",
	"RS",
	"RO",
	"RR",
	"SC",
	"SP",
	"SE",
	"TO",
]);

export const oabRegistration = z.object({
	id: z.uuid(),
	userId: z.uuid(),
	/** Nome como aparece nas publicações. */
	lawyerName: z.string(),
	number: z.string().regex(/^\d{1,7}[A-Z]?$/),
	state: brazilianState,
});
export type OabRegistration = z.output<typeof oabRegistration>;

export interface TenantSummary {
	id: string;
	name: string;
}

export interface Member {
	userId: string;
	name: string;
	email: string;
	role: "owner" | "admin" | "member";
}

export interface IdentityApi {
	/** Escritórios ativos, para as rotinas automáticas. Não depende de contexto. */
	listActiveTenants(): Promise<TenantSummary[]>;
	getTenant(ctx: RequestContext): Promise<TenantSummary>;
	listMembers(ctx: RequestContext): Promise<Member[]>;
	/** OABs monitoradas no DJEN. */
	listOabRegistrations(ctx: RequestContext): Promise<OabRegistration[]>;
}

export const oabRegistrationAdded = defineEvent(
	"identity.oab_registration_added",
	z.object({
		registrationId: z.uuid(),
		number: z.string(),
		state: brazilianState,
	}),
);
