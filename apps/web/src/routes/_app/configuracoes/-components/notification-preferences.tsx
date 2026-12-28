import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { CheckboxLabel } from "@rito/ui/components/checkbox";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import {
	type Channels,
	channelsQuery,
	type Preference,
	preferencesQuery,
} from "../-notification-queries.ts";

const CATEGORY: Record<
	Preference["category"],
	{ label: string; description: string }
> = {
	deadline: {
		label: "Prazos",
		description: "Prazo para conferir, perto de vencer ou vencido.",
	},
	notice: {
		label: "Publicações",
		description: "Publicação nova dos processos.",
	},
	court_sync: {
		label: "Falha na busca",
		description: "Quando o Rito não consegue consultar os tribunais.",
	},
	appointment: {
		label: "Agenda",
		description: "Audiência ou compromisso chegando.",
	},
	document: {
		label: "Documentos",
		description: "Rascunho de agente de IA esperando revisão.",
	},
	movement: {
		label: "Andamentos",
		description: "Movimentação nova nos processos dos casos.",
	},
	system: {
		label: "Funcionamento do Rito",
		description: "Quando uma tarefa interna falha e algo pode estar faltando.",
	},
	digest: {
		label: "Resumo da manhã",
		description: "Um e-mail por dia com o que está pendente.",
	},
};

const URGENT = new Set<Preference["category"]>(["deadline", "notice"]);

export function NotificationPreferences() {
	const preferences = useQuery(preferencesQuery);
	const channels = useQuery(channelsQuery);
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Os avisos também ficam no sino, no alto da tela.">
					O que avisar e por onde
				</CardTitle>
			</CardHeader>
			{channels.data && !channels.data.email && (
				<Notice tone="warning" title="O e-mail não está funcionando">
					O servidor do Rito ainda não foi configurado para enviar e-mail. O que
					você marcar aqui passa a valer quando ele for.
				</Notice>
			)}
			<QueryView query={preferences}>
				{(items) => (
					<ul className="-my-3.5 divide-y">
						{items.map((item) => (
							<PreferenceRow key={item.category} preference={item} />
						))}
					</ul>
				)}
			</QueryView>
		</Card>
	);
}

function PreferenceRow({ preference }: { preference: Preference }) {
	const { category, inAppLocked } = preference;
	const queryClient = useQueryClient();
	const { label, description } = CATEGORY[category];
	const save = useMutation({
		mutationFn: (body: Channels) =>
			unwrap(
				api.PUT("/notifications/preferences/{category}", {
					params: { path: { category } },
					body,
				}),
			),
		onSuccess: () => {
			toast.success(`Preferência de ${label.toLowerCase()} salva.`);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: preferencesQuery.queryKey }),
	});
	// Enquanto grava, mostra o que a pessoa marcou; se falhar, a caixa volta sozinha.
	const { inApp, email, push }: Channels = save.isPending
		? save.variables
		: preference;
	const change = (channel: Partial<Channels>) =>
		save.mutate({ inApp, email, push, ...channel });
	const box = (channel: keyof Channels, text: string) => (
		<CheckboxLabel
			checked={{ inApp, email, push }[channel]}
			// Desligar a caixa tiraria o foco de quem usa teclado.
			readOnly={save.isPending}
			onCheckedChange={(checked) => change({ [channel]: checked })}
		>
			{text}
		</CheckboxLabel>
	);
	return (
		<li className="py-3.5">
			<fieldset className="flex flex-wrap items-center justify-between gap-x-6">
				<legend className="sr-only">{label}</legend>
				<div className="basis-72">
					<p aria-hidden className="font-medium">
						{label}
					</p>
					<p className="text-muted-foreground">{description}</p>
				</div>
				<div className="flex flex-wrap gap-x-6">
					{category !== "digest" && !inAppLocked && box("inApp", "No sino")}
					{box("email", "E-mail")}
					{category !== "digest" && box("push", "Na tela do aparelho")}
				</div>
			</fieldset>
			{URGENT.has(category) && !email && !push && (
				<Notice tone="warning" className="mt-2">
					Sem e-mail nem aviso na tela do aparelho, você só vai saber abrindo o
					Rito.
				</Notice>
			)}
		</li>
	);
}
