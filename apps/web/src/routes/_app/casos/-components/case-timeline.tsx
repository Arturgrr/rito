import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { Pagination } from "@rito/ui/components/pagination";
import { toast } from "@rito/ui/components/toast";
import { cn } from "@rito/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { UnsavedGuard } from "@/components/unsaved-guard.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import {
	formatCivilDate,
	formatCnj,
	formatInstant,
	formatTime,
	todayInOffice,
} from "@/lib/format.ts";
import {
	type CaseDetail,
	casesKey,
	type TimelineEntry,
	timelineQuery,
} from "../-queries.ts";
import { AddMovement } from "./add-movement.tsx";

const SOURCE = {
	datajud: "DataJud",
	eproc: "eproc",
	pje: "PJe",
	manual: "registrado à mão",
} as const;

export function CaseTimeline({ data }: { data: CaseDetail }) {
	const [page, setPage] = useState(1);
	const timeline = useQuery(timelineQuery(data.id, page));
	return (
		<div className="space-y-6">
			<AddNote caseId={data.id} onAdded={() => setPage(1)} />
			<Card>
				<CardHeader>
					<CardTitle description="Do mais novo para o mais antigo.">
						Anotações e andamentos
					</CardTitle>
					{data.proceedings.length > 0 && (
						<AddMovement proceedings={data.proceedings} />
					)}
				</CardHeader>
				<QueryView query={timeline} onPageChange={setPage}>
					{({ items, pageSize, total }) =>
						items.length === 0 ? (
							<p className="text-muted-foreground">
								{data.proceedings.length === 0
									? "Nada registrado ainda. Os andamentos aparecem aqui depois que o processo for cadastrado."
									: "Nada registrado ainda."}
							</p>
						) : (
							<div>
								<ol className="space-y-5">
									{items.map((entry) => (
										<li key={entry.id}>
											<Entry entry={entry} data={data} />
										</li>
									))}
								</ol>
								<Pagination
									page={page}
									pageSize={pageSize}
									total={total}
									onPageChange={setPage}
								/>
							</div>
						)
					}
				</QueryView>
			</Card>
		</div>
	);
}

function Entry({ entry, data }: { entry: TimelineEntry; data: CaseDetail }) {
	const byAi = entry.kind === "note" && entry.writtenByAi;
	return (
		<article
			className={cn(
				"border-l-3 pl-4",
				entry.kind === "movement"
					? "border-border"
					: byAi
						? "border-warning"
						: "border-primary",
			)}
		>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<p className="text-muted-foreground text-sm">
					{entry.kind === "note" ? "Anotação" : "Andamento"} de{" "}
					{describeMoment(entry)}
				</p>
				{byAi && <AgentBadge>Escrita por IA</AgentBadge>}
			</div>
			{entry.kind === "note" ? (
				<p className="mt-1 max-w-prose wrap-anywhere whitespace-pre-line">
					{entry.body}
				</p>
			) : (
				<div className="mt-1 max-w-prose wrap-anywhere">
					<p className="font-medium">{entry.title}</p>
					{entry.detail && (
						<p className="whitespace-pre-line">{entry.detail}</p>
					)}
					<p className="text-muted-foreground text-sm">
						{movementOrigin(entry, data)}
					</p>
				</div>
			)}
		</article>
	);
}

/** Andamento registrado sem hora fica à meia-noite; mostrar "00:00" seria inventar um horário. */
function describeMoment(entry: TimelineEntry): string {
	const withoutTime =
		entry.kind === "movement" &&
		entry.source === "manual" &&
		formatTime(entry.occurredAt) === "00:00";
	return withoutTime
		? formatCivilDate(todayInOffice(new Date(entry.occurredAt)))
		: formatInstant(entry.occurredAt);
}

/** Com um processo só, o número é óbvio e só atrapalharia a leitura. */
function movementOrigin(
	entry: Extract<TimelineEntry, { kind: "movement" }>,
	data: CaseDetail,
): string {
	const source = `Fonte: ${SOURCE[entry.source]}`;
	const proceeding = data.proceedings.find(
		({ id }) => id === entry.proceedingId,
	);
	return data.proceedings.length > 1 && proceeding
		? `${source}, processo ${formatCnj(proceeding.cnjNumber)}`
		: source;
}

const schema = z.object({
	body: z
		.string()
		.trim()
		.min(1, "Escreva a anotação antes de salvar.")
		.max(10_000, "A anotação passou do tamanho máximo. Divida em duas."),
});

function AddNote({ caseId, onAdded }: { caseId: string; onAdded: () => void }) {
	const queryClient = useQueryClient();
	const add = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: z.output<typeof schema>) =>
			unwrap(
				api.POST("/cases/{id}/notes", {
					params: { path: { id: caseId } },
					body,
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({
				queryKey: [...casesKey, "timeline", caseId],
			});
			toast.success("Anotação salva.");
			form.reset();
			onAdded();
		},
	});
	const form = useAppForm({
		defaultValues: { body: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => add.mutateAsync(schema.parse(value)),
	});
	return (
		<Card>
			<form.AppForm>
				<UnsavedGuard
					hasChanges={() =>
						!form.state.isDefaultValue && !form.state.isSubmitting
					}
				/>
				<form.Form className="flex flex-col items-start gap-4">
					{add.isError && (
						<Notice tone="danger" className="w-full">
							{errorMessage(add.error)}
						</Notice>
					)}
					<form.AppField name="body">
						{(field) => (
							<field.TextareaField
								label="Nova anotação"
								hint="Depois de salva, não pode ser alterada nem apagada."
								className="w-full"
							/>
						)}
					</form.AppField>
					<form.SubmitButton>Salvar anotação</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		</Card>
	);
}
