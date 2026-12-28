import { expect, test } from "vitest";
import { readProposals } from "./notice-proposals.ts";

/**
 * Textos no estilo dos tribunais (nenhum é real), com TODOS os vencimentos que uma pessoa acharia.
 * TJMG, disponível em 01/03/2027 e publicado em 02/03. Contas feitas à mão, em março de 2027:
 * úteis: 3, 4, 5, 8, 9 (5º), 10, 11, 12 (8º), 15, 16 (10º), 17, 18, 19, 22, 23 (15º), 24 a 26 fechado,
 * 29, 30, 31, 01/04, 02/04 (20º), 5 a 9 (25º), 12 a 16/04 (30º).
 */
const D = {
	provisional: "2027-03-03",
	today: "2027-03-02",
	h24: "2027-03-03",
	h48: "2027-03-04",
	h72: "2027-03-05",
	u1: "2027-03-03",
	u2: "2027-03-04",
	u3: "2027-03-05",
	u5: "2027-03-09",
	u8: "2027-03-12",
	u10: "2027-03-16",
	u15: "2027-03-23",
	u20: "2027-04-02",
	u30: "2027-04-16",
	/** Corridos: 3/03 é o primeiro; o que cai em dia fechado vai para o próximo útil. */
	c3: "2027-03-05",
	c5: "2027-03-08",
	c8: "2027-03-10",
	c10: "2027-03-12",
	c15: "2027-03-17",
} as const;

