import { ChatGroq } from "@langchain/groq";
import { z } from "zod";

const Plan = z.object({
  items: z.array(z.object({
    item: z.string(),
    quantity: z.number().nullable(),
    needBy: z.string().nullable().describe("YYYY-MM-DD"),
  })),
});

const llm = new ChatGroq({ model: "openai/gpt-oss-20b", temperature: 0 })
  .withStructuredOutput(Plan, { name: "extract_plan" });

export async function extractPlan(text: string, today: string) {
  const { items } = await llm.invoke([
    {
      role: "system",
      content: `Extract every item to be procured from this plan. Today is ${today}. Each item can have its own date. If only a month is given, use its first day. Use null for a missing quantity or date. Only list items the text mentions.`,
    },
    { role: "user", content: text },
  ]);
  return items;
}