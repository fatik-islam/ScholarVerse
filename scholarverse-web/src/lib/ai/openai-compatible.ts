import { canonicalAppUrl } from "@/lib/env";

type OpenAICompatibleRole = "assistant" | "system" | "user";

type OpenAICompatibleMessage = {
  role: OpenAICompatibleRole;
  content: string;
};

type StreamOptions = {
  baseUrl: string;
  apiKey?: string;
  model: string;
  messages: OpenAICompatibleMessage[];
  temperature?: number;
};

type EmbeddingOptions = {
  apiKey?: string;
  baseUrl: string;
  input: string | string[];
  model: string;
};

type InferencePurpose = "chat" | "embedding";

const OPENROUTER_CHAT_MODEL_ALIASES: Record<string, string> = {
  "llama-3.1-70b-instruct": "meta-llama/llama-3.1-70b-instruct",
  "meta-llama/llama-3.1-70b-instruct": "meta-llama/llama-3.1-70b-instruct",
  "qwen/qwen2.5-32b-instruct": "qwen/qwen2.5-32b-instruct",
  "qwen2.5-32b-instruct": "qwen/qwen2.5-32b-instruct",
};

const OPENROUTER_EMBEDDING_MODEL_ALIASES: Record<string, string> = {
  "baai/bge-m3": "baai/bge-m3",
  "bge-m3": "baai/bge-m3",
};

function isOpenRouterBaseUrl(baseUrl: string) {
  try {
    return new URL(baseUrl).hostname.endsWith("openrouter.ai");
  } catch {
    return /openrouter\.ai/i.test(baseUrl);
  }
}

export function resolveBaseUrl(baseUrl: string) {
  const normalized = baseUrl.replace(/\/$/, "");

  if (isOpenRouterBaseUrl(normalized)) {
    if (normalized.endsWith("/api/v1")) {
      return normalized;
    }

    if (normalized.endsWith("/api")) {
      return `${normalized}/v1`;
    }

    if (normalized.endsWith("/v1")) {
      return normalized.replace(/\/v1$/i, "/api/v1");
    }

    return `${normalized}/api/v1`;
  }

  return normalized.endsWith("/v1") ? normalized : `${normalized}/v1`;
}

export function normalizeProviderModelId(
  baseUrl: string,
  model: string,
  purpose: InferencePurpose,
) {
  const trimmed = model.trim();

  if (!trimmed || !isOpenRouterBaseUrl(baseUrl)) {
    return trimmed;
  }

  const normalized = trimmed.toLowerCase();
  const aliasTable =
    purpose === "chat"
      ? OPENROUTER_CHAT_MODEL_ALIASES
      : OPENROUTER_EMBEDDING_MODEL_ALIASES;

  if (aliasTable[normalized]) {
    return aliasTable[normalized];
  }

  return normalized.includes("/") ? normalized : trimmed;
}

function buildRequestHeaders(baseUrl: string, apiKey?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey || "scholarverse-local"}`,
    "Content-Type": "application/json",
  };

  if (isOpenRouterBaseUrl(baseUrl)) {
    headers["HTTP-Referer"] =
      process.env.NEXT_PUBLIC_APP_URL ?? canonicalAppUrl;
    headers["X-Title"] = "ScholarVerse";
  }

  return headers;
}

async function extractFailureMessage(response: Response, prefix: string) {
  let detail = "";

  try {
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      const payload = (await response.json()) as {
        detail?: string;
        error?: {
          message?: string;
        };
        message?: string;
      };

      detail =
        payload.error?.message?.trim() ??
        payload.message?.trim() ??
        payload.detail?.trim() ??
        "";
    } else {
      detail = (await response.text()).trim();
    }
  } catch {
    detail = "";
  }

  return detail ? `${prefix} ${detail}` : prefix;
}

export async function* streamOpenAICompatibleCompletion({
  baseUrl,
  apiKey,
  model,
  messages,
  temperature = 0.2,
}: StreamOptions) {
  const resolvedBaseUrl = resolveBaseUrl(baseUrl);
  const resolvedModel = normalizeProviderModelId(baseUrl, model, "chat");
  const response = await fetch(`${resolvedBaseUrl}/chat/completions`, {
    method: "POST",
    headers: buildRequestHeaders(baseUrl, apiKey),
    body: JSON.stringify({
      model: resolvedModel,
      messages,
      stream: true,
      temperature,
    }),
    cache: "no-store",
  });

  if (!response.ok || !response.body) {
    throw new Error(
      await extractFailureMessage(
        response,
        `Inference request failed with status ${response.status}.`,
      ),
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });

    while (buffer.includes("\n\n")) {
      const boundary = buffer.indexOf("\n\n");
      const rawEvent = buffer.slice(0, boundary).trim();
      buffer = buffer.slice(boundary + 2);

      if (!rawEvent) {
        continue;
      }

      for (const line of rawEvent.split("\n")) {
        if (!line.startsWith("data:")) {
          continue;
        }

        const data = line.slice(5).trim();

        if (data === "[DONE]") {
          return;
        }

        const payload = JSON.parse(data) as {
          choices?: Array<{
            delta?: {
              content?: string;
            };
            message?: {
              content?: string;
            };
          }>;
        };

        const token =
          payload.choices?.[0]?.delta?.content ??
          payload.choices?.[0]?.message?.content ??
          "";

        if (token) {
          yield token;
        }
      }
    }
  }
}

export async function createOpenAICompatibleEmbeddings({
  apiKey,
  baseUrl,
  input,
  model,
}: EmbeddingOptions) {
  const resolvedBaseUrl = resolveBaseUrl(baseUrl);
  const resolvedModel = normalizeProviderModelId(baseUrl, model, "embedding");
  const response = await fetch(`${resolvedBaseUrl}/embeddings`, {
    method: "POST",
    headers: buildRequestHeaders(baseUrl, apiKey),
    body: JSON.stringify({
      input,
      model: resolvedModel,
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      await extractFailureMessage(
        response,
        `Embedding request failed with status ${response.status}.`,
      ),
    );
  }

  const payload = (await response.json()) as {
    data?: Array<{
      embedding: number[] | string;
      index: number;
    }>;
  };

  if (!payload.data?.length) {
    throw new Error("The embedding endpoint returned no vectors.");
  }

  return payload.data
    .sort((left, right) => left.index - right.index)
    .map((item) => {
      if (Array.isArray(item.embedding)) {
        return item.embedding;
      }

      return item.embedding
        .replace(/^\[/, "")
        .replace(/\]$/, "")
        .split(",")
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isFinite(value));
    });
}
