import { CopyButton } from "@rito/ui/components/copy-button";

/** Só o que as ferramentas de agente respondem hoje. Ferramenta nova, exemplo novo. */
const EXAMPLES = [
	{
		subject: "Financeiro",
		questions: [
			"Quem está com honorários atrasados, e quanto falta receber de cada um?",
			"Quanto entrou este mês, quem pagou e quanto o escritório gastou?",
			"Qual foi o combinado de honorários com a cliente Fulana, e quanto ela já pagou?",
			"Quais custas reembolsáveis eu lancei nos últimos três meses? Agrupe por cliente.",
		],
	},
	{
		subject: "Prazos e publicações",
		questions: [
			"O que vence nos próximos 7 dias, e o que ainda falta eu confirmar?",
			"Explique em linguagem simples as publicações que chegaram ontem.",
		],
	},
	{
		subject: "Casos e documentos",
		questions: [
			"Resuma o caso da cliente Fulana: partes, andamentos e próximos compromissos.",
			"Escreva um rascunho de contestação para o caso Fulana e salve no Rito para eu revisar.",
		],
	},
] as const;

export function AgentExamples() {
	return (
		<div className="space-y-5">
			{EXAMPLES.map(({ subject, questions }) => (
				<div key={subject} className="space-y-2">
					<h3 className="font-semibold">{subject}</h3>
					<ul className="divide-y rounded-lg border">
						{questions.map((question) => (
							<li
								key={question}
								className="flex items-center justify-between gap-3 px-3 py-2"
							>
								<span className="min-w-0">{question}</span>
								<CopyButton
									text={question}
									size="sm"
									variant="ghost"
									aria-label={`Copiar: ${question}`}
								/>
							</li>
						))}
					</ul>
				</div>
			))}
		</div>
	);
}
