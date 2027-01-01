import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { ChargeSuccessFeeUseCase } from "./chargeSuccessFee-usecase.ts";
import { CloseFeeAgreementUseCase } from "./closeFeeAgreement-usecase.ts";
import { CreateFeeAgreementUseCase } from "./createFeeAgreement-usecase.ts";
import { ExtendMonthlyAgreementsUseCase } from "./extendMonthlyAgreements-usecase.ts";
import { GetFeeAgreementUseCase } from "./getFeeAgreement-usecase.ts";
import { ListFeeAgreementsUseCase } from "./listFeeAgreements-usecase.ts";
import { PreviewFeeAgreementClosingUseCase } from "./previewFeeAgreementClosing-usecase.ts";
import { UpdateFeeAgreementUseCase } from "./updateFeeAgreement-usecase.ts";

export function createAgreementUseCases(deps: FinanceUseCaseDeps) {
	const getFeeAgreement = new GetFeeAgreementUseCase(deps);
	const withDetail = { ...deps, getFeeAgreement };
	return {
		chargeSuccessFee: new ChargeSuccessFeeUseCase(withDetail),
		closeFeeAgreement: new CloseFeeAgreementUseCase(withDetail),
		createFeeAgreement: new CreateFeeAgreementUseCase(withDetail),
		extendMonthlyAgreements: new ExtendMonthlyAgreementsUseCase(deps),
		getFeeAgreement,
		listFeeAgreements: new ListFeeAgreementsUseCase(deps),
		previewFeeAgreementClosing: new PreviewFeeAgreementClosingUseCase(deps),
		updateFeeAgreement: new UpdateFeeAgreementUseCase(withDetail),
	};
}
