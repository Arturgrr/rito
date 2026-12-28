import { addDays, type CivilDate } from "@rito/module-kit";

/**
 * Minúsculas e sem acento, MANTENDO o tamanho: a posição achada aqui serve para recortar o original.
 */
export function fold(text: string): string {
	let result = "";
	for (let index = 0; index < text.length; index++) {
		const char = text.charAt(index);
		const base = char.normalize("NFD").charAt(0).toLowerCase();
		result += base.length === 1 ? base : char;
	}
	return result;
}

export function formatDate(date: CivilDate): string {
	const [year, month, day] = date.split("-");
	return `${day}/${month}/${year}`;
}

const DATE_WARNING =
	/^(?:O vencimento mudou de |O feriado ".*" foi apagado do Rito|Os feriados cadastrados mudaram |O caso deste prazo )/;

/** Tira os avisos sobre a data anterior, que perdem o sentido quando a data é refeita. */
export function withoutDateWarnings(warnings: readonly string[]): string[] {
	return warnings.filter((text) => !DATE_WARNING.test(text));
}

/** "Carnaval (08/02/2027 a 09/02/2027), Corpus Christi (27/05/2027)" */
export function describeDays(
	days: readonly { date: CivilDate; name: string }[],
): string {
	const groups: { name: string; from: CivilDate; to: CivilDate }[] = [];
	for (const { date, name } of days) {
		const last = groups.at(-1);
		if (last && last.name === name && addDays(last.to, 1) === date) {
			last.to = date;
		} else {
			groups.push({ name, from: date, to: date });
		}
	}
	return groups
		.map(({ name, from, to }) =>
			from === to
				? `${name} (${formatDate(from)})`
				: `${name} (${formatDate(from)} a ${formatDate(to)})`,
		)
		.join(", ");
}
