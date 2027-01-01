import type { ModuleDb } from "@rito/db";
import { AddOabRegistrationUseCase } from "./addOabRegistration-usecase.ts";
import { ListOabRegistrationsUseCase } from "./listOabRegistrations-usecase.ts";
import { RemoveOabRegistrationUseCase } from "./removeOabRegistration-usecase.ts";

export function createOabRegistrationUseCases(deps: { db: ModuleDb }) {
	return {
		addOabRegistration: new AddOabRegistrationUseCase(deps),
		listOabRegistrations: new ListOabRegistrationsUseCase(deps),
		removeOabRegistration: new RemoveOabRegistrationUseCase(deps),
	};
}

export type OabRegistrationUseCases = ReturnType<
	typeof createOabRegistrationUseCases
>;
