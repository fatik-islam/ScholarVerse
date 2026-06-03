import { describe, expect, it } from "vitest";

import {
  normalizeProviderModelId,
  resolveBaseUrl,
} from "@/lib/ai/openai-compatible";

describe("openai-compatible provider normalization", () => {
  it("maps OpenRouter root URLs to the correct API base path", () => {
    expect(resolveBaseUrl("https://openrouter.ai")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(resolveBaseUrl("https://openrouter.ai/api")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(resolveBaseUrl("https://openrouter.ai/v1")).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(resolveBaseUrl("https://openrouter.ai/api/v1")).toBe(
      "https://openrouter.ai/api/v1",
    );
  });

  it("normalizes common OpenRouter chat model aliases", () => {
    expect(
      normalizeProviderModelId(
        "https://openrouter.ai",
        "qwen2.5-32b-instruct",
        "chat",
      ),
    ).toBe("qwen/qwen2.5-32b-instruct");
    expect(
      normalizeProviderModelId(
        "https://openrouter.ai",
        "Qwen/Qwen2.5-32B-Instruct",
        "chat",
      ),
    ).toBe("qwen/qwen2.5-32b-instruct");
    expect(
      normalizeProviderModelId(
        "https://openrouter.ai",
        "llama-3.1-70b-instruct",
        "chat",
      ),
    ).toBe("meta-llama/llama-3.1-70b-instruct");
  });

  it("normalizes common OpenRouter embedding aliases without changing local vLLM ids", () => {
    expect(
      normalizeProviderModelId(
        "https://openrouter.ai",
        "BAAI/bge-m3",
        "embedding",
      ),
    ).toBe("baai/bge-m3");
    expect(
      normalizeProviderModelId(
        "http://vllm:8000",
        "Qwen/Qwen2.5-32B-Instruct",
        "chat",
      ),
    ).toBe("Qwen/Qwen2.5-32B-Instruct");
  });
});
