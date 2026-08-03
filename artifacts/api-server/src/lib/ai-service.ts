import OpenAI from "openai";

const openAiKey = process.env["OPENAI_API_KEY"];
const geminiKey = process.env["GEMINI_API_KEY"];

export const openai = new OpenAI({ apiKey: openAiKey || geminiKey || "unconfigured_key" });

/** Split text into ~400-word chunks for embedding (max 15 chunks per note to protect API quota) */
export function chunkText(text: string, maxWords = 400): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length && chunks.length < 15; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords).join(" "));
  }
  return chunks;
}

/** Generate 1536-dim embeddings using OpenAI (if available) or Gemini gemini-embedding-001 */
export async function generateEmbedding(text: string): Promise<number[]> {
  if (openAiKey) {
    const response = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text,
      dimensions: 1536,
    });
    return response.data[0]!.embedding;
  }

  if (geminiKey) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "models/gemini-embedding-001",
          content: { parts: [{ text }] },
          outputDimensionality: 1536,
        }),
      }
    );
    const data = (await res.json()) as any;
    if (data.error) {
      throw new Error(`Gemini Embedding Error: ${data.error.message || JSON.stringify(data.error)}`);
    }
    if (!data.embedding?.values) {
      throw new Error("Gemini returned invalid embedding format.");
    }
    return data.embedding.values;
  }

  throw new Error("No OPENAI_API_KEY or GEMINI_API_KEY configured for embeddings.");
}
