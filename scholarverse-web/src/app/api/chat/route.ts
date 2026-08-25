import { NextResponse } from "next/server";
import { z } from "zod";

import { streamOpenAICompatibleCompletion } from "@/lib/ai/openai-compatible";
import {
  applySessionCookies,
  createAdminInsforgeClient,
} from "@/lib/insforge/server";
import { resolveChatRuntimeModel } from "@/lib/scholarverse/models";
import { logEvent } from "@/lib/observability/log";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";
import {
  buildAcademicSystemPrompt,
  buildAdaptiveAnswerContract,
  formatEvidencePacket,
} from "@/lib/scholarverse/prompts";
import {
  buildCitationsFromSeeds,
  buildGroundedFallbackResponse,
  buildInsufficientEvidenceResponse,
  parseStructuredSections,
  performWorkspaceRetrieval,
  validateAnswerQuotations,
} from "@/lib/scholarverse/retrieval";
import type { ChatStreamChunk } from "@/lib/scholarverse/types";

const requestSchema = z.object({
  conversationHistory: z
    .array(
      z.object({
        content: z.string().trim().min(1).max(8000),
        role: z.enum(["assistant", "user"]),
      }),
    )
    .max(10)
    .default([]),
  conversationId: z.string().uuid().nullable().optional(),
  mode: z.enum(["undergraduate", "graduate", "phd"]),
  model: z.string().trim().min(1).max(180).optional(),
  question: z.string().trim().min(3).max(6000),
  researchTask: z
    .enum([
      "general-analysis",
      "literature-review",
      "thesis-topics",
      "proposal-draft",
      "methodology",
      "research-gaps",
      "viva-prep",
    ])
    .default("general-analysis"),
  selectedDocumentIds: z.array(z.string().uuid()).max(50).default([]),
});

const encoder = new TextEncoder();

function createChunk<T extends ChatStreamChunk>(payload: T) {
  return encoder.encode(`${JSON.stringify(payload)}\n`);
}

async function ensureConversation(
  payload: z.infer<typeof requestSchema>,
  context: Awaited<ReturnType<typeof ensureWorkspaceContextForSession>>,
) {
  const admin = createAdminInsforgeClient();

  if (payload.conversationId) {
    const existing = await admin.database
      .from("conversations")
      .select("id")
      .eq("id", payload.conversationId)
      .eq("profile_id", context.profileId)
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();

    if (!existing.error && existing.data?.id) {
      await admin.database
        .from("conversations")
        .update({
          archived_at: null,
          metadata: {
            last_question: payload.question,
            last_task: payload.researchTask,
          },
          mode: payload.mode,
          selected_document_ids: payload.selectedDocumentIds,
        })
        .eq("id", existing.data.id);

      return existing.data.id;
    }
  }

  const created = await admin.database
    .from("conversations")
    .insert({
      citation_style: "MLA",
      metadata: {
        last_question: payload.question,
        last_task: payload.researchTask,
      },
      mode: payload.mode,
      profile_id: context.profileId,
      selected_document_ids: payload.selectedDocumentIds,
      title: payload.question.slice(0, 120),
      workspace_id: context.workspaceId,
    })
    .select("id")
    .single();

  if (created.error || !created.data) {
    throw new Error("ScholarVerse could not create the conversation.");
  }

  return created.data.id;
}