/** `D.provisional`: o Rito não entende tudo, mas precisa mandar uma pessoa ler já. */
const corpus: [text: string, ...due: string[]][] = [
	// Formas comuns
	[
		"Intime-se a parte autora para réplica no prazo de 15 (quinze) dias.",
		D.u15,
	],
	["Vista à parte contrária por 5 (cinco) dias úteis.", D.u5],
	["Manifestem-se as partes, em 10 (dez) dias, sobre o laudo pericial.", D.u10],
	["Ficam as partes intimadas para especificar provas em 05 dias.", D.u5],
	["PRAZO: 15 DIAS ÚTEIS", D.u15],
	["Prazo : 8 ( oito ) dias .", D.u8],
	["Prazo de oito dias para contrarrazões ao recurso ordinário.", D.u8],
	["prazo-15-dias", D.u15],
	["PRAZO -5 DIAS", D.u5],
	["Prazo de 15(quinze)dias.", D.u15],
	["No prazo comum e improrrogável de 5 (cinco) dias, digam as partes.", D.u5],
	[
		"Emende o autor a inicial, em quinze dias, sob pena de indeferimento.",
		D.u15,
	],
	["Apresentar contestação dentro de 15 dias.", D.u15],
	["Cumpra-se dentro do prazo de trinta dias úteis.", D.u30],
	["Prazo de 20 (vinte) dias úteis para embargos à ação monitória.", D.u20],
	["Digam as partes em cinco dias.", D.u5],
	["Diga o exequente, em 5 [cinco] dias.", D.u5],
	["Comprove o pagamento das custas em 05(cinco)dias.", D.u5],
	["Junte procuração no prazo legal de 15 dias.", D.u15],
	["Intimação para, querendo, impugnar em até 15 dias.", D.u15],
	["Prazo de 5 (cinco) d.u.", D.u5],
	["Prazo de 10 d.u. para manifestação.", D.u10],
	["Oferecer resposta em 15d.", D.u15],
	["No prazo máximo de 3 (três) dias, pague o débito.", D.u3],
	["Prazo de um dia útil para regularização.", D.u1],
	["em, no máximo, 5 dias, junte os documentos", D.u5],
	// Dias corridos
	["Prazo de 10 dia(s) corrido(s).", D.c10],
	["Prazo corrido de 10 dias.", D.c10],
	["Prazo contínuo de dez dias.", D.c10],
	["Pagar em 10 dias a contar da intimação, em dias corridos.", D.c10],
	["Prazo de 15 (quinze) dias consecutivos.", D.c15],
	["Desocupe o imóvel em 15 dias, contados de forma ininterrupta.", D.c15],
	["Prazo de 5 dias. Contagem em dias corridos.", D.c5],
	["Prazo de 15 dias úteis, ou seja, não em dias corridos.", D.c15],
	["Prazo de 3 (três) dias seguidos.", D.c3],
	// Listas
	["Prazo de cinco e dez dias, sucessivamente.", D.u5, D.u10],
	["Prazos de dez e quinze dias, respectivamente.", D.u10, D.u15],
	["Autor e réu, em 5 e 10 dias.", D.u5, D.u10],
	["Prazo de 05 (cinco) e 10 (dez) dias.", D.u5, D.u10],
	["Prazos de 5, 10 e 15 dias.", D.u5, D.u10, D.u15],
	["Prazo de 5/10 dias.", D.u5, D.u10],
	["Prazo de 5 a 10 dias.", D.u5, D.u10],
	["Prazo de 5 ou 10 dias, conforme o caso.", D.u5, D.u10],
	["15 (quinze) dias para contestação; 05 (cinco) para réplica.", D.u15, D.u5],
	["15 dias para contestar e 5 para juntar o contrato.", D.u15, D.u5],
	[
		"Contestação em 15 dias; réplica em 10 dias; provas em 5 dias.",
		D.u15,
		D.u10,
		D.u5,
	],
	[
		"5 dias para o autor, 10 dias para o réu e 15 dias para o MP.",
		D.u5,
		D.u10,
		D.u15,
	],
	["Prazo de cinco dias para o autor e de oito para o réu.", D.u5, D.u8],
	// Curto sem preposição junto de longo
	[
		"Concedo 5 (cinco) dias para juntada. Após, cite-se para contestar no prazo de 15 dias.",
		D.u5,
		D.u15,
	],
	[
		"Assino 5 dias para o preparo. Contrarrazões no prazo de 15 dias.",
		D.u5,
		D.u15,
	],
	["Defiro 10 dias ao autor. Contestação no prazo de 15 dias.", D.u10, D.u15],
	["Faculto ao réu 3 dias. Contestação no prazo de 15 dias.", D.u3, D.u15],
	[
		"Vista ao embargado, 5 (cinco) dias. Recurso no prazo de 15 dias.",
		D.u5,
		D.u15,
	],
	[
		"Fixo 48 horas para cumprimento. Contestação no prazo de 15 dias.",
		D.h48,
		D.u15,
	],
	["Prorrogo por mais 5 dias. Contestação no prazo de 15 dias.", D.u5, D.u15],
	["Aguarde-se por 10 dias. Contestação no prazo de 15 dias.", D.u10, D.u15],
	["Renovo por 5 dias a vista. Recurso no prazo de 15 dias.", D.u5, D.u15],
	["Dê-se vista por cinco dias. Recurso no prazo de 15 dias.", D.u5, D.u15],
	["Autor: 5 dias. Réu: 15 dias.", D.u5, D.u15],
	[
		"Contrarrazões ao recurso interposto nos autos: 5 dias. Perícia no prazo de 15 dias.",
		D.u5,
		D.u15,
	],
	// Horas
	["Cumpra-se em até 48 horas.", D.h48],
	[
		"Restabeleça o benefício em até 24h. Contestação no prazo de 15 dias.",
		D.h24,
		D.u15,
	],
	[
		"Responda em até quarenta e oito horas. Recurso no prazo de 15 dias.",
		D.h48,
		D.u15,
	],
	["Prazo de 48hrs.", D.h48],
	["Prazo de 72 (setenta e duas) hs.", D.h72],
	[
		"Manifeste-se nas 24 horas seguintes. Recurso no prazo de 15 dias.",
		D.h24,
		D.u15,
	],
	["Cumprir em 2 horas.", D.today],
	["Informe em 12h o endereço.", D.today],
	[
		"Religue a energia em 4 (quatro) horas. Contestação no prazo de 15 dias.",
		D.today,
		D.u15,
	],
	["Prazo de vinte e quatro horas para o preparo.", D.h24],
	[
		"No prazo de 24 (vinte e quatro) a 48 (quarenta e oito) horas.",
		D.h24,
		D.h48,
	],
	// Extenso, contradição e unidade no parêntese
	["Prazo de 5 (dez dias).", D.u5],
	["Prazo de 15 (cinco dias).", D.u5],
	["Prazo de 15 (cinco) dias.", D.u5],
	["Prazo de quinze (15) dias.", D.u15],
	["Prazo de 15 (quinze dias) para contestar.", D.u15],
	["Prazo de vinte (20) dias úteis.", D.u20],
	["Prazo de 5 - cinco - dias.", D.u5],
	["Prazo de 5, cinco, dias.", D.u5],
	["Prazo de 5 (cinco) (dias úteis).", D.u5],
	// Datas
	[
		"Pague até o dia 10 de março de 2027. Recurso no prazo de 15 dias.",
		"2027-03-10",
		D.u15,
	],
	["Pague até 10/03/27. Recurso no prazo de 15 dias.", "2027-03-10", D.u15],
	[
		"Deposite até às 18h do dia 05/03/2027. Recurso no prazo de 15 dias.",
		"2027-03-05",
		D.u15,
	],
	[
		"Prazo fatal: 05/03/2027. Recurso no prazo de 15 dias.",
		"2027-03-05",
		D.u15,
	],
	[
		"Data limite: 05.03.2027. Recurso no prazo de 15 dias.",
		"2027-03-05",
		D.u15,
	],
	[
		"Prazo final em 5-3-2027. Recurso no prazo de 15 dias.",
		"2027-03-05",
		D.u15,
	],
	["Vencimento: 12/03/2027. Recurso no prazo de 15 dias.", "2027-03-12", D.u15],
	["Entregue o laudo até 1º de abril de 2027.", "2027-04-01"],
	["Cumpra até 10 de março. Recurso no prazo de 15 dias.", "2027-03-10", D.u15],
	["Cumpra até dez de março de 2027.", "2027-03-10"],
	["Cumpra até o dia 10 (dez) de março de 2027.", "2027-03-10"],
	["Cumpra até 10/03. Recurso no prazo de 15 dias.", "2027-03-10", D.u15],
	[
		"O prazo se encerra em 11/03/2027. Recurso em 15 dias.",
		"2027-03-11",
		D.u15,
	],
	["Cumpra até o dia 10. Recurso no prazo de 15 dias.", D.provisional, D.u15],
	["Cumpra impreterivelmente até 09/03/2027 às 17h.", "2027-03-09"],
	["Prazo: 09/03/2027.", "2027-03-09"],
	["Cumpra até 2027-03-10.", "2027-03-10"],
	// Contados para trás. 08/03 menos 10 dias já passou; 30/04 menos 10 úteis é 15/04 (21 é Tiradentes).
	[
		"Rol de testemunhas até 10 dias antes da audiência designada para 08/03/2027.",
		D.provisional,
	],
	[
		"Quesitos com antecedência mínima de 10 dias da perícia de 30/04/2027.",
		"2027-04-15",
	],
	["Rol até 10 dias corridos antes da audiência de 30/04/2027.", "2027-04-20"],
	["Junte o rol 5 dias antes da audiência.", D.provisional],
	["Documentos em até 48 horas antes da sessão de julgamento.", D.provisional],
	// Semanas, meses, dia útil do mês
	["Entregue o laudo em duas semanas.", D.u10],
	["Comprove em 1 (uma) semana.", "2027-03-09"],
	[
		"Pague até o 5º (quinto) dia útil. Recurso no prazo de 15 dias.",
		D.u5,
		D.u15,
	],
	["Pague até o quinto dia útil do mês seguinte.", D.u5],
	["Prazo de 2 (dois) meses para habilitação.", D.provisional],
	[
		"Suspendo o feito por 6 meses. Recurso no prazo de 15 dias.",
		D.provisional,
		D.u15,
	],
	["Prazo de um ano para dar andamento.", D.provisional],
	// Nomes e prazo sem número
	["Manifeste-se no tríduo legal.", D.u3],
	["Recorra no quinquídio.", D.u5],
	["Contraminuta no octídio legal.", D.u8],
	[
		"Apresente embargos no prazo legal. Recurso no prazo de 15 dias.",
		D.provisional,
		D.u15,
	],
	[
		"Prazo legal para embargos. Contestação no prazo de 15 dias.",
		D.provisional,
		D.u15,
	],
	["Cumpra no prazo da lei.", D.provisional],
	[
		"Observe o prazo fixado na decisão de id 123. Contestação em 15 dias, contados da citação, na forma do art. 335 do CPC e com as advertências do art. 344, sob as penas da lei e sem nova intimação, observada a gratuidade de justiça já concedida ao autor. Cumpra-se no prazo assinalado.",
		D.provisional,
		D.u15,
	],
	[
		"Cumpra-se imediatamente. Contestação no prazo de 15 dias.",
		D.provisional,
		D.u15,
	],
	[
		"Junte o rol até a audiência. Contestação no prazo de 15 dias.",
		D.provisional,
		D.u15,
	],
	["Vista às partes.", D.provisional],
	["Sentença publicada. P.R.I.", D.provisional],
	["Julgo procedente o pedido. Custas pelo réu.", D.provisional],
	["Conheço e nego provimento ao agravo.", D.provisional],
	["", D.provisional],
	// Suspensão e prazos longos
	["Suspendo o processo pelo prazo de 180 dias.", D.provisional],
	[
		"Defiro a suspensão por 30 dias. Após, 5 dias para manifestação.",
		D.u5,
		D.provisional,
	],
	["Alvará com validade de 90 dias. Intimem-se.", D.provisional],
	["Prazo de 1.000 dias.", D.provisional],
	["Prazo de 60 dias úteis para comprovar a implantação.", D.provisional],
	// Penas, idade, passado e jornada não viram prazo, mas não escondem nada
	["Pena de 30 dias de detenção. Apele em 5 dias.", D.c5],
	["Condeno a 10 dias-multa. Prazo de 5 dias.", D.u5],
	["Trabalhou há 90 dias na empresa. Manifeste-se em 5 dias.", D.u5],
	["Jornada de 8 horas diárias. Recurso no prazo de 8 dias.", D.u8],
	[
		"Internado há 10 dias. Forneça o remédio em 24 horas.",
		D.h24,
		D.provisional,
	],
	["Audiência às 14 horas. Contestação no prazo de 15 dias.", D.u15],
	[
		"Audiência em 09/03/2027, às 14h30. Contestação em 15 dias.",
		D.u15,
		D.provisional,
	],
	// Matéria penal
	["Vara Criminal. Prazo de 15 dias úteis.", D.c15],
	["Recebo a denúncia. Resposta à acusação em 10 dias.", D.c10],
	["Habeas corpus denegado. Prazo de 5 dias.", D.c5],
	["Réu preso. Alegações finais em 5 (cinco) dias úteis.", D.c5],
	["O sentenciado agravou. Contrarrazões em 5 dias.", D.c5],
	["Medida protetiva deferida. Manifestação em 5 dias.", D.c5],
	["Vara de Tóxicos. Prazo de 10 dias.", D.c10],
	["Violência contra a mulher. Prazo de 5 dias.", D.c5],
	["Vara de Execuções Penais. Prazo de 5 dias.", D.c5],
	["Execução da pena. Prazo de 5 dias.", D.c5],
	["Ato infracional. Prazo de 10 dias.", D.c10],
	["Lei 11.343/06. Memoriais em 5 dias.", D.c5],
	["Preso em flagrante. Prazo de 24 horas.", D.h24],
	["Queixa-crime. Prazo de 15 dias.", D.c15],
	// Cível que lembra matéria penal
	["Execução de título. Impugnação em 15 dias, sob pena de multa.", D.u15],
	["Preço vil. Impugne a avaliação em 5 dias.", D.u5],
	["Cláusula penal. Manifeste-se em 5 dias.", D.u5],
	["Benefício de auxílio-reclusão. Recurso em 10 dias.", D.u10],
	// Texto sujo
	["prazo&nbsp;de&nbsp;15&nbsp;dias", D.u15],
	["<p>prazo de <b>5</b> (<i>cinco</i>)<br>dias</p>", D.u5],
	["p r a z o  de 5 dias", D.u5],
	["prazo de 5 (cinco)\n\n   dias\u200b úteis", D.u5],
	["Prazo de l5 dias", D.u5],
	["Prazo de 1O dias. Recurso no prazo de 15 dias.", D.provisional, D.u15],
	["Prazo de 1 5 dias", D.u5],
	["Prazo de quinzedias. Recurso no prazo de 5 dias.", D.u15, D.u5],
	["Prazo de dias. Recurso no prazo de 15 dias.", D.provisional, D.u15],
	["PRAZO DE CINCO DIAS", D.u5],
	["Prazo: cinco (05) dias", D.u5],
	["prazo de 0 5 dias", D.u5],
	["Prazo de 5\u20135 dias", D.u5],
	// Números que são endereço ou valor
	["Art. 5, 10 dias para recorrer.", D.u10],
	["Nos termos do art. 1.003, § 5º, do CPC, recurso em 15 dias.", D.u15],
	["Pague R$ 1.500,00 em 3 dias (art. 829).", D.u3],
	["Evento 15. Manifeste-se em 5 dias.", D.u5],
	["Processo 5001234-56.2026.8.13.0024. Prazo de 5 dias.", D.u5],
	["Lei 9.099/95: recurso em 10 dias, preparo em 48 horas.", D.u10, D.h48],
	["Multa de 10% e honorários de 10%. Pague em 15 dias.", D.u15],
	["Conforme fls. 10 e 15, diga em 5 dias.", D.u5],
	["2ª Vara Cível. 1ª Secretaria. Vista por 5 dias.", D.u5],
	// Começo em outro ato
	["Prazo de 15 dias contados da juntada do mandado.", D.u15],
	["Após o trânsito em julgado, 30 dias para retirada dos autos.", D.u30],
	["Prazo sucessivo de 5 dias, a começar pelo autor.", D.u5],
	["Prazo de 15 dias, em dobro para a Defensoria.", D.u15],
	["Decorrido o prazo de 5 dias, conclusos.", D.u5],
	[
		"Considera-se publicado no primeiro dia útil seguinte. Prazo de 15 dias.",
		D.u15,
	],
	[
		"Prazo sucessivo de 10 (dez) dias, sendo os 5 (cinco) primeiros para o autor.",
		D.u10,
		D.provisional,
	],
	// Dia dito sem número, junto com um prazo que o Rito entende
	...[
		"O réu tem até sexta-feira para cumprir.",
		"Cumpra até o fim do mês.",
		"Cumpra até amanhã.",
		"Cumpra hoje.",
		"Cumpra no dia seguinte à intimação.",
		"Entregue as chaves na próxima segunda-feira.",
		"Cumpra-se com brevidade.",
		"Indique bens à penhora sem demora.",
		"Manifeste-se, 05.",
		"Manifestação: 05.",
		"Prazo de 5, cinco, úteis.",
		"Custas em 10.",
		"O prazo é de V dias.",
		"Prazo de *5* dias.",
		"Cumpra em 30 minutos.",
		"Protocole-se antes de 08/03/2027.",
		"Prazo de metade do legal.",
		"Todo dia 5, deposite.",
	].map((order): [string, string, string] => [
		`${order} Contestação no prazo de 15 dias.`,
		D.provisional,
		D.u15,
	]),
	// Segundo prazo sem unidade, ao lado de quem deve cumprir
	["Prazo para o autor: 15 dias. Para o réu: 5.", D.u15, D.provisional],
	["Prazo de 15 dias para o autor. Para o réu, dez.", D.u15, D.provisional],
	["Prazo de 15 dias (autor) e 5 (réu).", D.u15, D.provisional],
	["Prazo de 15 dias para o autor, 5 do réu.", D.u15, D.provisional],
	["Fazenda Pública: 5. Demais partes: 15 dias.", D.u15, D.provisional],
	// Data futura depois de palavra de registro
	[
		"Os documentos deverão ser juntados no dia 08/03/2027. Contestação em 15 dias.",
		D.u15,
		D.provisional,
	],
	[
		"Memoriais a serem protocolados em 08/03/2027. Contestação em 15 dias.",
		D.u15,
		D.provisional,
	],
	[
		"Edital a ser publicado em 08/03/2027. Contestação em 15 dias.",
		D.u15,
		D.provisional,
	],
	["Audiência 05/03 - 14:00. Contestar em 15 dias.", D.u15, D.provisional],
	// "prazo" que remete a outro lugar
	[
		"Intime-se o réu para contestar no prazo do art. 335 do CPC, e intime-se o autor para juntar procuração em 15 dias.",
		D.u15,
		D.provisional,
	],
	[
		"Cumpra no prazo fixado na decisão anterior e apresente réplica em 15 dias.",
		D.u15,
		D.provisional,
	],
	[
		"Recolha as custas no prazo concedido pelo despacho de fls. 20; após, réplica em 15 dias.",
		D.u15,
		D.provisional,
	],
	[
		"Apresente réplica em 15 dias e recolha as custas no prazo do art. 290 do CPC.",
		D.u15,
		D.provisional,
	],
	// Dia e mês que acabaram de passar não são do ano que vem
	["Pagar as custas até 26/02.", D.provisional],
	["Pague até 28/02/2027. Réplica em 15 dias.", D.u15, D.provisional],
	["Vencimento 25/02. Réplica em 15 dias.", D.u15, D.provisional],
	["Compareça às 14h do dia 5. Réplica em 15 dias.", D.u15, D.provisional],
	[
		"Pagar as custas até 26 de fevereiro. Réplica em 15 dias.",
		D.u15,
		D.provisional,
	],
	// Erro de digitação antes da unidade
	[
		"Manifeste-se em quinse dias úteis. Réplica em 15 dias.",
		D.u15,
		D.provisional,
	],
	["Prazo de S dias úteis. Réplica em 15 dias.", D.u15, D.provisional],
	["Manifeste-se em cincodias. Réplica em 15 dias.", D.u5, D.u15],
	[
		"Disponibilizado o termo, assine no 1º dia útil. Réplica em 15 dias.",
		D.u1,
		D.u15,
	],
	["Prazo de 15 dias, reduzido à metade.", D.u15, D.provisional],
	// Terceira revisão: regras de ignorar que calavam prazo de verdade
	[
		"Cumprimento em 48 horas - multa diária de R$ 500,00. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.h48,
	],
	[
		"Restabeleça o serviço em 24 horas – multa de R$ 300,00 por dia de atraso. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.h24,
	],
	[
		"Entregar os documentos em 5 dias multa de R$ 1.000,00. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Prazo: 5 dias - multa diária de R$ 100,00. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Defiro a tutela de urgência. Oficie-se com urgência. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Cumpra-se a liminar com urgência. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Há 5 (cinco) dias, a contar desta intimação, para o autor se manifestar. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Há cinco dias disponíveis para manifestação. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Concedo os últimos 5 dias. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Junte-se o comprovante até 10/03/2026. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Prazo final para depósito: 10/03/2026. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Religue a energia às 24 horas seguintes à intimação. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.h24,
	],
	[
		"Cumpra as 12 horas contadas da intimação. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.today,
	],
	[
		"Entregar das 24 horas seguintes. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.h24,
	],
	[
		"Publicado o edital comparecer no primeiro dia útil seguinte. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u1,
	],
	[
		"Comprove o pagamento das férias dentro de 5 dias. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Pague o aviso prévio dentro de 10 dias. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u10,
	],
	[
		"Prazo de 15 dias ao autor. Ao réu, apenas 5. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Recorra no prazo cabível e, em 5 dias, junte procuração. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
		D.u5,
	],
	[
		"Publicada a pauta para 05/03/2027. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Deposite antes do leilão. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Junte o rol na véspera da audiência. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Cumpra ainda nesta semana. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"No referido prazo, recolha as custas. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Restam os últimos 5 dias ao autor. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u5,
	],
	[
		"Data limite: 15/04/2026. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Dê baixa na carteira, às 24 horas da intimação. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.h24,
	],
	[
		"Publicada a decisão, cumprir no primeiro dia útil seguinte. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u1,
	],
	[
		"Expeça-se mandado em caráter de urgência. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
	[
		"Pagamento em 3 dias (multa de 10%). Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.u3,
	],
	[
		"Ao réu, dois. Contestação no prazo de 15 (quinze) dias úteis.",
		D.u15,
		D.provisional,
	],
];

const propose = (text: string) =>
	readProposals({
		courtCode: "TJMG",
		availableOn: "2027-03-01",
		publishedOn: "2027-03-02",
		kind: "Intimação",
		court: "Secretaria",
		text,
		republicationOf: null,
	})({ criminalCase: false, closures: [] });
const dueDates = (text: string) =>
	propose(text).map((proposal) => proposal.dueOn);

test("a lista tem ao menos 150 textos", () => {
	expect(corpus.length).toBeGreaterThanOrEqual(150);
});

test.each(corpus)("%s", (text, ...expected) => {
	const found = dueDates(text);
	expect(expected.filter((due) => !found.includes(due))).toEqual([]);
});

test("o prazo mais curto nunca some, em qualquer ordem e com qualquer verbo", () => {
	const short = [
		"5 dias",
		"5 (cinco) dias",
		"cinco dias úteis",
		"05 (cinco) dia(s)",
		"48 horas",
		"até 48h",
		"quarenta e oito (48) horas",
		"uma semana",
		"o tríduo",
	];
	const lead = [
		"Concedo",
		"Defiro",
		"Assino ao réu",
		"Faculto à parte",
		"Vista ao autor,",
		"Prazo:",
		"no prazo de",
		"em",
		"dentro de",
		"por",
		"Restam",
		"observados",
		"sob pena de multa,",
	];
	const long = "Contestação no prazo de 15 (quinze) dias úteis.";
	for (const verb of lead) {
		for (const term of short) {
			for (const text of [
				`${verb} ${term} para juntada. ${long}`,
				`${long} ${verb} ${term}.`,
				`${long.slice(0, -1)}; ${verb.toLowerCase()} ${term}, sem prorrogação.`,
			]) {
				const earliest = dueDates(text).toSorted()[0] ?? "9999";
				expect(earliest <= "2027-03-09", text).toBe(true);
			}
		}
	}
});

/** Aqui é o contrário: item a mais em texto claro ensina a pessoa a ignorar os avisos. */
const exact: [text: string, ...due: string[]][] = [
	["Dê-se vista à parte autora, por 5 (cinco) dias.", D.u5],
	["Concedo ao autor mais 5 dias para juntar o contrato.", D.u5],
	["Defiro 10 (dez) dias para a juntada do contrato.", D.u10],
	["Fixo 5 dias para o depósito.", D.u5],
	["Junte extratos dos últimos 3 meses no prazo de 15 dias.", D.u15],
	["Junte certidão emitida há menos de 90 dias, no prazo de 15 dias.", D.u15],
	["Defiro a tutela de urgência. Contestação no prazo de 15 dias.", D.u15],
	["Indefiro a tutela provisória de urgência. Recurso em 15 dias.", D.u15],
	["Prazo de 15 dias. Carta devolvida em 18/02/2027.", D.u15],
	["Pague o débito, atualizado até 28/02/2027, no prazo de 15 dias.", D.u15],
	["No prazo legal de 8 dias, apresente contrarrazões.", D.u8],
	[
		"Prazo de 5 dias. Considera-se publicado no primeiro dia útil seguinte ao da disponibilização.",
		D.u5,
	],
	["Regularize a representação. Contestação no prazo de 15 dias.", D.u15],
];
test.each(exact)("sem item a mais: %s", (text, ...expected) => {
	expect(dueDates(text)).toEqual(expected);
});

/**
 * Trava das regras de ignorar: número que parece pena, idade ou fato passado nunca some calado quando a
 * mesma frase manda, concede ou diz "em". Pode virar prazo, item para analisar ou aviso com o número.
 */
const lookalikes = [
	"7 dias-multa",
	"7 dias multa",
	"7 dias - multa diária de R$ 100,00",
	"7 dias de detenção",
	"7 anos de reclusão",
	"7 anos de idade",
	"7 anos",
	"há 7 dias",
	"há mais de 7 dias",
	"faz 7 dias",
	"os últimos 7 dias",
	"7 dias atrás",
	"férias de 7 dias",
	"aviso prévio de 7 dias",
	"licença médica de 7 dias",
	"às 7 horas",
	"das 7h às 7h30",
	"7 horas extras",
	"7 horas diárias",
	"7 horas de intervalo",
	"7 parcelas",
	"7 documentos",
	"em 07/01/2027",
	"até 07/01/2027",
	"atualizado até 07/01/2027",
	"vencido em 07/01/2027",
	"publicado em 07/01/2027",
];
const orders = [
	"Religue a energia",
	"Junte o documento",
	"Entregar os autos",
	"O réu deverá pagar",
	"Fica intimado a pagar",
	"Intime-se para pagar",
	"Concedo ao réu",
	"Defiro",
	"Cumpra-se em",
	"Cumprimento no prazo de",
	"Cumprimento dentro de",
	"Cumprimento até",
];
test.each(lookalikes)(
	"nunca some calado ao lado de uma ordem: %s",
	(number) => {
		for (const order of orders) {
			for (const before of [" ", ", ", " - ", " ("]) {
				for (const after of [
					".",
					", sob pena de multa.",
					" - multa de R$ 9,00.",
					". Multa de R$ 9,00.",
					") ao autor.",
				]) {
					const text = `${order}${before}${number}${after} Contestação no prazo de 15 dias úteis.`;
					const proposals = propose(text);
					const traced = proposals.some(
						({ title, warnings }) =>
							/^(?:Analisar|Conferir)/.test(title) ||
							/\b0?7\b/.test(`${title} ${warnings.join(" ")}`),
					);
					expect(traced, text).toBe(true);
				}
			}
		}
	},
);

test("ato citado de passagem não vira o motivo do prazo", () => {
	for (const text of [
		"Desocupar o imóvel em 30 dias, sem prejuízo de recurso.",
		"Desocupar o imóvel em 30 dias, sem prejuízo de impugnação.",
		"Desocupe o imóvel objeto do recurso em 30 dias.",
	]) {
		const [proposal] = propose(text);
		const warnings = proposal?.calculation?.result.warnings.join(" ");
		// 3/03 + 29 = 1/04
		expect(warnings, text).toContain("vence em 01/04/2027");
	}
	expect(
		propose("Desocupar em 30 dias, sem prejuízo de recurso.")[0]?.title,
	).toBe("Prazo: 30 dias úteis");
});
