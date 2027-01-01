import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { IdentityUseCases } from "../../usecases/index.ts";
import { getMeController } from "../controllers/access/getMe-controller.ts";
import { listAgentConnectionsController } from "../controllers/agent-connections/listAgentConnections-controller.ts";
import { revokeAgentConnectionController } from "../controllers/agent-connections/revokeAgentConnection-controller.ts";
import { listMembersController } from "../controllers/members/listMembers-controller.ts";
import { addOabRegistrationController } from "../controllers/oab-registrations/addOabRegistration-controller.ts";
import { listOabRegistrationsController } from "../controllers/oab-registrations/listOabRegistrations-controller.ts";
import { removeOabRegistrationController } from "../controllers/oab-registrations/removeOabRegistration-controller.ts";
import { completeOnboardingStepController } from "../controllers/onboarding/completeOnboardingStep-controller.ts";
import { getOnboardingController } from "../controllers/onboarding/getOnboarding-controller.ts";
import { getSetupStatusController } from "../controllers/setup/getSetupStatus-controller.ts";
import { runSetupController } from "../controllers/setup/runSetup-controller.ts";

export function identityRoutes({
	setup,
	access,
	members,
	oabRegistrations,
	agentConnections,
	onboarding,
}: Omit<IdentityUseCases, "audit">): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(getSetupStatusController(setup.getSetupStatus));
		app.register(runSetupController(setup.runSetup));
		app.register(getMeController(access.getMe));
		app.register(listMembersController(members.listMembers));
		app.register(
			listOabRegistrationsController(oabRegistrations.listOabRegistrations),
		);
		app.register(
			addOabRegistrationController(oabRegistrations.addOabRegistration),
		);
		app.register(
			removeOabRegistrationController(oabRegistrations.removeOabRegistration),
		);
		app.register(
			listAgentConnectionsController(agentConnections.listAgentConnections),
		);
		app.register(
			revokeAgentConnectionController(agentConnections.revokeAgentConnection),
		);
		app.register(getOnboardingController(onboarding.getOnboarding));
		app.register(
			completeOnboardingStepController(onboarding.completeOnboardingStep),
		);
	};
}
