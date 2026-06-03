import { createOpenAICompatibleEmbeddings } from "@/lib/ai/openai-compatible";

export const DEFAULT_EMBEDDING_MODEL = "BAAI/bge-m3";

export function getConfiguredEmbeddingModel() {
  return process.env.SELF_HOSTED_EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODEL;
}

export function isEmbeddingRuntimeConfigured() {
  return Boolean(process.env.SELF_HOSTED_AI_BASE_URL);
}

export function serializeVector(vector: number[]) {
  return `[${vector.join(",")}]`;
}

export async function createChunkEmbeddings(chunks: string[]) {
  const baseUrl = process.env.SELF_HOSTED_AI_BASE_URL;

  if (!baseUrl || !chunks.length) {
    return null;
  }

  return createOpenAICompatibleEmbeddings({
    apiKey: process.env.SELF_HOSTED_AI_API_KEY,
    baseUrl,
    input: chunks,
    model: getConfiguredEmbeddingModel(),
  });
}
