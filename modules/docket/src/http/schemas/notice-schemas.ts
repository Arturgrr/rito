import { civilDate } from "@rito/module-kit";
import { z } from "zod";

const instant = z.iso.datetime({ offset: true });

/** Vazia e `null` são a mesma coisa. */
export const noticeNote = z
	.string()
	.trim()
	.max(2_000)
	.nullable()
	.default(null)
	.transform((value) => value || null);

/** `nothing`: nada; `readings`: só "Analisar publicação"; `suggestions`: toda sugestão que ninguém confirmou. */
export const noticeDismiss = z.enum(["nothing", "readings", "suggestions"]);

export const noticeItem = z.object({
	id: z.uuid(),
	origin: z.enum(["djen", "manual"]),
	status: z.enum(["active", "cancelled"]),
	courtCode: z.string(),
	cnjNumber: z.string().nullable(),
	proceedingId: z.uuid().nullable(),
	caseId: z.uuid().nullable(),
	/** Nulo também quando não deu para consultar os casos agora. */
	caseTitle: z.string().nullable(),
	availableOn: civilDate,
	publishedOn: civilDate,
	kind: z.string(),
	court: z.string().nullable(),
	secret: z.boolean(),
	/** Veio por OAB parecida (sem a letra, ou com outro nome): peça para conferir se é da advogada. */
	ownershipDoubtful: z.boolean(),
	republicationOf: z.uuid().nullable(),
	handled: z.boolean(),
	excerpt: z.string(),
});

export const noticeDetail = noticeItem.omit({ excerpt: true }).extend({
	rawNumber: z.string().nullable(),
	/** Envie de volta ao marcar como tratada. */
	version: z.number().int(),
	dateWarnings: z.array(z.string()),
	documentType: z.string().nullable(),
	className: z.string().nullable(),
	medium: z.string().nullable(),
	/** Texto puro. Exiba como texto, nunca como HTML. */
	text: z.string(),
	link: z.string().nullable(),
	handledAt: instant.nullable(),
	handledBy: z.uuid().nullable(),
	handledNote: z.string().nullable(),
	/** Uma por comunicação do tribunal; cópias idênticas do mesmo dia aparecem juntas. */
	communications: z.array(
		z.object({
			externalId: z.string(),
			certificateHash: z.string().nullable(),
			number: z.number().int().nullable(),
			link: z.string().nullable(),
			recipients: z.array(
				z.object({ name: z.string(), side: z.string().nullable() }),
			),
			lawyers: z.array(
				z.object({
					name: z.string(),
					oabNumber: z.string().nullable(),
					oabState: z.string().nullable(),
				}),
			),
			cancelled: z.boolean(),
			cancelledOn: civilDate.nullable(),
			cancelReason: z.string().nullable(),
		}),
	),
	history: z.array(
		z.object({
			action: z.enum([
				"handled",
				"unhandled",
				"linked",
				"unlinked",
				/** Chegou outra cópia depois de tratada: voltou para não tratada. */
				"copy_received",
				"rectified",
				"cancelled",
				"reactivated",
			]),
			at: instant,
			userId: z.uuid().nullable(),
			note: z.string().nullable(),
			/** O que a pessoa mandou dispensar junto, ao marcar como tratada. */
			dismiss: noticeDismiss.nullable(),
			previous: z
				.object({
					availableOn: civilDate,
					publishedOn: civilDate,
					kind: z.string(),
					cnjNumber: z.string().nullable(),
					text: z.string(),
				})
				.nullable(),
		}),
	),
});
