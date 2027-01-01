import type { NoticeView } from "./agent-visibility.ts";
import { isDoubtful } from "./notice-views.ts";

/** Publicação sem caso: o agente só sabe que ela existe. */
export const existenceOf = ({ notice }: NoticeView) => ({
	id: notice.id,
	courtCode: notice.courtCode,
	availableOn: notice.availableOn,
	publishedOn: notice.publishedOn,
	handled: notice.handledAt !== null,
	status: notice.status,
	ownershipDoubtful: isDoubtful(notice),
	withheld: notice.text,
});
