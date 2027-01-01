import { z } from "zod";
import { DOCUMENT_KINDS } from "../../repositories/document-repository.ts";

export const documentKind = z.enum(DOCUMENT_KINDS);