async function collectStreamedText(options: {
  apiKey?: string;
  baseUrl: string;
  messages: Array<{ content: string; role: "assistant" | "system" | "user" }>;
  model: string;
  onToken: (token: string) => void;
}) {
  let fullText = "";

  for await (const token of streamOpenAICompatibleCompletion({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    messages: options.messages,
    model: options.model,
    temperature: 0.18,
  })) {
    fullText += token;
    options.onToken(token);
  }

  return fullText;
}

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = requestSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();

  if (payload.selectedDocumentIds.length) {
    const selectedDocuments = await admin.database
      .from("documents")
      .select("id")
      .eq("workspace_id", context.workspaceId)
      .eq("ingestion_status", "ready")
      .in("id", payload.selectedDocumentIds);

    if (
      selectedDocuments.error ||
      (selectedDocuments.data ?? []).length !== payload.selectedDocumentIds.length
    ) {
      return NextResponse.json(
        { error: "One or more selected sources are not available in this workspace." },
        { status: 400 },
      );
    }
  }

  const conversationId = await ensureConversation(payload, context);

  const userMessage = await admin.database.from("messages").insert({
    content: payload.question,
    conversation_id: conversationId,
    role: "user",
  });

  if (userMessage.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not save the question." },
      { status: 500 },
    );
  }

  const retrievalStartedAt = Date.now();
  const retrieval = await performWorkspaceRetrieval({
    maxHits: 8,
    question: payload.question,
    researchTask: payload.researchTask,
    selectedDocumentIds: payload.selectedDocumentIds,
    workspaceId: context.workspaceId,
  });
  const retrievalLatencyMs = Date.now() - retrievalStartedAt;
  logEvent("info", "chat.retrieval.completed", {
    hitCount: retrieval.hits.length,
    latencyMs: retrievalLatencyMs,
    requestId,
  });
  const assessment = retrieval.assessment;
  const citations = buildCitationsFromSeeds(retrieval.citations);
  const modelRuntime = resolveChatRuntimeModel(payload.model);
  const model =
    modelRuntime?.value ?? payload.model ?? "scholarverse-evidence-synthesis";

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = (chunk: ChatStreamChunk) =>
        controller.enqueue(createChunk(chunk));

      try {
        let fullText = "";
        let deliveredLiveTokens = false;
        const baseUrl =
          modelRuntime?.availability === "configured"
            ? modelRuntime.baseUrl
            : null;
        let persistedModelName =
          assessment.status === "insufficient"
            ? "scholarverse-evidence-gate"
            : baseUrl
              ? model
              : "scholarverse-evidence-synthesis";

        if (assessment.status === "insufficient") {
          fullText = buildInsufficientEvidenceResponse(payload.question, assessment);
          push({
            type: "token",
            value: fullText,
          });
        } else if (baseUrl) {
          const messages = [
            {
              content: buildAcademicSystemPrompt(payload.mode),
              role: "system" as const,
            },
            ...payload.conversationHistory.map((message) => ({
              content: message.content,
              role: message.role,
            })),
            {
              content: [
                `Question: ${payload.question}`,
                "",
                buildAdaptiveAnswerContract({
                  mode: payload.mode,
                  researchTask: payload.researchTask,
                  template: retrieval.route.answerTemplate,
                }),
                "",
                formatEvidencePacket(retrieval.hits, retrieval.quoteBank),
                "",
                "Rules:",
                "- Stay inside the evidence packet.",
                "- If a point is not supported, leave it out or mark it as uncertain.",
                "- Use direct quotation only from the verified quotation bank.",
                "- Keep the answer natural and scholarly.",
              ].join("\n"),
              role: "user" as const,
            },
          ];

          try {
            fullText = await collectStreamedText({
              apiKey: modelRuntime?.apiKey,
              baseUrl,
              messages,
              model,
              onToken(token) {
                deliveredLiveTokens = true;
                push({
                  type: "token",
                  value: token,
                });
              },
            });

            const quoteValidation = validateAnswerQuotations(
              fullText,
              retrieval.quoteBank,
            );

            if (!quoteValidation.valid) {
              const revised = await collectStreamedText({
                apiKey: modelRuntime?.apiKey,
                baseUrl,
                messages: [
                  {
                    content: buildAcademicSystemPrompt(payload.mode),
                    role: "system",
                  },
                  {
                    content: [
                      "Rewrite the draft without any unverified direct quotation.",
                      "Keep only claims that are supported by the same evidence packet.",
                      "Do not mention that a rewrite occurred.",
                      "",
                      `Draft:\n${fullText}`,
                      "",
                      `Invalid quotations:\n${quoteValidation.invalidQuotes.join("\n")}`,
                    ].join("\n"),
                    role: "user",
                  },
                ],
                model,
                onToken() {
                  // The user already received the draft stream. The corrected text will be persisted
                  // and shown on refresh, while the immediate stream stays stable for this turn.
                },
              }).catch(() => fullText);

              const revisedValidation = validateAnswerQuotations(
                revised,
                retrieval.quoteBank,
              );

              fullText = revisedValidation.valid
                ? revised
                : buildGroundedFallbackResponse(
                    payload.question,
                    payload.mode,
                    retrieval.hits,
                    payload.researchTask,
                    retrieval.route,
                  );
            }
          } catch {
            persistedModelName = "scholarverse-evidence-synthesis";
            fullText = buildGroundedFallbackResponse(
              payload.question,
              payload.mode,
              retrieval.hits,
              payload.researchTask,
              retrieval.route,
            );

            if (!deliveredLiveTokens) {
              push({
                type: "token",
                value: fullText,
              });
            }
          }
        } else {
          fullText = buildGroundedFallbackResponse(
            payload.question,
            payload.mode,
            retrieval.hits,
            payload.researchTask,
            retrieval.route,
          );
          push({
            type: "token",
            value: fullText,
          });
        }

        const sections = parseStructuredSections(fullText);
        const assistantMessage = await admin.database
          .from("messages")
          .insert({
            content: fullText,
            conversation_id: conversationId,
            model_name: persistedModelName,
            retrieval_context: retrieval.hits,
            role: "assistant",
            structured_sections: sections,
          })
          .select("id")
          .single();

        if (assistantMessage.error || !assistantMessage.data) {
          throw new Error("ScholarVerse could not persist the assistant message.");
        }

        if (retrieval.citations.length) {
          const citationInsert = await admin.database
            .from("message_citations")
            .insert(
              retrieval.citations.map((citation) => ({
                chunk_id: citation.chunkId,
                citation_text: citation.styleMap.MLA,
                confidence: citation.relevanceNote ? 1 : 0.9,
                locator: citation.locator,
                message_id: assistantMessage.data.id,
                page_end: citation.pageEnd,
                page_start: citation.pageStart,
                quote: citation.quote,
                style_map: citation.styleMap,
              })),
            );

          if (citationInsert.error) {
            throw new Error("ScholarVerse could not persist message citations.");
          }
        }

        const retrievalEvent = await admin.database.from("retrieval_events").insert({
          abstained: assessment.abstained,
          alignment_score: assessment.alignmentScore,
          answerability_status: assessment.status,
          conversation_id: conversationId,
          domain_confidence: assessment.domainConfidence,
          entity_overlap: assessment.entityOverlap,
          hit_count: retrieval.hits.length,
          latency_ms: retrievalLatencyMs,
          message_id: assistantMessage.data.id,
          mode: payload.mode,
          query_domain: assessment.queryDomain,
          query_embedding_model:
            process.env.SELF_HOSTED_EMBEDDING_MODEL ?? "BAAI/bge-m3",
          query_entities: assessment.queryEntities,
          query_text: payload.question,
          rerank_model: process.env.SELF_HOSTED_RERANKER_MODEL ?? payload.researchTask,
          reranker_used: assessment.rerankerUsed,
          top_chunks: retrieval.hits,
          workspace_id: context.workspaceId,
        });

        if (retrievalEvent.error) {
          throw new Error("ScholarVerse could not log the retrieval event.");
        }

        push({
          citations,
          conversationId,
          grounding: assessment,
          model: persistedModelName,
          route: retrieval.route,
          sections,
          type: "final",
          uncertainty: assessment.status === "grounded" ? null : assessment.reason,
        });
        logEvent("info", "chat.response.completed", {
          conversationId,
          requestId,
          status: assessment.status,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "ScholarVerse could not complete the response.";

        logEvent("error", "chat.response.failed", { message, requestId });

        push({
          message,
          type: "error",
        });
      } finally {
        controller.close();
      }
    },
  });

  const response = new NextResponse(stream, {
    headers: {
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Request-Id": requestId,
    },
  });

  if (session.refreshed) {
    applySessionCookies(response, session);
  }

  return response;
}
