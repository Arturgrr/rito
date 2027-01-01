import type { ClientSummary } from "@rito/contracts";
import { DatabaseError } from "@rito/db";
import { AppError, hideTaxIds, notFound } from "@rito/module-kit";
import type {
	ClientRecord,
	ClientRepository,
	NewClient,
	NewClientContact,
} from "../../repositories/client-repository.ts";
import { normalize } from "../text.ts";
import { toClientDetail } from "./client-views.ts";
import { taxIdSchema } from "./tax-id.ts";

export type ClientInput = Omit<
	NewClient,
	"id" | "tenantId" | "searchName" | "archivedAt" | "createdAt" | "updatedAt"
>;
export type ClientContactInput = Omit<
	NewClientContact,
	"id" | "tenantId" | "clientId" | "createdAt" | "updatedAt"
>;

export const FIELD_LABELS: Record<keyof ClientInput, string> = {
	kind: "tipo",
	name: "nome",
	document: "CPF/CNPJ",
	identityCard: "RG",
	nationality: "nacionalidade",
	maritalStatus: "estado civil",
	occupation: "profissão",
	email: "e-mail",
	phone: "telefone",
	address: "endereço",
	notes: "observações",
};

export async function requireClient(
	clients: ClientRepository,
	id: string,
	options: { lock?: boolean } = {},
): Promise<ClientRecord> {
	const row = await clients.findById(id, options);
	if (!row) throw notFound("Cliente");
	return row;
}

export async function loadClientDetail(clients: ClientRepository, id: string) {
	return toClientDetail(
		await requireClient(clients, id),
		await clients.listContacts(id),
	);
}

export function parseTaxId(
	kind: ClientSummary["kind"],
	value: string | null | undefined,
): string | null {
	if (!value) return null;
	const parsed = taxIdSchema[kind].safeParse(value);
	if (parsed.success) return parsed.data;
	const message = parsed.error.issues[0]?.message ?? "Documento inválido.";
	throw new AppError("invalid_input", message, {
		fields: [{ path: "/document", message }],
	});
}

export async function assertTaxIdIsFree(
	clients: ClientRepository,
	taxId: string | null,
	exceptId?: string,
) {
	if (!taxId) return;
	const existing = await clients.findIdByDocument(taxId, exceptId);
	if (existing) throw duplicateTaxId(existing);
}

/** Dois cadastros ao mesmo tempo passam pela conferência; quem perde esbarra na restrição do banco. */
export function rethrowDuplicateTaxId(error: unknown): never {
	throw error instanceof DatabaseError &&
		error.constraint === "clients_tenant_document_uq"
		? duplicateTaxId()
		: error;
}

function duplicateTaxId(clientId?: string): AppError {
	return new AppError(
		"conflict",
		"Já existe um cliente com este CPF ou CNPJ. Procure também nos arquivados.",
		clientId ? { clientId } : undefined,
	);
}

/** O nome empresarial do MEI costuma trazer o CPF do dono, e a busca não pode revelar isso a um agente. */
export const searchableName = (name: string) => normalize(hideTaxIds(name));
