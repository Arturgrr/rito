import { createModuleTestApp } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createOffice,
	createWorld,
	djenItem,
	djenLawyer,
	jsonResponse,
	type Office,
	TODAY,
} from "../../testing/courts.ts";
import {
	cursors,
	djenStatus,
	doubts,
	idsOf,
	oabOf,
	stored,
	withLawyer,
} from "../../testing/djen-probes.ts";

let database: Awaited<ReturnType<typeof createWorld>>["database"];
let office: Office;
beforeAll(async () => {
	({ database } = await createWorld());
});
beforeEach(() => {
	office = createOffice(database);
});
afterAll(() => database?.close());

test("OAB com letra acha a forma com hífen e marca como duvidosa a que veio sem letra", async () => {
	office.addOab("1053B", "Maria de Teste");
	const mine = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053-B", "MG")],
	});
	const withoutLetter = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053", "MG")],
	});
	const someoneElse = djenItem({
		destinatarioadvogados: [djenLawyer("FULANO EXEMPLAR", "1053", "MG")],
	});
	office.courts.items = [mine, withoutLetter, someoneElse];
	await office.sync();
	expect(await doubts(office)).toEqual({
		[mine.id]: false,
		[withoutLetter.id]: true,
		[someoneElse.id]: true,
	});
});

test("OAB com menos de 6 dígitos: o DJEN ignora o zero à esquerda e a consulta funciona", async () => {
	office.addOab("12345");
	office.courts.items = Array.from({ length: 5 }, () => djenItem());
	office.courts.items.push(
		djenItem({
			destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "012345", "MG")],
		}),
	);
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(6);
	expect(await cursors(office)).toMatchObject([{ failures: 0 }]);
	expect(new Set(office.courts.calls.map(oabOf))).toEqual(new Set(["12345"]));
});

test("nome que não bate ou letra que falta não descarta: entra com a marca de conferir", async () => {
	office.addOab("1234B", "Maria Lima");
	office.addOab("777", "Ana Lima");
	const noLetter = withLawyer("M. A. DE SOUZA", "1234");
	const prefixed = withLawyer("A. SOUZA", "MG777");
	const certain = withLawyer("ANA LIMA", "000777/MG");
	office.courts.items = [noLetter, prefixed, certain];
	// O DJEN pode achar por um índice diferente do que mostra.
	office.courts.intercept = ({ url }) =>
		url.searchParams.get("numeroOab") === "777" &&
		url.searchParams.get("dataDisponibilizacaoFim") === TODAY
			? jsonResponse({
					status: "success",
					count: 2,
					items:
						url.searchParams.get("pagina") === "1" ? [prefixed, certain] : [],
				})
			: null;
	await office.sync();
	expect(await doubts(office)).toEqual({
		[noLetter.id]: true,
		[prefixed.id]: true,
		[certain.id]: false,
	});
	expect(await office.rows("sync_problems")).toEqual([]);
});

test("a dúvida some quando outra consulta confirma que a publicação é do escritório", async () => {
	office.addOab("12345", "Joana Exemplo");
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	expect(await doubts(office)).toEqual({ [item.id]: true });
	office.addCase();
	office.clock.advanceHours(7);
	await office.sync();
	expect(await doubts(office)).toEqual({ [item.id]: false });
});

test("só outra letra com outro nome fica de fora, e mesmo assim aparece para conferir", async () => {
	office.addOab("1053B", "Maria de Teste");
	office.courts.ignoresOabLetter = true;
	const mine = withLawyer("MARIA DE TESTE", "1053-B");
	const renamed = withLawyer("MARIA EXEMPLAR", "1053-A");
	const stranger = withLawyer("FULANO EXEMPLAR", "1053-A");
	office.courts.items = [mine, renamed, stranger];
	await office.sync();
	expect(await doubts(office)).toEqual({
		[mine.id]: false,
		[renamed.id]: true,
	});
	const app = await createModuleTestApp(office.routes, () => office.ctx);
	const problems = async () => (await app.inject("/sync")).json().problems;
	const [problem, ...rest] = await problems();
	expect(rest).toEqual([]);
	expect(problem).toMatchObject({
		kind: "not_yours",
		externalKey: String(stranger.id),
		reason: expect.stringContaining("outra letra"),
		raw: expect.stringContaining("FULANO EXEMPLAR"),
	});
	expect((await cursors(office))[0]).toMatchObject({ failures: 0 });

	// Conferida, não volta.
	await app.inject({
		method: "POST",
		url: `/sync/problems/${problem.id}/resolve`,
	});
	office.clock.advanceHours(7);
	await office.sync();
	expect(await problems()).toEqual([]);
	expect((await djenStatus(office))?.status).toBe("ok");
});

test("publicação de outra advogada do escritório não vira pendência da primeira", async () => {
	office.addOab("1053B", "Maria de Teste");
	office.addOab("1053A", "Fulana Exemplar");
	office.courts.ignoresOabLetter = true;
	office.courts.items = [withLawyer("FULANA EXEMPLAR", "1053-A")];
	await office.sync();
	office.clock.advanceHours(7);
	await office.sync();
	office.clock.advanceHours(7);
	await office.sync();
	const open = (await office.rows("sync_problems")).filter(
		(row) => row.resolved_at === null,
	);
	expect(open).toEqual([]);
	expect(await office.rows("notices")).toHaveLength(1);
});

test("registro de OAB em formato estranho não vira publicação sumida", async () => {
	office.addCase();
	office.courts.items = [
		{ uf: null, number: "12345" },
		{ uf: "MG", number: "MG12345" },
		{ uf: "MG", number: "12345/MG" },
	].map(({ uf, number }) => {
		const item = djenItem();
		const [lawyer] = item.destinatarioadvogados;
		if (lawyer)
			Object.assign(lawyer.advogado, { numero_oab: number, uf_oab: uf });
		return item;
	});
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(3);
	// A busca pela OAB nunca trouxe estas: não dá para dizer que sumiram.
	office.addOab();
	await office.sync();
	office.clock.advanceHours(7);
	await office.sync();
	expect(await office.rows("sync_problems")).toEqual([]);
	expect((await djenStatus(office))?.status).toBe("ok");
});

test("OAB com letra: forma que o DJEN não aceita não derruba as outras", async () => {
	office.addOab("1053B", "Maria de Teste");
	const mine = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053-B", "MG")],
	});
	office.courts.items = [mine];
	office.courts.intercept = (call) =>
		oabOf(call) === "1053B" ? new Response("", { status: 400 }) : null;
	await office.sync();
	expect(await stored(office)).toEqual(idsOf(mine));
	expect((await djenStatus(office))?.status).toBe("ok");
});
