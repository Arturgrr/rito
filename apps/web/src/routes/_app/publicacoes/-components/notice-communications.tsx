import { Disclosure } from "@/components/disclosure.tsx";
import { formatCivilDate } from "@/lib/format.ts";
import type { NoticeDetail } from "../-queries.ts";

type Communication = NoticeDetail["communications"][number];

/** A quem o tribunal dirigiu a publicação. O mesmo ato pode sair em mais de uma comunicação. */
export function NoticeCommunications({ notice }: { notice: NoticeDetail }) {
	const items = notice.communications.filter(
		({ recipients, lawyers, cancelled, number }) =>
			recipients.length + lawyers.length > 0 || cancelled || number !== null,
	);
	if (items.length === 0) return null;
	return (
		<Disclosure title="Destinatários e advogados">
			<ul className="divide-y">
				{items.map((item) => (
					<li key={item.externalId} className="space-y-1 py-3">
						<p className="font-medium">
							Comunicação {item.number ?? item.externalId}
						</p>
						{item.recipients.length > 0 && (
							<p>
								Partes: {item.recipients.map(({ name }) => name).join(", ")}
							</p>
						)}
						{item.lawyers.length > 0 && (
							<p>Advogados: {item.lawyers.map(describeLawyer).join(", ")}</p>
						)}
						{item.cancelled && (
							<p className="text-destructive font-medium">
								Cancelada
								{item.cancelledOn && ` em ${formatCivilDate(item.cancelledOn)}`}
								{item.cancelReason && `: ${item.cancelReason}`}
							</p>
						)}
					</li>
				))}
			</ul>
		</Disclosure>
	);
}

function describeLawyer({
	name,
	oabNumber,
	oabState,
}: Communication["lawyers"][number]): string {
	return oabNumber ? `${name} (OAB/${oabState ?? "?"} ${oabNumber})` : name;
}
