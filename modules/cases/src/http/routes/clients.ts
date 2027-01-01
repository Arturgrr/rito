import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ClientUseCases } from "../../usecases/clients/index.ts";
import { addClientContactController } from "../controllers/clients/addClientContact-controller.ts";
import { archiveClientController } from "../controllers/clients/archiveClient-controller.ts";
import { createClientController } from "../controllers/clients/createClient-controller.ts";
import { getClientController } from "../controllers/clients/getClient-controller.ts";
import { listClientsController } from "../controllers/clients/listClients-controller.ts";
import { removeClientContactController } from "../controllers/clients/removeClientContact-controller.ts";
import { unarchiveClientController } from "../controllers/clients/unarchiveClient-controller.ts";
import { updateClientController } from "../controllers/clients/updateClient-controller.ts";
import { updateClientContactController } from "../controllers/clients/updateClientContact-controller.ts";

export function clientsRoutes(useCases: ClientUseCases): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(listClientsController(useCases.listClients));
		app.register(createClientController(useCases.createClient));
		app.register(getClientController(useCases.getClient));
		app.register(updateClientController(useCases.updateClient));
		app.register(archiveClientController(useCases.archiveClient));
		app.register(unarchiveClientController(useCases.unarchiveClient));
		app.register(addClientContactController(useCases.addClientContact));
		app.register(updateClientContactController(useCases.updateClientContact));
		app.register(removeClientContactController(useCases.removeClientContact));
	};
}
