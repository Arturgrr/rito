import type { AgentTool } from "@rito/module-kit";
import type { CasesModuleUseCases } from "../usecases/index.ts";
import { addCaseNoteTool } from "./tools/addCaseNote-tool.ts";
import { getCaseTool } from "./tools/getCase-tool.ts";
import { getClientTool } from "./tools/getClient-tool.ts";
import { listCaseMovementsTool } from "./tools/listCaseMovements-tool.ts";
import { searchCasesTool } from "./tools/searchCases-tool.ts";
import { searchClientsTool } from "./tools/searchClients-tool.ts";

export const createAgentTools = ({
	clients,
	cases,
	movements,
	notes,
}: CasesModuleUseCases): readonly AgentTool[] => [
	searchClientsTool(clients.searchClients),
	getClientTool(clients.describeClientForAgent),
	searchCasesTool(cases.listCases),
	getCaseTool(cases.describeCaseForAgent),
	listCaseMovementsTool(movements.listCaseMovements),
	addCaseNoteTool(notes.addCaseNote),
];
