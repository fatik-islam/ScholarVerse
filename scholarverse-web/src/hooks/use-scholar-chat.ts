"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type {
  ChatStreamChunk,
  ConversationTurn,
  ResearchMode,
  ResearchTaskId,
  WorkspaceSnapshot,
} from "@/lib/scholarverse/types";

type ChatStatus = "error" | "idle" | "streaming";

function updateLastAssistantTurn(
  turns: ConversationTurn[],
  chunk: ChatStreamChunk,
): ConversationTurn[] {
  if (!turns.length) {
    return turns;
  }

  const next = [...turns];
  const lastTurn = next[next.length - 1];

  if (lastTurn.role !== "assistant") {
    return turns;
  }

  if (chunk.type === "token") {
    next[next.length - 1] = {
      ...lastTurn,
      content: `${lastTurn.content}${chunk.value}`,
    };

    return next;
  }

  if (chunk.type === "final") {
    next[next.length - 1] = {
      ...lastTurn,
      citations: chunk.citations,
      grounding: chunk.grounding,
      model: chunk.model,
      sections: chunk.sections,
      uncertainty: chunk.uncertainty,
    };

    return next;
  }

  return next;
}

export function useScholarChat(snapshot: WorkspaceSnapshot) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [conversationId, setConversationId] = useState<string | null>(
    snapshot.initialConversationId,
  );
  const [turns, setTurns] = useState<ConversationTurn[]>(snapshot.initialTurns);
  const [prompt, setPrompt] = useState(snapshot.querySuggestions[0] ?? "");
  const [mode, setMode] = useState<ResearchMode>(snapshot.defaultMode);
  const [researchTask, setResearchTask] =
    useState<ResearchTaskId>("general-analysis");
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>(
    snapshot.selectedDocumentIds,
  );
  const [selectedModel, setSelectedModel] = useState(
    snapshot.models.find(
      (model) => model.purpose === "chat" && model.availability !== "unavailable",
    )?.value ??
      snapshot.models.find((model) => model.purpose === "chat")?.value ??
      "Qwen/Qwen2.5-32B-Instruct",
  );
  const [status, setStatus] = useState<ChatStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const latestAssistantTurn = useMemo(() => {
    return [...turns].reverse().find((turn) => turn.role === "assistant") ?? null;
  }, [turns]);

  function resetConversation() {
    setConversationId(null);
    setTurns([]);
    setError(null);
    setResearchTask("general-analysis");
    setSelectedDocumentIds([]);
    setPrompt("");
    setStatus("idle");
  }

  async function submitQuestion() {
    const question = prompt.trim();

    if (!question || status === "streaming") {
      return;
    }

    setStatus("streaming");
    setError(null);

    const userTurn: ConversationTurn = {
      citations: [],
      content: question,
      createdAt: new Date().toISOString(),
      id: crypto.randomUUID(),
      role: "user",
      sections: [],
    };

    const assistantTurn: ConversationTurn = {
      citations: [],
      content: "",
      createdAt: new Date().toISOString(),
      grounding: null,
      id: crypto.randomUUID(),
      model: selectedModel,
      question,
      retrievalHits: [],
      role: "assistant",
      sections: [],
      uncertainty: null,
    };

    startTransition(() => {
      setTurns((current) => [...current, userTurn, assistantTurn]);
    });

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          conversationId,
          conversationHistory: turns
            .slice(-4)
            .map((turn) => ({ content: turn.content, role: turn.role })),
          model: selectedModel,
          mode,
          question,
          researchTask,
          selectedDocumentIds,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error("ScholarVerse could not start the streaming response.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let resolvedConversationId = conversationId;

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) {
            continue;
          }

          const chunk = JSON.parse(line) as ChatStreamChunk;

          if (chunk.type === "error") {
            throw new Error(chunk.message);
          }

          if (
            chunk.type === "final" &&
            chunk.conversationId &&
            chunk.conversationId !== resolvedConversationId
          ) {
            resolvedConversationId = chunk.conversationId;

            const nextSearchParams = new URLSearchParams(searchParams.toString());
            nextSearchParams.set("conversation", chunk.conversationId);

            router.replace(`${pathname}?${nextSearchParams.toString()}`);
          }

          startTransition(() => {
            if (chunk.type === "final") {
              setConversationId(chunk.conversationId);
            }
            setTurns((current) => updateLastAssistantTurn(current, chunk));
          });
        }
      }

      setPrompt("");
      setStatus("idle");
      router.refresh();
    } catch (caughtError) {
      setStatus("error");
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "ScholarVerse failed while streaming the response.",
      );
    }
  }

  return {
    error,
    latestAssistantTurn,
    mode,
    prompt,
    researchTask,
    resetConversation,
    selectedModel,
    selectedDocumentIds,
    setMode,
    setPrompt,
    setResearchTask,
    setSelectedModel,
    setSelectedDocumentIds,
    status,
    submitQuestion,
    turns,
    conversationId,
  };
}
