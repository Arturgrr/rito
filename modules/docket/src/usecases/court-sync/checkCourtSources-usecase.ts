import type { ModuleHealth } from "@rito/module-kit";
import type { DatajudProvider } from "../../providers/datajud-provider.ts";
import type { DjenProvider } from "../../providers/djen-provider.ts";

/** Saúde das fontes para quem cuida do servidor. Não consulta o tribunal. */
export class CheckCourtSourcesUseCase {
	readonly #djen: DjenProvider;
	readonly #datajud: DatajudProvider | null;

	constructor(deps: { djen: DjenProvider; datajud: DatajudProvider | null }) {
		this.#djen = deps.djen;
		this.#datajud = deps.datajud;
	}

	async execute(): Promise<ModuleHealth> {
		if (!this.#djen.available) {
			return { status: "degraded", detail: "O DJEN está fora do ar." };
		}
		if (!this.#datajud) {
			return {
				status: "ok",
				detail: "DataJud desligado: falta DATAJUD_API_KEY.",
			};
		}
		return this.#datajud.available
			? { status: "ok" }
			: { status: "degraded", detail: "O DataJud está fora do ar." };
	}
}
