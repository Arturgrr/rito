import type {
	CaseSummary,
	ClientQualification,
	OabRegistration,
	TenantSummary,
} from "@rito/contracts";
import { type CivilDate, today } from "@rito/module-kit";

/** Campos que um modelo pode usar. O nome aparece para a pessoa, por isso é em português. */
export const FIELD_LABELS = {
	"cliente.nome": "Nome do cliente",
	"cliente.documento": "CPF ou CNPJ do cliente",
	"cliente.rg": "RG do cliente",
	"cliente.nacionalidade": "Nacionalidade do cliente",
	"cliente.estado_civil": "Estado civil do cliente",
	"cliente.profissao": "Profissão do cliente",
	"cliente.endereco": "Endereço do cliente",
	"cliente.email": "E-mail do cliente",
	"cliente.telefone": "Telefone do cliente",
	"cliente.qualificacao": "Qualificação completa do cliente",
	"caso.titulo": "Título do caso",
	"processo.numero": "Número do processo",
	"processo.tribunal": "Tribunal do processo",
	"advogado.nome": "Nome de quem assina",
	"advogado.oab": "OAB de quem assina",
	"escritorio.nome": "Nome do escritório",
	"data.hoje": "Data de hoje",
	"data.extenso": "Data de hoje por extenso",
} as const;
export type FieldName = keyof typeof FIELD_LABELS;
export type FieldValues = Partial<Record<FieldName, string>>;

export interface MissingField {
	field: FieldName;
	label: string;
	reason: string;
}

export function isFieldName(name: string): name is FieldName {
	return Object.hasOwn(FIELD_LABELS, name);
}

/** De onde sai cada valor. Texto em vez do dado significa "não deu para saber, por este motivo". */
export interface FieldSources {
	client: ClientQualification | string;
	case: CaseSummary | string;
	proceeding: CaseSummary["proceedings"][number] | string;
	lawyer: OabRegistration | string;
	office: TenantSummary | string;
	now: Date;
}

type Resolved = { value: string } | { reason: string };

export function resolveFields(
	fields: readonly FieldName[],
	sources: FieldSources,
): { values: FieldValues; missing: MissingField[] } {
	const values: FieldValues = {};
	const missing: MissingField[] = [];
	for (const field of fields) {
		const result = resolveField(field, sources);
		if ("value" in result) values[field] = result.value;
		else {
			missing.push({
				field,
				label: FIELD_LABELS[field],
				reason: result.reason,
			});
		}
	}
	return { values, missing };
}

function resolveField(field: FieldName, sources: FieldSources): Resolved {
	const { client, lawyer, proceeding } = sources;
	const fromClient = (
		pick: (data: ClientQualification) => string | null,
	): Resolved => {
		if (typeof client === "string") return { reason: client };
		return present(pick(client), "Não está no cadastro do cliente.");
	};
	switch (field) {
		case "cliente.nome":
			return fromClient((data) => data.name);
		case "cliente.documento":
			return fromClient(
				(data) => data.document && formatDocument(data.document),
			);
		case "cliente.rg":
			return fromClient((data) => data.identityCard);
		case "cliente.nacionalidade":
			return fromClient((data) => data.nationality);
		case "cliente.estado_civil":
			return fromClient((data) => data.maritalStatus);
		case "cliente.profissao":
			return fromClient((data) => data.occupation);
		case "cliente.endereco":
			return fromClient((data) => data.address);
		case "cliente.email":
			return fromClient((data) => data.email);
		case "cliente.telefone":
			return fromClient((data) => data.phone);
		case "cliente.qualificacao":
			return typeof client === "string"
				? { reason: client }
				: qualification(client);
		case "caso.titulo":
			return typeof sources.case === "string"
				? { reason: sources.case }
				: { value: sources.case.title };
		case "processo.numero":
			return typeof proceeding === "string"
				? { reason: proceeding }
				: { value: formatCnj(proceeding.cnjNumber) };
		case "processo.tribunal":
			return typeof proceeding === "string"
				? { reason: proceeding }
				: { value: proceeding.courtCode };
		case "advogado.nome":
			return typeof lawyer === "string"
				? { reason: lawyer }
				: { value: lawyer.lawyerName };
		case "advogado.oab":
			return typeof lawyer === "string"
				? { reason: lawyer }
				: { value: `OAB/${lawyer.state} ${formatOab(lawyer.number)}` };
		case "escritorio.nome":
			return typeof sources.office === "string"
				? { reason: sources.office }
				: { value: sources.office.name };
		case "data.hoje":
			return { value: shortDate(today(sources.now)) };
		case "data.extenso":
			return { value: longDate(today(sources.now)) };
	}
}

function present(value: string | null, reason: string): Resolved {
	const text = value?.trim();
	return text ? { value: text } : { reason };
}

/** RG e e-mail entram se existirem; o resto é obrigatório para qualificar a parte (CPC, art. 319, II). */
function qualification(client: ClientQualification): Resolved {
	const required: [string, string | null][] =
		client.kind === "company"
			? [
					["CNPJ", client.document],
					["endereço", client.address],
				]
			: [
					["nacionalidade", client.nationality],
					["estado civil", client.maritalStatus],
					["profissão", client.occupation],
					["CPF", client.document],
					["endereço", client.address],
				];
	const absent = required.filter(([, value]) => !value?.trim());
	if (absent.length > 0) {
		const names = absent.map(([name]) => name).join(", ");
		return { reason: `Falta no cadastro do cliente: ${names}.` };
	}
	const document = formatDocument(client.document ?? "");
	const email = client.email?.trim() ? `, e-mail ${client.email.trim()}` : "";
	if (client.kind === "company") {
		return {
			value: `${client.name}, pessoa jurídica inscrita no CNPJ sob o nº ${document}${email}, com sede em ${client.address?.trim()}`,
		};
	}
	const identity = client.identityCard?.trim()
		? `, portador(a) do RG nº ${client.identityCard.trim()}`
		: "";
	return {
		value: `${client.name}, ${client.nationality?.trim()}, ${client.maritalStatus?.trim()}, ${client.occupation?.trim()}${identity}, inscrito(a) no CPF sob o nº ${document}${email}, residente e domiciliado(a) em ${client.address?.trim()}`,
	};
}

function formatDocument(document: string): string {
	const compact = document.toUpperCase().replace(/[^0-9A-Z]/g, "");
	if (compact.length === 11) {
		return compact.replace(/^(.{3})(.{3})(.{3})(.{2})$/, "$1.$2.$3-$4");
	}
	if (compact.length === 14) {
		return compact.replace(
			/^(.{2})(.{3})(.{3})(.{4})(.{2})$/,
			"$1.$2.$3/$4-$5",
		);
	}
	return document;
}

function formatCnj(digits: string): string {
	return digits.replace(
		/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
		"$1-$2.$3.$4.$5.$6",
	);
}

function formatOab(number: string): string {
	return number.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

const MONTHS = [
	"janeiro",
	"fevereiro",
	"março",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];

function shortDate(date: CivilDate): string {
	return date.split("-").reverse().join("/");
}

function longDate(date: CivilDate): string {
	const [year, month, day] = date.split("-").map(Number);
	return `${day === 1 ? "1º" : day} de ${MONTHS[(month ?? 1) - 1]} de ${year}`;
}
