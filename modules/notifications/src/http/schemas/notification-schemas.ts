import { errorResponses } from "@rito/module-kit";
import { z } from "zod";
import { PREFERENCE_CATEGORIES } from "../../usecases/stored-values.ts";

export const preferenceCategory = z.enum(PREFERENCE_CATEGORIES);

export const channels = z.object({
	inApp: z.boolean(),
	email: z.boolean(),
	push: z.boolean(),
});

/** Sim ou não no endereço. */
export const queryFlag = z
	.enum(["true", "false"])
	.default("false")
	.transform((value) => value === "true");

export const noContent = { 204: z.null(), ...errorResponses };
