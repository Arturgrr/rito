import { type CourtYear, days, recess } from "./types.ts";

const PORTAL = "https://portal.trt3.jus.br/internet";

/** Vale para o TST e todos os TRTs. O texto do ato foi conferido pela página oficial do TRT4. */
const JANUARY_2027 = {
	source: {
		title: "Ato Conjunto TST.CSJT.GP 82/2026, resumido pelo TRT4",
		url: "https://www.trt4.jus.br/portais/trt4/modulos/noticias/51170787",
	},
	days: days(2027, "suspended", {
		"01-21":
			"prazos suspensos na Justiça do Trabalho (Ato TST.CSJT.GP 82/2026)",
		"01-22":
			"prazos suspensos na Justiça do Trabalho (Ato TST.CSJT.GP 82/2026)",
	}),
};

/** Vale para o TST e todos os TRTs. */
const NOVEMBER_2026 = {
	source: {
		title: "Ato Conjunto TST.CSJT.GP 68/2026, na página do TST",
		url: "https://www.tst.jus.br/-/jt-suspende-contagem-de-prazos-processuais-por-dois-dias-apos-instabilidade-no-microsoft-365",
	},
	days: days(2026, "suspended", {
		"11-12":
			"prazos suspensos na Justiça do Trabalho (Ato TST.CSJT.GP 68/2026)",
		"11-13":
			"prazos suspensos na Justiça do Trabalho (Ato TST.CSJT.GP 68/2026)",
	}),
};

export const trt3: CourtYear[] = [
	{
		courtCode: "TRT3",
		year: 2026,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Resolução Administrativa TRT3 109/2025",
				url: `${PORTAL}/conheca-o-trt/comunicacao/noticias-institucionais/downloads/resolucao-administrativa-n-109-de-12-de-agosto-de-2025.pdf`,
			},
			NOVEMBER_2026.source,
		],
		days: [
			...recess(2026),
			...NOVEMBER_2026.days,
			...days(2026, "closed", {
				"02-16": "Carnaval",
				"02-17": "Carnaval",
				"02-18": "Quarta-feira de Cinzas",
				"04-01": "Semana Santa",
				"04-02": "Semana Santa",
				"04-03": "Semana Santa",
				"04-20": "suspensão de expediente",
				"04-21": "Tiradentes",
				"05-01": "Dia do Trabalhador",
				"08-14": "Dia do Advogado (transferido de 11/08)",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"10-30": "Dia do Servidor Público (transferido de 28/10)",
				"11-01": "Dia de Todos os Santos",
				"11-02": "Finados",
				"11-15": "Proclamação da República",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-08": "Dia da Justiça",
			}),
			...days(2026, "local", {
				"06-04": "Corpus Christi",
				"06-05": "sexta-feira depois de Corpus Christi",
			}),
		],
	},
	{
		courtCode: "TRT3",
		year: 2027,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Resolução Administrativa TRT3 193/2026",
				url: `${PORTAL}/conheca-o-trt/comunicacao/noticias-institucionais/downloads/ra-193-2026.pdf`,
			},
			JANUARY_2027.source,
		],
		days: [
			...recess(2027),
			...JANUARY_2027.days,
			...days(2027, "closed", {
				"02-08": "Carnaval",
				"02-09": "Carnaval",
				"02-10": "Quarta-feira de Cinzas",
				"03-24": "Semana Santa",
				"03-25": "Semana Santa",
				"03-26": "Semana Santa",
				"04-21": "Tiradentes",
				"05-01": "Dia do Trabalhador",
				"08-11": "Dia do Advogado",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"10-29": "Dia do Servidor Público (transferido de 28/10)",
				"11-01": "Dia de Todos os Santos",
				"11-02": "Finados",
				"11-15": "Proclamação da República",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-08": "Dia da Justiça",
			}),
			// Item II: feriado municipal de Belo Horizonte, não do Estado.
			...days(2027, "local", { "05-27": "Corpus Christi" }),
		],
	},
];

const TST_CALENDAR = {
	title:
		"Calendário TST/CSJT 2026 e 2027 (Atos Conjuntos TST.CSJT.GP 61/2025, 5/2026 e 63/2026)",
	url: "https://www.tst.jus.br/documents/d/guest/calendario-2026-e-2027-tst-csjt-pdf",
};

export const tst: CourtYear[] = [
	{
		courtCode: "TST",
		year: 2026,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [TST_CALENDAR, NOVEMBER_2026.source],
		days: [
			...recess(2026),
			...NOVEMBER_2026.days,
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
				"11-01": "Dia de Todos os Santos",
				"11-02": "Finados",
				"11-15": "Proclamação da República",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-08": "Dia da Justiça",
			}),
			...days(2026, "optional", {
				"02-18": "Quarta-feira de Cinzas",
				"04-20": "ponto facultativo",
				"06-04": "Corpus Christi",
				"06-05": "ponto facultativo",
				"08-10": "ponto facultativo",
				"10-30": "Dia do Servidor Público",
				"12-07": "ponto facultativo",
			}),
		],
	},
	{
		courtCode: "TST",
		year: 2027,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [TST_CALENDAR, JANUARY_2027.source],
		days: [
			...recess(2027),
			...JANUARY_2027.days,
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
