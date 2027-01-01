import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@rito/ui/components/dropdown-menu";
import { EllipsisVerticalIcon } from "lucide-react";
import { useState } from "react";
import { NoteDialog } from "@/components/note-dialog.tsx";
import { formatCivilDate, formatMoney, todayInOffice } from "@/lib/format.ts";
import { installmentStatus, METHOD } from "../-labels.ts";
import { PaymentDialog } from "../-payment-dialog.tsx";
import type { AgreementInstallment } from "../-queries.ts";
import { useReversePayment } from "../-reverse-payment.ts";
import { CancelDialog, DueDateDialog } from "./-installment-dialogs.tsx";

export function InstallmentRow({
	installment,
	clientName,
}: {
	installment: AgreementInstallment;
	clientName: string | null;
}) {
	const { status, amountCents, openCents, paidCents, payments } = installment;
	const isOpen = status === "open" || status === "overdue";
	const { label, tone } = installmentStatus(installment, todayInOffice());
	return (
		<li className="py-3.5">
			<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
				<div className="min-w-0 flex-1 basis-56">
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium tabular-nums">
						{formatCivilDate(installment.dueOn)}
						<Badge tone={tone}>{label}</Badge>
					</p>
					<p className="text-muted-foreground text-sm wrap-anywhere">
						{installment.description}
					</p>
					{installment.cancelReason && (
						<p className="text-sm wrap-anywhere">
							Motivo: {installment.cancelReason}
						</p>
					)}
				</div>
				<div className="tabular-nums sm:text-right">
					<p className="font-semibold">{formatMoney(amountCents)}</p>
					{isOpen && paidCents > 0 && (
						<p className="text-muted-foreground text-sm">
							faltam {formatMoney(openCents)}
						</p>
					)}
				</div>
				{isOpen && (
					<div className="flex items-center gap-1">
						<PaymentDialog installment={installment} clientName={clientName} />
						<MoreActions installment={installment} />
					</div>
				)}
			</div>
			{payments.length > 0 && (
				<ul className="mt-3 space-y-2 border-l-2 pl-4">
					{payments.map((payment) => (
						<PaymentRow key={payment.id} payment={payment} />
					))}
				</ul>
			)}
		</li>
	);
}

function MoreActions({ installment }: { installment: AgreementInstallment }) {
	const [dialog, setDialog] = useState<"due" | "cancel">();
	const close = () => setDialog(undefined);
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							variant="ghost"
							size="icon"
							aria-label={`Mais opções de ${installment.description}`}
						>
							<EllipsisVerticalIcon aria-hidden />
						</Button>
					}
				/>
				<DropdownMenuContent>
					<DropdownMenuItem onClick={() => setDialog("due")}>
						Mudar vencimento
					</DropdownMenuItem>
					<DropdownMenuItem destructive onClick={() => setDialog("cancel")}>
						Deixar de cobrar
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<DueDateDialog
				installment={installment}
				open={dialog === "due"}
				onClose={close}
			/>
			<CancelDialog
				installment={installment}
				open={dialog === "cancel"}
				onClose={close}
			/>
		</>
	);
}

function PaymentRow({
	payment,
}: {
	payment: AgreementInstallment["payments"][number];
}) {
	const reverse = useReversePayment();
	const amount = formatMoney(payment.amountCents);
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
			<div className="min-w-0 tabular-nums">
				<p className={payment.reversedAt ? "line-through" : undefined}>
					{amount} em {formatCivilDate(payment.receivedOn)},{" "}
					{METHOD[payment.method]}
				</p>
				{payment.reversedAt && (
					<p className="text-sm wrap-anywhere">
						Estornado. Motivo: {payment.reversalReason}
					</p>
				)}
				{payment.notes && (
					<p className="text-muted-foreground text-sm wrap-anywhere">
						{payment.notes}
					</p>
				)}
			</div>
			{!payment.reversedAt && (
				<NoteDialog
					trigger={
						<Button
							variant="ghost"
							size="sm"
							className="max-sm:-ml-3"
							aria-label={`Estornar pagamento de ${amount}`}
						>
							Estornar
						</Button>
					}
					{...reverse(payment.id, amount)}
				/>
			)}
		</li>
	);
}
