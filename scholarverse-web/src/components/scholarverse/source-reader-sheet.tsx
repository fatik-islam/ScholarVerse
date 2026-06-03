"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CopyIcon,
  ExternalLinkIcon,
  FileSearchIcon,
  LoaderCircleIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";

type SourceReaderFocus = {
  documentId: string;
  pageEnd: number;
  pageStart: number;
  quote?: string;
  sourceTitle: string;
};

type SourcePreview = {
  academicDomain: string | null;
  abstract: string;
  author: string;
  canonicalWork: string | null;
  documentId: string;
  downloadUrl: string;
  excerpts: Array<{
    chapterTitle?: string | null;
    content: string;
    id: string;
    pageEnd: number;
    pageStart: number;
    sectionLabel: string;
  }>;
  focusPageEnd: number;
  focusPageStart: number;
  pageCount: number;
  relevanceExplanation: string;
  sourceRole: string | null;
  sourceType: string;
  title: string;
  trustStatus: string;
  year: number | null;
};

export function SourceReaderSheet({
  focus,
  onOpenChange,
  open,
}: {
  focus: SourceReaderFocus | null;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [preview, setPreview] = useState<SourcePreview | null>(null);
  const [selectedExcerptId, setSelectedExcerptId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !focus?.documentId) {
      return;
    }

    const currentFocus = focus;
    let cancelled = false;

    async function loadPreview() {
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          pageEnd: String(currentFocus.pageEnd),
          pageStart: String(currentFocus.pageStart),
        });
        const response = await fetch(
          `/api/documents/${currentFocus.documentId}/preview?${params.toString()}`,
        );
        const result = (await response.json()) as SourcePreview & { error?: string };

        if (!response.ok) {
          throw new Error(result.error || "Reader preview failed.");
        }

        if (!cancelled) {
          setPreview(result);
        }
      } catch (caughtError) {
        if (!cancelled) {
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Reader preview failed.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadPreview();

    return () => {
      cancelled = true;
    };
  }, [focus, open]);

  const resolvedSelectedExcerptId = useMemo(() => {
    if (!preview?.excerpts.length) {
      return null;
    }

    if (
      selectedExcerptId &&
      preview.excerpts.some((excerpt) => excerpt.id === selectedExcerptId)
    ) {
      return selectedExcerptId;
    }

    const matchingExcerpt = focus?.quote
      ? preview.excerpts.find((excerpt) => excerpt.content.includes(focus.quote ?? ""))
      : null;

    return matchingExcerpt?.id ?? preview.excerpts[0]?.id ?? null;
  }, [focus, preview, selectedExcerptId]);

  const selectedExcerpt = useMemo(() => {
    if (!preview?.excerpts.length || !resolvedSelectedExcerptId) {
      return null;
    }

    return (
      preview.excerpts.find((excerpt) => excerpt.id === resolvedSelectedExcerptId) ??
      null
    );
  }, [preview, resolvedSelectedExcerptId]);

  const pdfViewerUrl =
    preview?.sourceType === "PDF"
      ? `${preview.downloadUrl}#page=${selectedExcerpt?.pageStart ?? preview.focusPageStart}&view=FitH`
      : null;

  async function copyText(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(message);
    } catch {
      toast.error("ScholarVerse could not copy this text.");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 border-l border-border/70 bg-background/96 p-0 backdrop-blur-xl sm:max-w-[min(96vw,1400px)]"
      >
        <SheetHeader className="border-b border-border/70 px-3.5 py-4 sm:px-5 sm:py-5">
          <SheetTitle>{preview?.title ?? focus?.sourceTitle ?? "Source reader"}</SheetTitle>
          <SheetDescription>
            Inspect the cited pages, adjacent excerpts, and the underlying source file.
          </SheetDescription>
        </SheetHeader>

        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <LoaderCircleIcon className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="px-6 py-6 text-sm text-destructive">{error}</div>
        ) : preview ? (
          <div className="grid flex-1 gap-0 xl:grid-cols-[22rem_minmax(0,1fr)]">
            <ScrollArea className="border-b border-border/70 xl:border-r xl:border-b-0">
              <div className="space-y-5 px-3.5 py-4 sm:px-5 sm:py-5">
                <div className="section-card rounded-[1.5rem] px-4 py-4 shadow-none">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{preview.sourceType}</Badge>
                    <Badge variant={preview.trustStatus === "verified" ? "default" : "secondary"}>
                      {preview.trustStatus}
                    </Badge>
                    {preview.year ? <Badge variant="outline">{preview.year}</Badge> : null}
                    {preview.academicDomain ? (
                      <Badge variant="outline">{preview.academicDomain}</Badge>
                    ) : null}
                  </div>
                  <div className="mt-3 text-sm text-muted-foreground">
                    {preview.author}
                    {preview.pageCount ? ` · ${preview.pageCount} pages` : ""}
                  </div>
                  <p className="mt-3 text-sm font-medium leading-6 text-foreground">
                    {preview.relevanceExplanation}
                  </p>
                  <p className="mt-3 text-sm leading-7 text-muted-foreground">
                    {preview.abstract}
                  </p>
                  <div className="mt-4 flex flex-col gap-2">
                    <Button
                      variant="outline"
                      className="w-full justify-start rounded-full"
                      onClick={() =>
                        window.open(preview.downloadUrl, "_blank", "noopener,noreferrer")
                      }
                    >
                      <ExternalLinkIcon data-icon="inline-start" />
                      Open full source
                    </Button>
                    {focus?.quote ? (
                      <Button
                        variant="ghost"
                        className="w-full justify-start rounded-full"
                        onClick={() => void copyText(focus.quote ?? "", "Quotation copied.")}
                      >
                        <CopyIcon data-icon="inline-start" />
                        Copy cited quote
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                    Evidence around pp. {preview.focusPageStart}-{preview.focusPageEnd}
                  </div>
                  <div className="space-y-2">
                    {preview.excerpts.map((excerpt, index) => {
                      const isActive = excerpt.id === selectedExcerpt?.id;

                      return (
                        <button
                          key={excerpt.id}
                          type="button"
                          onClick={() => setSelectedExcerptId(excerpt.id)}
                          className={`section-card w-full rounded-[1.35rem] px-4 py-3 text-left transition-colors ${
                            isActive
                              ? "border-primary/35 bg-primary/8"
                              : "hover:bg-muted/35"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background">
                              {index + 1}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-medium leading-6 text-foreground">
                                {excerpt.sectionLabel}
                              </div>
                              <div className="mt-1 text-xs text-muted-foreground">
                                pp. {excerpt.pageStart}-{excerpt.pageEnd}
                              </div>
                              <p className="mt-2 line-clamp-4 text-sm leading-6 text-muted-foreground">
                                {excerpt.content}
                              </p>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </ScrollArea>

            <div className="flex min-h-[72vh] flex-1 flex-col bg-muted/8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-3.5 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                  <FileSearchIcon className="size-4" />
                  <span className="truncate">
                    {pdfViewerUrl ? "Full source preview" : "Expanded excerpt view"}
                  </span>
                </div>
                {selectedExcerpt ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full"
                    onClick={() =>
                      void copyText(selectedExcerpt.content, "Excerpt copied.")
                    }
                  >
                    <CopyIcon data-icon="inline-start" />
                    Copy excerpt
                  </Button>
                ) : null}
              </div>

              {pdfViewerUrl ? (
                <iframe
                  title={preview.title}
                  src={pdfViewerUrl}
                  className="min-h-[52vh] flex-1 bg-background"
                />
              ) : (
                <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">
                  Inline page rendering is available for PDFs. For this source type, use the expanded excerpt below or open the original file.
                </div>
              )}

              {selectedExcerpt ? (
                <div className="soft-divider grid gap-4 px-3.5 py-4 sm:px-5 sm:py-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-sm font-medium text-foreground">
                        {selectedExcerpt.sectionLabel}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        pp. {selectedExcerpt.pageStart}-{selectedExcerpt.pageEnd}
                        {selectedExcerpt.chapterTitle
                          ? ` · ${selectedExcerpt.chapterTitle}`
                          : ""}
                      </div>
                    </div>
                  </div>

                  {focus?.quote ? (
                    <blockquote className="section-card rounded-[1.25rem] px-4 py-3 text-sm leading-7 italic text-muted-foreground shadow-none">
                      {focus.quote}
                    </blockquote>
                  ) : null}

                  <div className="section-card rounded-[1.35rem] px-4 py-4 shadow-none">
                    <div className="label-muted">Expanded excerpt</div>
                    <p className="mt-3 text-sm leading-7 text-foreground/92">
                      {selectedExcerpt.content}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
