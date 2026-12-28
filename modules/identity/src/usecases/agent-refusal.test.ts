import type { ModuleDb } from "@rito/db";
import { asAgent, testContext } from "@rito/module-kit/testing";
import { expect, test } from "vitest";
import { createAgentConnectionUseCases } from "./agent-connections/index.ts";
import { createOabRegistrationUseCases } from "./oab-registrations/index.ts";

/** A recusa vem antes do banco: se alguma chamada chegasse nele, o erro seria outro. */
const db: ModuleDb = {
	run: () => Promise.reject(new Error("chegou no banco")),
	runOnce: () => Promise.reject(new Error("chegou no banco")),
};

test("agente não mexe em OAB nem nas conexões de agentes", async () => {
	const agent = asAgent(testContext());
	const connections = createAgentConnectionUseCases({ db });
	const oabs = createOabRegistrationUseCases({ db });
	const id = crypto.randomUUID();
	for (const attempt of [
		() =>
			oabs.addOabRegistration.execute(agent, {
				lawyerName: "Ana",
				number: "123456",
				state: "MG",
			}),
		() => oabs.removeOabRegistration.execute(agent, id),
		() => connections.listAgentConnections.execute(agent),
		() => connections.revokeAgentConnection.execute(agent, "cliente"),
	]) {
		await expect(attempt()).rejects.toMatchObject({ code: "human_required" });
	}
});
