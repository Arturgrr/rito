import { appointmentKind } from "@rito/contracts";
import { z } from "zod";

/** Campos aceitos tanto na tela quanto na proposta do agente. */
export const appointmentFields = {
	title: z.string().trim().min(2).max(200),
	kind: appointmentKind,
	location: z.string().trim().min(1).max(300).nullable(),
	/** O endereço pode vir de um agente e vira link na tela, então só `https`. */
	videoUrl: z
		.url({ protocol: /^https$/ })
		.max(1000)
		.nullable(),
	caseId: z.uuid().nullable(),
	notes: z.string().trim().min(1).max(5000).nullable(),
};

/** Na criação, campo opcional ausente é o mesmo que `null`. */
export const appointmentDetails = z.object({
	...appointmentFields,
	location: appointmentFields.location.default(null),
	videoUrl: appointmentFields.videoUrl.default(null),
	caseId: appointmentFields.caseId.default(null),
	notes: appointmentFields.notes.default(null),
});
