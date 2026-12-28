/**
 * Telas do Rito para onde os avisos levam. Apontam para a lista com o `id` na consulta, então o link
 * abre algo útil mesmo que a tela ainda não saiba destacar o item. Se a rota mudar na web, mude aqui.
 */
export const paths = {
	home: "/hoje",
	deadlines: "/prazos",
	deadline: (id: string) => `/prazos?id=${id}`,
	appointment: (id: string) => `/agenda?id=${id}`,
	notice: (id: string) => `/publicacoes?id=${id}`,
	notices: "/publicacoes",
	case: (id: string) => `/casos/${id}`,
	oabs: "/configuracoes/oabs",
	settings: "/configuracoes",
	courtSync: "/publicacoes",
	document: (id: string) => `/documentos?id=${id}`,
	preferences: "/configuracoes",
} as const;

export const absoluteUrl = (publicUrl: string, path: string) =>
	new URL(path, publicUrl).toString();
