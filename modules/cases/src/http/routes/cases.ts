import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CasesModuleUseCases } from "../../usecases/index.ts";
import { closeCaseController } from "../controllers/cases/closeCase-controller.ts";
import { createCaseController } from "../controllers/cases/createCase-controller.ts";
import { getCaseController } from "../controllers/cases/getCase-controller.ts";
import { getCaseTimelineController } from "../controllers/cases/getCaseTimeline-controller.ts";
import { listCasesController } from "../controllers/cases/listCases-controller.ts";
import { reopenCaseController } from "../controllers/cases/reopenCase-controller.ts";
import { setCaseAgentAccessController } from "../controllers/cases/setCaseAgentAccess-controller.ts";
import { updateCaseController } from "../controllers/cases/updateCase-controller.ts";
import { addManualMovementController } from "../controllers/movements/addManualMovement-controller.ts";
import { listProceedingMovementsController } from "../controllers/movements/listProceedingMovements-controller.ts";
import { addCaseNoteController } from "../controllers/notes/addCaseNote-controller.ts";
import { moveProceedingController } from "../controllers/proceedings/moveProceeding-controller.ts";
import { registerProceedingController } from "../controllers/proceedings/registerProceeding-controller.ts";
import { removeProceedingController } from "../controllers/proceedings/removeProceeding-controller.ts";
import { updateProceedingController } from "../controllers/proceedings/updateProceeding-controller.ts";

export function casesRoutes({
	cases,
	proceedings,
	movements,
	notes,
}: Omit<CasesModuleUseCases, "clients">): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(listCasesController(cases.listCases));
		app.register(createCaseController(cases.createCase));
		app.register(getCaseController(cases.getCase));
		app.register(updateCaseController(cases.updateCase));
		app.register(closeCaseController(cases.closeCase));
		app.register(reopenCaseController(cases.reopenCase));
		app.register(setCaseAgentAccessController(cases.setCaseAgentAccess));
		app.register(getCaseTimelineController(cases.getCaseTimeline));
		app.register(addCaseNoteController(notes.addCaseNote));
		app.register(registerProceedingController(proceedings.registerProceeding));
		app.register(updateProceedingController(proceedings.updateProceeding));
		app.register(moveProceedingController(proceedings.moveProceeding));
		app.register(removeProceedingController(proceedings.removeProceeding));
		app.register(
			listProceedingMovementsController(movements.listProceedingMovements),
		);
		app.register(addManualMovementController(movements.addManualMovement));
	};
}
