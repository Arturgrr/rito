import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { LoadingState } from "@rito/ui/components/states";
import { createFileRoute, Link } from "@tanstack/react-router";
import { DAILY, OFFICE } from "@/components/shell/navigation.ts";
import { ProgressBar } from "./-components/progress-bar.tsx";
import { StepItem } from "./-components/step-item.tsx";
import { STEPS } from "./-progress.ts";
import { useGuideProgress } from "./-queries.ts";
import { GUIDE_STEPS } from "./-steps.tsx";

export const Route = createFileRoute("/_app/primeiros-passos/")({
	head: () => ({ meta: [{ title: "Primeiros passos · Rito" }] }),
	component: Guide,
});

function Guide() {
	const { done, count, next, loading, failed, retry } = useGuideProgress({});
	return (
		<div className="max-w-3xl">
			<PageHeader
				title="Primeiros passos"
				description="Faça na ordem e no seu ritmo. Pode parar e voltar quando quiser: o Rito guarda onde você está."
			/>
			<div className="space-y-6">
				<Notice
					tone="warning"
					title="No primeiro mês, mantenha também o controle que você já usa"
				>
					<p>
						O Rito é um programa novo e pode falhar. Compare os dois todo dia
						antes de depender só dele para prazo.
					</p>
				</Notice>
				{loading ? (
					<LoadingState />
				) : (
					<>
						{failed && (
							<Notice
								tone="warning"
								title="Não deu para conferir tudo que já está pronto"
							>
								<Button variant="outline" size="sm" onClick={retry}>
									Tentar de novo
								</Button>
							</Notice>
						)}
						<ProgressBar count={count} />
						<ol className="space-y-3">
							{STEPS.map((id, index) => (
								<StepItem
									key={id}
									step={GUIDE_STEPS[id]}
									number={index + 1}
									done={done[id]}
									open={id === next}
								/>
							))}
						</ol>
					</>
				)}
				<Routine />
				<Places />
			</div>
		</div>
	);
}

function Routine() {
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Dez minutos, toda manhã.">
					Um dia com o Rito
				</CardTitle>
			</CardHeader>
			<ol className="list-decimal space-y-2 pl-6">
				<li>
					Abra <strong>Hoje</strong>. A linha do DJEN precisa dizer que a
					consulta está em dia. Se estiver em vermelho, confira direto no site
					do DJEN.
				</li>
				<li>
					Leia cada publicação nova, mesmo as que vieram sem prazo sugerido.
				</li>
				<li>Confira e confirme os prazos sugeridos, ou corrija a data.</li>
				<li>
					Marque a publicação como tratada só depois de resolver o que ela pede.
				</li>
			</ol>
			<p>
				Intimação que chega só pelo portal do tribunal ou pelo Domicílio
				Judicial Eletrônico não passa por aqui. Continue abrindo os portais.
			</p>
		</Card>
	);
}

const PURPOSE: Record<string, string> = {
	"/hoje": "O que precisa de você agora.",
	"/publicacoes": "O que saiu no DJEN com a sua OAB.",
	"/prazos": "Prazos sugeridos e confirmados, tarefas e calendários.",
	"/agenda": "Audiências, reuniões e compromissos.",
	"/casos": "Cada assunto, com processos, notas e documentos.",
	"/clientes": "Cadastro e contatos.",
	"/documentos": "Peças, modelos e anexos, com todas as versões.",
	"/financeiro": "Honorários, recebimentos e despesas.",
};

function Places() {
	return (
		<Card>
			<CardHeader>
				<CardTitle>Onde fica cada coisa</CardTitle>
			</CardHeader>
			<ul className="divide-y">
				{[...DAILY, ...OFFICE].map(({ to, label, icon: Icon }) => (
					<li key={to} className="flex gap-3 py-3 first:pt-0 last:pb-0">
						<Icon aria-hidden className="text-primary mt-0.5 size-5 shrink-0" />
						<p>
							<Link
								to={to}
								className="text-primary font-medium underline underline-offset-4"
							>
								{label}
							</Link>
							<span className="text-muted-foreground block">{PURPOSE[to]}</span>
						</p>
					</li>
				))}
			</ul>
		</Card>
	);
}
