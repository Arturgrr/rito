/** Nomes dos clientes de um caso. Sem nome é falha do cadastro de clientes, e precisa aparecer. */
export function clientNames(
	clients: readonly { name: string | null }[],
): string {
	if (clients.length === 0) return "Sem cliente";
	return clients
		.map(({ name }) => name ?? "Nome indisponível agora")
		.join(", ");
}
