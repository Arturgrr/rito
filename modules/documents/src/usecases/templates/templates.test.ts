import type { TestDatabase } from "@rito/db/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createDocumentsDatabase,
	setUpOffice,
} from "../../testing/documents-office.ts";

let database: TestDatabase;
let templates: ReturnType<typeof setUpOffice>["templates"];
let ctx: ReturnType<typeof setUpOffice>["ctx"];

beforeAll(async () => {
	database = await createDocumentsDatabase();
});
afterAll(() => database?.close());
beforeEach(() => {
	({ templates, ctx } = setUpOffice(database));
});

test("modelo: nome repetido e alteração concorrente são conflito", async () => {
	const input = { name: "Recurso", kind: "appeal" as const, content: "a" };
	const created = await templates.createDocumentTemplate.execute(ctx, input);
	await expect(
		templates.createDocumentTemplate.execute(ctx, {
			...input,
			name: "RECURSO",
		}),
	).rejects.toMatchObject({ code: "conflict" });
	await templates.updateDocumentTemplate.execute(ctx, created.id, {
		...input,
		content: "b",
		revision: 1,
	});
	await expect(
		templates.updateDocumentTemplate.execute(ctx, created.id, {
			...input,
			content: "c",
			revision: 1,
		}),
	).rejects.toMatchObject({ code: "conflict" });
	expect(
		(await templates.getDocumentTemplate.execute(ctx, created.id)).content,
	).toBe("b");
	await templates.archiveDocumentTemplate.execute(ctx, created.id);
	await expect(
		templates.getDocumentTemplate.execute(ctx, created.id),
	).rejects.toMatchObject({
		code: "not_found",
	});
});
