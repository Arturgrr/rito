import { type CourtYear, days, recess } from "./types.ts";

const TRF6 = "https://portal.trf6.jus.br";

/**
 * A portaria vale "em todo o território nacional", mas não achei ato do próprio STJ. Conta como dia
 * útil, com aviso, até alguém confirmar.
 */
const CNJ_551 = {
	source: {
		title: "Portaria Presidência CNJ 551/2026, publicada pelo TRF2",
		url: "https://www.trf2.jus.br/sites/default/publico/motivo-ato/2026-11/portaria-presidencia-n-551-de-13-de-novembro-de-2026-cnj.pdf",
	},
	days: days(2026, "optional", {
		"11-12": "prazos suspensos no país pela Portaria CNJ 551/2026",
		"11-13": "prazos suspensos no país pela Portaria CNJ 551/2026",
	}),
};

export const trf6: CourtYear[] = [
	{
		courtCode: "TRF6",
		year: 2026,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Portaria Presi TRF6 1/2026",
				url: `${TRF6}/wp-content/uploads/2026/01/SEI_1571312_Portaria_Presi_1.pdf`,
			},
			{
				title: "Prazos suspensos na Quarta-feira de Cinzas",
				url: `${TRF6}/?p=118528`,
			},
			{
				title: "Prazos prorrogados em 7 e 8 de dezembro",
				url: `${TRF6}/justica-federal-da-6a-regiao-nao-tera-expediente-nos-dias-7-e-8-de-dezembro/`,
			},
			{
				title: "Decisão Presi 309/2026: expediente suspenso em 21/10",
				url: `${TRF6}/urgente-trf6-suspende-expediente-e-prazos-processuais-devido-a-indisponibilidade-de-sistemas/`,
			},
			{
				title:
					"Prazos suspensos em 12 e 13 de novembro (Portaria CNJ 551/2026)",
				url: `${TRF6}/atencao-trf6-informa-suspensao-dos-prazos-processuais-nos-dias-12-e-13-de-novembro/`,
			},
		],
		days: [
			...recess(2026),
			...days(2026, "suspended", {
				"11-12": "prazos suspensos pela Portaria CNJ 551/2026",
				"11-13": "prazos suspensos pela Portaria CNJ 551/2026",
			}),
			...days(2026, "closed", {
				"02-16": "Carnaval",
				"02-17": "Carnaval",
				"02-18": "Quarta-feira de Cinzas",
				"04-01": "Semana Santa",
				"04-02": "Semana Santa",
				"04-03": "Semana Santa",
				"04-21": "Tiradentes",
				"05-01": "Dia do Trabalho",
				// O art. 1º, VIII, fecha a 6ª Região inteira, embora a base seja a lei de Belo Horizonte.
				"06-04": "Corpus Christi",
				"08-11": "Dia do Advogado",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"10-21": "expediente suspenso por falha dos sistemas",
				"11-02": "Finados",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-07": "sem expediente",
				"12-08": "Dia da Justiça",
			}),
			...days(2026, "optional", {
				"04-20": "ponto facultativo",
				"06-05": "ponto facultativo",
				"08-10": "ponto facultativo",
				"10-30": "Dia do Servidor Público",
			}),
		],
	},
	{
		courtCode: "TRF6",
		year: 2027,
		coverage: "partial",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Recesso de 20/12/2026 a 06/01/2027",
				url: `${TRF6}/justica-federal-da-6a-regiao-tera-recesso-forense/`,
			},
		],
		days: recess(2027).filter((day) => day.date < "2027-02-01"),
	},
];

export const stj: CourtYear[] = [
	{
		courtCode: "STJ",
		year: 2026,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Portaria STJ/GP 1.010/2025, na página de horários do STJ",
				url: "https://www.stj.jus.br/sites/portalp/Paginas/Contato-e-ajuda/Fale-conosco/Horarios-de-funcionamento.aspx",
			},
			CNJ_551.source,
		],
		days: [
			...recess(2026),
			...CNJ_551.days,
			...days(2026, "closed", {
				"02-16": "Carnaval",
				"02-17": "Carnaval",
				"04-01": "Semana Santa",
				"04-02": "Semana Santa",
				"04-03": "Semana Santa",
				"04-21": "Tiradentes",
				"05-01": "Dia do Trabalho",
				"08-11": "Dia do Advogado",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"11-02": "Finados",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-08": "Dia da Justiça",
			}),
			...days(2026, "optional", {
				"02-18": "Quarta-feira de Cinzas",
				"04-20": "ponto facultativo",
				"06-04": "Corpus Christi",
				"06-05": "ponto facultativo",
				"08-10": "ponto facultativo",
				"10-28": "Dia do Servidor Público",
				"12-07": "ponto facultativo",
			}),
		],
	},
	{
		courtCode: "STJ",
		year: 2027,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Calendário STJ/CJF 2027 (feriados)",
				url: "https://www.stj.jus.br/sites/portalp/SiteAssets/documentos/calendario_stj_2027.pdf",
			},
			{
				title: "Portaria STJ/GP 991/2026, reproduzida pelo Migalhas",
				url: "https://www.migalhas.com.br/quentes/471075/stj-divulga-calendario-de-feriados-e-pontos-facultativos-de-2027",
			},
		],
		days: [
			...recess(2027),
			...days(2027, "closed", {
				"02-08": "Carnaval",
				"02-09": "Carnaval",
				"03-24": "Semana Santa",
				"03-25": "Semana Santa",
				"03-26": "Semana Santa",
				"04-21": "Tiradentes",
				"05-01": "Dia do Trabalho",
				"08-11": "Dia do Advogado",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"11-01": "Dia de Todos os Santos",
				"11-02": "Finados",
				"11-15": "Proclamação da República",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-08": "Dia da Justiça",
			}),
			...days(2027, "optional", {
				"02-10": "Quarta-feira de Cinzas",
				"05-27": "Corpus Christi",
				"05-28": "ponto facultativo",
				"09-06": "ponto facultativo",
				"10-11": "ponto facultativo",
				"10-29": "Dia do Servidor Público",
			}),
		],
	},
];
