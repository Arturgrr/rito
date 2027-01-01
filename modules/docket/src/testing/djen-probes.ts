import { createModuleTestApp } from "@rito/module-kit/testing";
import { djenItem, djenLawyer, type Office } from "./courts.ts";

/** Testes que gravam centenas de publicações, com a máquina ocupada por outros pacotes. */
export const BULK_TIMEOUT_MS = 60_000;

export const cursors = (office: Office) => office.rows("sync_cursors");

export const djenStatus = async (office: Office) =>
	(await office.useCases.listSourceStatuses.execute(office.ctx)).find(
		({ source }) => source === "djen",
	);

/** Sem OAB cadastrada a fonte nunca fica "ok"; aqui interessa só se a consulta deu certo. */
export const allRead = async (office: Office) =>
	(await cursors(office)).every(
		(row) => row.failures === 0 && row.last_success_at !== null,
	);

/** Comunicações gravadas, pelo identificador do tribunal. */
export const stored = async (office: Office) =>
	(await office.rows("notice_communications")).map((row) =>
		String(row.external_id),
	);
export const idsOf = (...items: { id: number }[]) =>
	items.map(({ id }) => String(id));

/** O primeiro alvo, como a tela mostra. */
export const targetView = async (office: Office) => {
	const app = await createModuleTestApp(office.routes, () => office.ctx);
	return (await app.inject("/sync")).json().targets[0];
};

/** Comunicação → "confira se é sua". */
export async function doubts(office: Office) {
	const notices = await office.rows("notices");
	const rows = await office.rows("notice_communications");
	return Object.fromEntries(
		rows.map((row) => [
			row.external_id,
			notices.find(({ id }) => id === row.notice_id)?.ownership_doubtful,
		]),
	);
}

export const oabOf = (call: { url: URL }) =>
	call.url.searchParams.get("numeroOab");

export const withLawyer = (name: string, oab: string) =>
	djenItem({ destinatarioadvogados: [djenLawyer(name, oab, "MG")] });
