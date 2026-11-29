import { z } from "zod";
import { VOCAB_KINDS } from "@/lib/analysis/schema";

export const addVocabularySchema = z.object({
  expression: z.string().trim().min(1).max(200),
  kind: z.enum(VOCAB_KINDS),
  meaning: z.string().trim().min(1).max(1000),
  meaning_fa: z.string().trim().max(1000).nullable().optional(),
  example: z.string().trim().max(1000).nullable().optional(),
  context: z.string().trim().max(300).nullable().optional(),
  register: z.enum(["formal", "neutral", "informal", "slang"]).default("neutral"),
  difficulty: z.enum(["B1", "B2", "C1", "C2"]).default("B2"),
  source: z.enum(["manual", "expressions"]).default("manual"),
});
