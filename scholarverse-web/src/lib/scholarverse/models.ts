import type { ModelOption } from "@/lib/scholarverse/types";

type RuntimeModelConfig = {
  apiKey?: string;
  availability: "configured" | "unavailable";
  baseUrl?: string;
  description?: string;
  host: string;
  label: string;
  purpose: "chat" | "embedding";
  shortLabel?: string;
  value: string;
};

type RawCatalogEntry = {
  apiKey?: string;
  apiKeyEnv?: string;
  baseUrl?: string;
  baseUrlEnv?: string;
  description?: string;
  host?: string;
  label?: string;
  purpose?: "chat" | "embedding";
  shortLabel?: string;
  value: string;
};

function normalizePresentationKey(value: string) {
  return value.trim().toLowerCase();
}

function defaultChatPresentation(value: string) {
  const normalized = normalizePresentationKey(value);

  if (
    normalized === "qwen/qwen2.5-32b-instruct" ||
    normalized === "qwen2.5-32b-instruct"
  ) {
    return {
      description: "Faster answers for everyday research help",
      label: "Fast Model",
      shortLabel: "Fast Model",
    };
  }

  if (
    normalized === "meta-llama/llama-3.1-70b-instruct" ||
    normalized === "llama-3.1-70b-instruct"
  ) {
    return {
      description: "Deeper reasoning and denser synthesis",
      label: "Thinking Model",
      shortLabel: "Thinking Model",
    };
  }

  return {
    description: "Self-hosted academic chat model",
    label: value.split("/").pop() ?? value,
    shortLabel: value.split("/").pop() ?? value,
  };
}

function defaultEmbeddingPresentation(value: string) {
  const normalized = normalizePresentationKey(value);

  if (normalized === "baai/bge-m3" || normalized === "bge-m3") {
    return {
      description: "Open-source semantic embeddings",
      label: "BGE-M3 Embeddings",
      shortLabel: "Embeddings",
    };
  }

  return {
    description: "Embedding model",
    label: value.split("/").pop() ?? value,
    shortLabel: value.split("/").pop() ?? value,
  };
}

function inferHost(baseUrl?: string) {
  if (baseUrl?.includes("openrouter.ai")) {
    return "OpenRouter";
  }

  return "vLLM";
}

function buildRuntimeEntry(entry: RawCatalogEntry): RuntimeModelConfig {
  const purpose = entry.purpose ?? "chat";
  const defaults =
    purpose === "chat"
      ? defaultChatPresentation(entry.value)
      : defaultEmbeddingPresentation(entry.value);
  const baseUrl = entry.baseUrl ?? (entry.baseUrlEnv ? process.env[entry.baseUrlEnv] : undefined);
  const apiKey = entry.apiKey ?? (entry.apiKeyEnv ? process.env[entry.apiKeyEnv] : undefined);

  return {
    apiKey,
    availability:
      purpose === "chat" && !baseUrl ? "unavailable" : "configured",
    baseUrl,
    description: entry.description ?? defaults.description,
    host: entry.host ?? inferHost(baseUrl),
    label: entry.label ?? defaults.label,
    purpose,
    shortLabel: entry.shortLabel ?? defaults.shortLabel,
    value: entry.value,
  };
}

function parseCatalogFromEnv() {
  const raw = process.env.SCHOLARVERSE_MODEL_CATALOG?.trim();

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as RawCatalogEntry[];

    if (!Array.isArray(parsed) || !parsed.length) {
      return null;
    }

    return parsed
      .filter((entry): entry is RawCatalogEntry => Boolean(entry?.value))
      .map(buildRuntimeEntry);
  } catch {
    return null;
  }
}

function buildFallbackCatalog() {
  const chatValue =
    process.env.SELF_HOSTED_CHAT_MODEL ?? "Qwen/Qwen2.5-32B-Instruct";
  const embeddingValue =
    process.env.SELF_HOSTED_EMBEDDING_MODEL ?? "BAAI/bge-m3";

  return [
    buildRuntimeEntry({
      apiKeyEnv: "SELF_HOSTED_AI_API_KEY",
      baseUrlEnv: "SELF_HOSTED_AI_BASE_URL",
      purpose: "chat",
      value: chatValue,
    }),
    buildRuntimeEntry({
      apiKeyEnv: "SELF_HOSTED_AI_API_KEY",
      baseUrlEnv: "SELF_HOSTED_AI_BASE_URL",
      purpose: "embedding",
      value: embeddingValue,
    }),
  ];
}

export function getRuntimeModelCatalog() {
  const fromEnv = parseCatalogFromEnv();

  return fromEnv?.length ? fromEnv : buildFallbackCatalog();
}

export function getConfiguredModelOptions(): ModelOption[] {
  return getRuntimeModelCatalog().map<ModelOption>((entry) => ({
    availability: entry.availability,
    description: entry.description,
    host: entry.host,
    label: entry.label,
    purpose: entry.purpose,
    shortLabel: entry.shortLabel,
    value: entry.value,
  }));
}

export function resolveChatRuntimeModel(requestedModel?: string) {
  const chatModels = getRuntimeModelCatalog().filter((entry) => entry.purpose === "chat");
  const defaultModel = chatModels[0];
  const resolved =
    chatModels.find((entry) => entry.value === requestedModel) ?? defaultModel;

  if (!resolved) {
    return null;
  }

  return {
    apiKey: resolved.apiKey ?? process.env.SELF_HOSTED_AI_API_KEY,
    availability: resolved.availability,
    baseUrl: resolved.baseUrl ?? process.env.SELF_HOSTED_AI_BASE_URL,
    description: resolved.description,
    label: resolved.label,
    shortLabel: resolved.shortLabel,
    value: resolved.value,
  };
}
