import { expect, test } from "vitest";
import { checkBeforeHandling } from "./-handling.ts";

test("sem prazo criado, pergunta antes de marcar como tratada", () => {
	expect(checkBeforeHandling([])?.title).toBe(
		"Nenhum prazo foi criado a partir desta publicação",
	);
});

test("falha ao ler os prazos não passa por publicação sem pendência", () => {
	expect(checkBeforeHandling(undefined)?.title).toContain("Não deu");
});

test("sugestão por confirmar avisa; prazo já resolvido, não", () => {
	expect(
		checkBeforeHandling([{ status: "proposed" }, { status: "open" }])?.title,
	).toBe("1 prazo desta publicação falta confirmar");
	expect(
		checkBeforeHandling([{ status: "open" }, { status: "dismissed" }]),
	).toBeNull();
});
