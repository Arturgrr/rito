import type { NotificationRecord } from "../../repositories/notification-repository.ts";
import { paths } from "../links.ts";
import { plural } from "../text.ts";
import type { EmailSection } from "./email-content.ts";

export interface AlertMessage {
	subject: string;
	lines: EmailSection["lines"];
	path: string;
}

/** A primeira consulta ao DJEN pode trazer centenas de publicações: a pessoa recebe um aviso, não centenas. */
export function summarizeAlerts(
	alerts: readonly NotificationRecord[],
	maxLines: number,
): AlertMessage {
	const lines = alerts.map(({ outsideText, path }) => ({
		text: outsideText,
		path,
	}));
	const [only, ...others] = lines;
	const extra = lines.length - maxLines;
	return {
		subject:
			only && others.length === 0
				? only.text.replace(/\.$/, "")
				: plural(lines.length, "aviso", "avisos"),
		lines:
			extra > 0
				? [
						...lines.slice(0, maxLines),
						{ text: `e mais ${extra}. Veja todos no Rito.`, path: paths.home },
					]
				: lines,
		path: only && others.length === 0 ? only.path : paths.home,
	};
}
