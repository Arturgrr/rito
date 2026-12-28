import { type CourtYear, days, recess } from "./types.ts";

const ONLINE = "https://www8.tjmg.jus.br/servicos/gj/calendario/index.jsp";

export const tjmg: CourtYear[] = [
	{
		courtCode: "TJMG",
		year: 2026,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title:
					"Portaria Conjunta 1.798/PR/2026, consolidada até a 1.890/PR/2026",
				url: "https://www8.tjmg.jus.br/institucional/at/pdf/pc17982026.pdf",
			},
			{
				title: "Suspensão de prazos em 12 e 13/11/2026 (Portaria CNJ 551/2026)",
				url: "https://tjmg.jus.br/portal-tjmg/informes/trf6-prazos-processuais-suspensos-nos-dias-12-e-13-de-novembro.htm",
			},
		],
		days: [
			...recess(2026),
			...days(2026, "closed", {
				"02-16": "Carnaval",
				"02-17": "Carnaval",
				"02-18": "Quarta-feira de Cinzas",
				"04-01": "Semana Santa",
				"04-02": "Semana Santa",
				"04-03": "Semana Santa",
				"04-20": "sem expediente forense",
				"04-21": "Tiradentes e Data Magna de Minas Gerais",
				"05-01": "Dia do Trabalho",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"10-30": "Dia do Funcionário Público",
				"11-02": "Finados",
				"11-15": "Proclamação da República",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-07": "sem expediente forense",
				"12-08": "Dia da Justiça",
			}),
			...days(2026, "suspended", {
				"11-12": "prazos suspensos pela Portaria CNJ 551/2026",
				"11-13": "prazos suspensos pela Portaria CNJ 551/2026",
			}),
			// Arts. 2º e 3º: Belo Horizonte e as comarcas em que o município decretou o feriado.
			...days(2026, "local", {
				"06-04": "Corpus Christi",
				"06-05": "sexta-feira depois de Corpus Christi",
			}),
		],
	},
	{
		courtCode: "TJMG",
		year: 2027,
		coverage: "official",
		capturedOn: "2026-12-27",
		sources: [
			{
				title: "Calendário de Feriados do Portal TJMG, ano 2027",
				url: `${ONLINE}?tipoFeriado=todos&comarca=null&mes=null&ano=2027&btn_pesquisar=Pesquisar`,
			},
			{
				title: "Portaria Conjunta 1.891/PR/2026 (recesso e janeiro de 2027)",
				url: "https://www8.tjmg.jus.br/institucional/at/pdf/pc18912026.pdf",
			},
		],
		note: "O calendário de 2027 do TJMG veio da página de feriados do tribunal. A portaria do ano, que costuma trazer pontes e o Dia do Servidor, ainda não saiu; esses dias contaram como úteis.",
		days: [
			...recess(2027),
			...days(2027, "closed", {
				"02-08": "Carnaval",
				"02-09": "Carnaval",
				"02-10": "Quarta-feira de Cinzas",
				"03-24": "Semana Santa",
				"03-25": "Semana Santa",
				"03-26": "Semana Santa",
				"04-21": "Tiradentes",
				"05-01": "Dia do Trabalho",
				"09-07": "Independência do Brasil",
				"10-12": "Nossa Senhora Aparecida",
				"11-02": "Finados",
				"11-15": "Proclamação da República",
				"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
				"12-08": "Dia da Justiça",
			}),
			...days(2027, "local", {
				"05-27": "Corpus Christi",
				"05-28": "sexta-feira depois de Corpus Christi",
			}),
		],
	},
];
