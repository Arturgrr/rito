/** Papel de login usado pelo servidor. Sozinho não enxerga tabela nenhuma. */
export const APP_ROLE = "rito_app";
/** Lê só as caixas de saída, de todos os escritórios, para entregar eventos. */
export const DISPATCHER_ROLE = "rito_dispatcher";

const MODULE_NAME = /^[a-z][a-z_]{1,40}$/;

/** Cada módulo tem seu papel, com acesso apenas ao próprio schema. */
export function moduleRole(module: string): string {
	if (!MODULE_NAME.test(module)) {
		throw new Error(`Nome de módulo inválido: ${module}`);
	}
	return `rito_mod_${module}`;
}
