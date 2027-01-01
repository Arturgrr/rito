import { buttonVariants } from "@rito/ui/components/button";
import { cn } from "@rito/ui/lib/utils";
import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AgentExamples } from "@/components/agent-examples.tsx";
import { ConnectChatGpt } from "@/components/connect-chatgpt.tsx";
import type { StepId } from "./-progress.ts";
import type { MarkedStep } from "./-queries.ts";

const linkClass = "text-primary underline underline-offset-4";

function Outside({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a href={href} target="_blank" rel="noreferrer" className={linkClass}>
			{children}
		</a>
	);
}

function Go({ to, children }: { to: LinkProps["to"]; children: ReactNode }) {
	return (
		<Link to={to} className={buttonVariants()}>
			{children}
		</Link>
	);
}

export interface GuideStep {
	title: string;
	why: ReactNode;
	where: string;
	how: ReactNode;
	action?: ReactNode;
	/** O Rito não tem como saber sozinho: a pessoa marca. */
	mark?: { step: MarkedStep; label: string };
}

export const GUIDE_STEPS: Record<StepId, GuideStep> = {
	account: {
		title: "Proteger sua conta",
		why: "Aqui ficam dados de clientes e prazos. Com a verificação em duas etapas, quem descobrir sua senha ainda não entra.",
		where: "Configurações, na aba Conta.",
		how: (
			<>
				<p>Isto já está feito. Só confira duas coisas:</p>
				<ul className="list-disc space-y-1 pl-6">
					<li>
						Os códigos reserva estão guardados em papel, fora do celular? Eles
						são a entrada se você perder o aparelho.
					</li>
					<li>
						Senha errada cinco vezes bloqueia novas tentativas por 15 minutos.
						Se acontecer com você, é só esperar.
					</li>
				</ul>
			</>
		),
		action: <Go to="/configuracoes/conta">Ver minha conta</Go>,
	},
	oab: {
		title: "Cadastrar sua OAB",
		why: "É pelo número da OAB que o Rito acha suas publicações no Diário de Justiça Eletrônico Nacional (DJEN). Sem ele, nenhuma publicação chega e nenhum prazo é sugerido.",
		where: "Configurações, na aba OABs.",
		how: (
			<ol className="list-decimal space-y-1 pl-6">
				<li>Toque em “Adicionar OAB”.</li>
				<li>Escreva seu nome como aparece nas publicações.</li>
				<li>Ponha o número e o estado da inscrição e confirme.</li>
				<li>
					Tem inscrição suplementar em outro estado? Cadastre uma por uma.
				</li>
			</ol>
		),
		action: <Go to="/configuracoes/oabs">Cadastrar a OAB</Go>,
	},
	first_check: {
		title: "Conferir a primeira busca",
		why: "Antes de confiar, veja com seus olhos que o Rito acha o mesmo que o site oficial. Um número de OAB digitado errado não dá erro: só não traz nada.",
		where: "Publicações, no menu.",
		how: (
			<ol className="list-decimal space-y-1 pl-6">
				<li>
					Espere alguns minutos depois de cadastrar a OAB. A linha no alto da
					tela diz quando foi a última consulta.
				</li>
				<li>
					Abra o{" "}
					<Outside href="https://comunica.pje.jus.br/">site do DJEN</Outside> e
					pesquise pela sua OAB, nos mesmos dias.
				</li>
				<li>
					Compare as duas listas. Faltou alguma no Rito? Não marque este passo e
					avise quem instalou.
				</li>
			</ol>
		),
		action: <Go to="/publicacoes">Abrir publicações</Go>,
		mark: { step: "first_check", label: "Comparei e está igual" },
	},
	deadline_rules: {
		title: "Conferir como os prazos são contados",
		why: "O Rito sugere a data, mas quem responde pelo prazo é você. Há escolhas que mudam de advogado para advogado, como prazo criminal no recesso ou feriado da comarca.",
		where: "Prazos, no menu. Os feriados ficam em Calendários.",
		how: (
			<ol className="list-decimal space-y-1 pl-6">
				<li>
					Leia{" "}
					<Outside href="https://github.com/Arturgrr/rito/blob/main/docs/PRAZOS.md">
						como o Rito calcula prazos
					</Outside>
					. São duas páginas. Discordou de algo? Avise antes de usar.
				</li>
				<li>
					Em Calendários, acrescente os feriados das suas comarcas que faltarem.
				</li>
				<li>
					Todo prazo nasce como sugestão. Abra, leia o texto da publicação e só
					então toque em confirmar.
				</li>
			</ol>
		),
		action: <Go to="/prazos/calendarios">Ver calendários</Go>,
		mark: { step: "deadline_rules", label: "Li e concordo com as regras" },
	},
	alerts: {
		title: "Receber avisos no celular",
		why: "Para saber de publicação nova e prazo perto do fim sem precisar lembrar de abrir o Rito. O aviso não mostra nome de cliente nem número de processo.",
		where: "Configurações, na aba Avisos. Faça isto pelo celular.",
		how: (
			<ol className="list-decimal space-y-1 pl-6">
				<li>
					No iPhone, abra o Rito no Safari, toque em Compartilhar e em
					“Adicionar à Tela de Início”. Depois abra pelo ícone novo.
				</li>
				<li>No Android, abra pelo Chrome.</li>
				<li>
					Entre na aba Avisos, toque em “Ativar neste aparelho” e permita.
				</li>
			</ol>
		),
		action: <Go to="/configuracoes/avisos">Abrir avisos</Go>,
		mark: { step: "alerts", label: "Já ativei em outro aparelho" },
	},
	first_case: {
		title: "Cadastrar o primeiro cliente e o primeiro caso",
		why: "O caso junta tudo de um assunto: processos, prazos, documentos e honorários. Com o número do processo nele, as publicações já caem no lugar certo.",
		where: "Clientes e Casos, no menu.",
		how: (
			<ol className="list-decimal space-y-1 pl-6">
				<li>Cadastre o cliente. Só o nome já basta para começar.</li>
				<li>Crie o caso e escolha esse cliente.</li>
				<li>
					Dentro do caso, acrescente o número do processo. Segredo de justiça?
					Marque, e os agentes de IA não veem o caso.
				</li>
				<li>Comece pelos casos com prazo correndo. O resto pode esperar.</li>
			</ol>
		),
		action: (
			<>
				<Go to="/clientes/novo">Cadastrar cliente</Go>
				<Link
					to="/casos/novo"
					className={cn(buttonVariants({ variant: "outline" }))}
				>
					Criar caso
				</Link>
			</>
		),
	},
	fees: {
		title: "Registrar os honorários",
		why: "Com o combinado registrado, o Rito mostra quem está em dia, quem atrasou e quanto entra no mês.",
		where: "Financeiro, no menu.",
		how: (
			<ol className="list-decimal space-y-1 pl-6">
				<li>
					Crie o contrato: valor único, parcelado, mensal ou de êxito. As
					parcelas saem prontas.
				</li>
				<li>Quando o cliente pagar, toque em “Registrar pagamento”.</li>
				<li>
					Custas que o cliente vai devolver entram em Despesas, como
					reembolsáveis.
				</li>
			</ol>
		),
		action: <Go to="/financeiro/contratos/novo">Criar contrato</Go>,
	},
	agent: {
		title: "Conectar o ChatGPT",
		why: "Para perguntar em português comum e receber a resposta com os dados do escritório: quem deve honorários, o que vence na semana, o resumo de um caso. Ele consulta e escreve rascunhos. Confirmar prazo, protocolar e mexer em valores continua só com você.",
		where: "No site do ChatGPT, pelo computador. Leva uns cinco minutos.",
		how: (
			<div className="space-y-5">
				<ConnectChatGpt />
				<div className="space-y-3">
					<p className="font-semibold">Depois de conectar, experimente:</p>
					<AgentExamples />
				</div>
				<p>
					O ChatGPT pode errar. Data de prazo e valor, confira sempre na tela do
					Rito.
				</p>
			</div>
		),
		action: (
			<Link
				to="/configuracoes/agentes"
				className={cn(buttonVariants({ variant: "outline" }))}
			>
				Ver agentes conectados
			</Link>
		),
	},
};
