import { z } from "zod";

export const links = {
	caseId: z.uuid().nullable(),
	clientId: z.uuid().nullable(),
	proceedingId: z.uuid().nullable(),
	oabRegistrationId: z.uuid().nullable(),
};

export const linkNames = {
	caseTitle: z.string().nullable(),
	clientName: z.string().nullable(),
};
