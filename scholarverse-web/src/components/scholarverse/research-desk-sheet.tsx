"use client";

import { useMemo, useState } from "react";
import {
  BookOpenTextIcon,
  DownloadIcon,
  FilePenLineIcon,
  FlaskConicalIcon,
  LoaderCircleIcon,
  NotebookPenIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import type {
  AnnotationRecord,
  CitationStyle,
  ExportFormat,
  LibraryDocument,
  ResearchNote,
  ResearchTaskId,
  ConversationTurn,
} from "@/lib/scholarverse/types";
import {
  getResearchTask,
  researchTaskOptions,
} from "@/lib/scholarverse/research-tools";

type AnnotationSeed = {
  comment?: string;
  documentId?: string;
  pageNumber?: number | null;
  selectedText: string;
};

function downloadTextFile(content: string, fileName: string, contentType: string) {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ResearchDeskSheet({
  annotations,
  conversationId,
  documents,
  initialTab = "notes",
  noteSeed,
  notes,
  onOpenChange,
  onOpenDocument,
  onRefresh,
  onSelectTask,
  onSelectedDocumentIdsChange,
  onUseTemplate,
  open,
  researchTask,
  selectedDocumentIds,
  seedAnnotation,
  turns,
}: {
  annotations: AnnotationRecord[];
  conversationId: string | null;
  documents: LibraryDocument[];
  initialTab?: "annotations" | "exports" | "library" | "notes" | "tools";
  noteSeed?: AnnotationSeed | null;
  notes: ResearchNote[];
  onOpenChange: (open: boolean) => void;
  onOpenDocument?: (options: {
    documentId: string;
    pageEnd: number;
    pageStart: number;
    quote?: string;
    sourceTitle: string;
  }) => void;
  onRefresh: () => void;
  onSelectTask: (task: ResearchTaskId) => void;
  onSelectedDocumentIdsChange: (documentIds: string[]) => void;
  onUseTemplate: (template: string) => void;
  open: boolean;
  researchTask: ResearchTaskId;
  selectedDocumentIds: string[];
  seedAnnotation?: AnnotationSeed | null;
  turns: ConversationTurn[];
}) {
  const [activeTab, setActiveTab] = useState(
    seedAnnotation ? "annotations" : initialTab,
  );
  const [noteTitle, setNoteTitle] = useState(noteSeed ? "Source note" : "");
  const [noteBody, setNoteBody] = useState(noteSeed?.selectedText ?? "");
  const [noteTag, setNoteTag] = useState("note");
  const [noteDocumentId, setNoteDocumentId] = useState<string>(
    noteSeed?.documentId ?? "none",
  );
  const [annotationText, setAnnotationText] = useState(
    seedAnnotation?.selectedText ?? "",
  );
  const [annotationComment, setAnnotationComment] = useState(
    seedAnnotation?.comment ?? "",
  );
  const [annotationDocumentId, setAnnotationDocumentId] = useState<string>(
    seedAnnotation?.documentId ?? "none",
  );
  const [annotationPage, setAnnotationPage] = useState(
    seedAnnotation?.pageNumber ? String(seedAnnotation.pageNumber) : "",
  );
  const [annotationColor, setAnnotationColor] = useState("amber");
  const [exportStyle, setExportStyle] = useState<CitationStyle>("MLA");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("bibliography");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const selectedTask = useMemo(() => getResearchTask(researchTask), [researchTask]);

  async function createNote() {
    if (!noteTitle.trim() || !noteBody.trim()) {
      toast.error("Add a note title and body.");
      return;
    }

    setPendingAction("note");

    try {
      const response = await fetch("/api/notes", {
        body: JSON.stringify({
          body: noteBody,
          documentId: noteDocumentId === "none" ? null : noteDocumentId,
          tag: noteTag,
          title: noteTitle,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Note save failed.");
      }

      setNoteTitle("");
      setNoteBody("");
      setNoteTag("note");
      setNoteDocumentId("none");
      onRefresh();
      toast.success("Research note saved.");
    } catch (caughtError) {
      toast.error(caughtError instanceof Error ? caughtError.message : "Note save failed.");
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteNote(noteId: string) {
    setPendingAction(noteId);

    try {
      const response = await fetch(`/api/notes/${noteId}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Note deletion failed.");
      }

      onRefresh();
      toast.success("Note deleted.");
    } catch (caughtError) {
      toast.error(caughtError instanceof Error ? caughtError.message : "Note deletion failed.");
    } finally {
      setPendingAction(null);
    }
  }

  async function createAnnotation() {
    if (!annotationText.trim()) {
      toast.error("Add quoted or selected text for the annotation.");
      return;
    }

    setPendingAction("annotation");

    try {
      const response = await fetch("/api/annotations", {
        body: JSON.stringify({
          color: annotationColor,
          comment: annotationComment || null,
          documentId: annotationDocumentId === "none" ? null : annotationDocumentId,
          pageNumber: annotationPage ? Number(annotationPage) : null,
          selectedText: annotationText,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Annotation save failed.");
      }

      setAnnotationText("");
      setAnnotationComment("");
      setAnnotationDocumentId("none");
      setAnnotationPage("");
      setAnnotationColor("amber");
      onRefresh();
      toast.success("Annotation saved.");
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error ? caughtError.message : "Annotation save failed.",
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteAnnotation(annotationId: string) {
    setPendingAction(annotationId);

    try {
      const response = await fetch(`/api/annotations/${annotationId}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Annotation deletion failed.");
      }

      onRefresh();
      toast.success("Annotation deleted.");
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error ? caughtError.message : "Annotation deletion failed.",
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function exportConversation() {
    if (!conversationId) {
      toast.error("Start or open a chat before exporting.");
      return;
    }

    setPendingAction("export");

    try {
      const response = await fetch("/api/exports", {
        body: JSON.stringify({
          conversationId,
          format: exportFormat,
          style: exportStyle,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const result = (await response.json()) as {
        content?: string;
        contentType?: string;
        error?: string;
        fileName?: string;
      };

      if (!response.ok || !result.content || !result.fileName || !result.contentType) {
        throw new Error(result.error || "Export failed.");
      }

      downloadTextFile(result.content, result.fileName, result.contentType);
      toast.success("Export ready.");
    } catch (caughtError) {
      toast.error(caughtError instanceof Error ? caughtError.message : "Export failed.");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 border-l border-border/70 bg-background/96 p-0 backdrop-blur-xl sm:max-w-3xl">
        <SheetHeader className="border-b border-border/70 px-3.5 py-4 sm:px-5 sm:py-5">
          <SheetTitle>Research desk</SheetTitle>
          <SheetDescription>
            Capture notes, store annotations, export citations, and switch between dedicated academic workflows.
          </SheetDescription>
        </SheetHeader>

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex min-h-0 flex-1"
        >
          <div className="border-b border-border/70 px-3.5 py-3 sm:px-4">
            <TabsList className="subtle-panel grid h-auto w-full grid-cols-2 gap-2 rounded-[1.3rem] p-1 sm:grid-cols-5">
              <TabsTrigger value="library">Library</TabsTrigger>
              <TabsTrigger value="notes">Notes</TabsTrigger>
              <TabsTrigger value="annotations">Annotations</TabsTrigger>
              <TabsTrigger value="exports">Exports</TabsTrigger>
              <TabsTrigger value="tools">Tools</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="library" className="min-h-0 flex-1">
            <ScrollArea className="h-full">
              <div className="space-y-4 px-3.5 py-4 sm:px-4">
                <div className="section-card rounded-[1.25rem] px-4 py-4 text-sm text-muted-foreground shadow-none">
                  Choose the sources for this chat. With none selected, ScholarVerse searches the full shared corpus.
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Badge variant={selectedDocumentIds.length ? "secondary" : "default"}>
                      {selectedDocumentIds.length
                        ? `${selectedDocumentIds.length} selected`
                        : "All sources"}
                    </Badge>
                    {selectedDocumentIds.length ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rounded-full"
                        onClick={() => onSelectedDocumentIdsChange([])}
                      >
                        Use all sources
                      </Button>
                    ) : null}
                  </div>
                </div>
                {documents.length ? (
                  documents.map((document) => (
                    <div
                      key={document.id}
                      className="section-card rounded-[1.35rem] px-4 py-4 shadow-none"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[1rem] font-medium leading-6 text-foreground">
                            {document.title}
                          </div>
                          <div className="mt-1 text-sm text-muted-foreground">
                            {document.author}
                            {document.year ? ` · ${document.year}` : ""}
                            {document.academicDomain ? ` · ${document.academicDomain}` : ""}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="outline">{document.sourceType}</Badge>
                          <Badge
                            variant={
                              document.trustState === "verified" ? "default" : "secondary"
                            }
                          >
                            {document.trustState}
                          </Badge>
                        </div>
                      </div>
                      <p className="mt-3 text-sm leading-7 text-muted-foreground">
                        {document.abstract || document.quote}
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button
                          variant={selectedDocumentIds.includes(document.id) ? "default" : "outline"}
                          className="rounded-full"
                          disabled={document.ingestionStatus !== "ready"}
                          onClick={() => {
                            const selected = selectedDocumentIds.includes(document.id);
                            onSelectedDocumentIdsChange(
                              selected
                                ? selectedDocumentIds.filter((id) => id !== document.id)
                                : [...selectedDocumentIds, document.id],
                            );
                          }}
                        >
                          {selectedDocumentIds.includes(document.id)
                            ? "Selected for chat"
                            : "Use in chat"}
                        </Button>
                        <Button
                          variant="outline"
                          className="rounded-full"
                          onClick={() =>
                            onOpenDocument?.({
                              documentId: document.id,
                              pageEnd: document.pageEnd,
                              pageStart: document.pageStart,
                              quote: document.quote,
                              sourceTitle: document.title,
                            })
                          }
                        >
                          <BookOpenTextIcon data-icon="inline-start" />
                          Preview source
                        </Button>
                        <Button
                          variant="ghost"
                          className="rounded-full"
                          onClick={() => {
                            setAnnotationDocumentId(document.id);
                            setActiveTab("annotations");
                          }}
                        >
                          <FilePenLineIcon data-icon="inline-start" />
                          Annotate
                        </Button>
                        <Button
                          variant="ghost"
                          className="rounded-full"
                          onClick={() => {
                            setNoteDocumentId(document.id);
                            setActiveTab("notes");
                          }}
                        >
                          <NotebookPenIcon data-icon="inline-start" />
                          Add note
                        </Button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="px-2 py-6 text-sm text-muted-foreground">
                    No corpus documents are available yet.
                  </div>
                )}
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="notes" className="min-h-0 flex-1">
            <div className="grid h-full gap-0 xl:grid-cols-[0.95fr_1.05fr]">
              <ScrollArea className="border-b border-border/70 xl:border-r xl:border-b-0">
                <div className="space-y-3 px-3.5 py-4 sm:px-4">
                  {notes.length ? (
                    notes.map((note) => (
                      <div
                        key={note.id}
                        className="section-card rounded-[1.25rem] px-4 py-3 shadow-none"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-medium">{note.title}</div>
                            <div className="mt-1 text-xs text-muted-foreground">{note.tag}</div>
                          </div>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={pendingAction === note.id}
                            onClick={() => void deleteNote(note.id)}
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                        <p className="mt-3 text-sm leading-7 text-muted-foreground">
                          {note.body}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="px-2 py-6 text-sm text-muted-foreground">
                      No notes yet.
                    </div>
                  )}
                </div>
              </ScrollArea>

              <div className="space-y-4 px-3.5 py-4 sm:px-4">
                <Input
                  placeholder="Note title"
                  value={noteTitle}
                  onChange={(event) => setNoteTitle(event.target.value)}
                />
                <Textarea
                  placeholder="Save a research note, claim, or interpretive observation..."
                  value={noteBody}
                  onChange={(event) => setNoteBody(event.target.value)}
                  className="min-h-40"
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    placeholder="Tag"
                    value={noteTag}
                    onChange={(event) => setNoteTag(event.target.value)}
                  />
                  <Select
                    value={noteDocumentId}
                    onValueChange={(value) => setNoteDocumentId(value ?? "none")}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Link source" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Link source</SelectLabel>
                        <SelectItem value="none">No linked source</SelectItem>
                        {documents.map((document) => (
                          <SelectItem key={document.id} value={document.id}>
                            {document.title}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  onClick={() => void createNote()}
                  disabled={pendingAction === "note"}
                  className="w-full rounded-full sm:w-auto"
                >
                  {pendingAction === "note" ? (
                    <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
                  ) : (
                    <NotebookPenIcon data-icon="inline-start" />
                  )}
                  Save note
                </Button>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="annotations" className="min-h-0 flex-1">
            <div className="grid h-full gap-0 xl:grid-cols-[0.95fr_1.05fr]">
              <ScrollArea className="border-b border-border/70 xl:border-r xl:border-b-0">
                <div className="space-y-3 px-3.5 py-4 sm:px-4">
                  {annotations.length ? (
                    annotations.map((annotation) => (
                      <div
                        key={annotation.id}
                        className="section-card rounded-[1.25rem] px-4 py-3 shadow-none"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="font-medium">
                              {annotation.documentTitle ?? "Unlinked annotation"}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {annotation.pageNumber ? `p. ${annotation.pageNumber}` : "No page set"}
                            </div>
                          </div>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={pendingAction === annotation.id}
                            onClick={() => void deleteAnnotation(annotation.id)}
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                        <blockquote className="mt-3 rounded-[1rem] bg-muted/40 px-3 py-2 text-sm italic text-muted-foreground">
                          {annotation.selectedText}
                        </blockquote>
                        {annotation.comment ? (
                          <p className="mt-3 text-sm leading-7 text-muted-foreground">
                            {annotation.comment}
                          </p>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <div className="px-2 py-6 text-sm text-muted-foreground">
                      No annotations yet.
                    </div>
                  )}
                </div>
              </ScrollArea>

              <div className="space-y-4 px-3.5 py-4 sm:px-4">
                <Textarea
                  placeholder="Selected text or quoted passage"
                  value={annotationText}
                  onChange={(event) => setAnnotationText(event.target.value)}
                  className="min-h-32"
                />
                <Textarea
                  placeholder="Comment or interpretive note"
                  value={annotationComment}
                  onChange={(event) => setAnnotationComment(event.target.value)}
                  className="min-h-28"
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <Select
                    value={annotationDocumentId}
                    onValueChange={(value) => setAnnotationDocumentId(value ?? "none")}
                  >
                    <SelectTrigger className="sm:col-span-2">
                      <SelectValue placeholder="Link source" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Link source</SelectLabel>
                        <SelectItem value="none">No linked source</SelectItem>
                        {documents.map((document) => (
                          <SelectItem key={document.id} value={document.id}>
                            {document.title}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="Page"
                    value={annotationPage}
                    onChange={(event) => setAnnotationPage(event.target.value)}
                  />
                </div>
                <Select
                  value={annotationColor}
                  onValueChange={(value) => setAnnotationColor(value ?? "amber")}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Color" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Annotation color</SelectLabel>
                      {["amber", "sky", "emerald", "rose"].map((color) => (
                        <SelectItem key={color} value={color}>
                          {color}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Button
                  onClick={() => void createAnnotation()}
                  disabled={pendingAction === "annotation"}
                  className="w-full rounded-full sm:w-auto"
                >
                  {pendingAction === "annotation" ? (
                    <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
                  ) : (
                    <FilePenLineIcon data-icon="inline-start" />
                  )}
                  Save annotation
                </Button>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="exports" className="min-h-0 flex-1">
            <div className="space-y-5 px-3.5 py-4 sm:px-4">
              <div className="text-sm text-muted-foreground">
                Export the current conversation bibliography or a research brief backed by the saved notes and linked citations.
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select value={exportFormat} onValueChange={(value) => setExportFormat(value as ExportFormat)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Export format" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Format</SelectLabel>
                      <SelectItem value="bibliography">Bibliography</SelectItem>
                      <SelectItem value="bibtex">BibTeX</SelectItem>
                      <SelectItem value="research-brief">Research brief</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Select value={exportStyle} onValueChange={(value) => setExportStyle(value as CitationStyle)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Citation style" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Style</SelectLabel>
                      <SelectItem value="MLA">MLA</SelectItem>
                      <SelectItem value="APA">APA</SelectItem>
                      <SelectItem value="Chicago">Chicago</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="section-card rounded-[1.25rem] px-4 py-3 text-sm text-muted-foreground shadow-none">
                Current chat turns: {turns.length}. Saved notes: {notes.length}. Saved annotations: {annotations.length}.
              </div>
              <Button
                onClick={() => void exportConversation()}
                disabled={pendingAction === "export"}
                className="w-full rounded-full sm:w-auto"
              >
                {pendingAction === "export" ? (
                  <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
                ) : (
                  <DownloadIcon data-icon="inline-start" />
                )}
                Generate export
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="tools" className="min-h-0 flex-1">
            <ScrollArea className="h-full">
              <div className="space-y-3 px-3.5 py-4 sm:px-4">
                {researchTaskOptions.map((task) => (
                  <div
                    key={task.id}
                    className="section-card rounded-[1.25rem] px-4 py-4 shadow-none"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{task.label}</span>
                          {researchTask === task.id ? <Badge>Active</Badge> : null}
                        </div>
                        <p className="text-sm text-muted-foreground">{task.description}</p>
                      </div>
                      <Button
                        variant={researchTask === task.id ? "secondary" : "outline"}
                        className="w-full rounded-full sm:w-auto"
                        onClick={() => {
                          onSelectTask(task.id);
                          if (task.promptTemplate) {
                            onUseTemplate(task.promptTemplate);
                          }
                        }}
                      >
                        {task.id === "literature-review" ? (
                          <BookOpenTextIcon data-icon="inline-start" />
                        ) : task.id === "methodology" ? (
                          <FlaskConicalIcon data-icon="inline-start" />
                        ) : (
                          <SparklesIcon data-icon="inline-start" />
                        )}
                        Use
                      </Button>
                    </div>
                  </div>
                ))}
                <div className="section-card rounded-[1.25rem] px-4 py-4 text-sm text-muted-foreground shadow-none">
                  Active workflow: <span className="font-medium text-foreground">{selectedTask.label}</span>
                  <div className="mt-2">{selectedTask.description}</div>
                </div>
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
