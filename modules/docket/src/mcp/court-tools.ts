import type { AgentTool } from "@rito/module-kit";
import type { CourtUseCases } from "../usecases/court-sync/index.ts";
import { getCourtNoticeTool } from "./tools/getCourtNotice-tool.ts";
import { getSyncStatusTool } from "./tools/getSyncStatus-tool.ts";
import { listCourtNoticesTool } from "./tools/listCourtNotices-tool.ts";

export const courtTools = (useCases: CourtUseCases): AgentTool[] => [
	listCourtNoticesTool(useCases.listNoticesForAgent),
	getCourtNoticeTool(useCases.readNoticeForAgent),
	getSyncStatusTool(useCases.describeSyncForAgent),
];
