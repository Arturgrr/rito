import { FIELD_LABELS, isFieldName } from "./fields.ts";

/** Campos que um modelo ou documento pode usar. A lista é fixa: não depende do escritório. */
export class ListDocumentFieldsUseCase {
	async execute() {
		return Object.keys(FIELD_LABELS)
			.filter(isFieldName)
			.map((field) => ({ field, label: FIELD_LABELS[field] }));
	}
}
