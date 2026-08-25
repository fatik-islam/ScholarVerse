"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { motion } from "framer-motion";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpIcon,
  BookOpenTextIcon,
  CheckIcon,
  CopyIcon,
  FilePenLineIcon,
  FlagIcon,
  LoaderCircleIcon,
  LogOutIcon,
  MessageSquareTextIcon,
  MoreHorizontalIcon,
  NotebookPenIcon,
  PlusIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ResearchDeskSheet } from "@/components/scholarverse/research-desk-sheet";
import { ResearchRichText } from "@/components/scholarverse/research-rich-text";
import { SourceReaderSheet } from "@/components/scholarverse/source-reader-sheet";
import { ThemeToggle } from "@/components/scholarverse/theme-toggle";
import { BrandLockup } from "@/components/scholarverse/brand-lockup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenuAction,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useScholarChat } from "@/hooks/use-scholar-chat";
import type {
  CitationStyle,
  ConversationSummary,
  ModelOption,
  ResearchMode,
  ResearchTaskId,
  SourceType,
  WorkspaceSnapshot,
} from "@/lib/scholarverse/types";
import {
  getResearchTask,
  researchTaskOptions,
} from "@/lib/scholarverse/research-tools";

const modeLabels: Record<ResearchMode, string> = {
  graduate: "Graduate",
  phd: "PhD",
  undergraduate: "Undergraduate",
};

const modeDescriptions: Record<ResearchMode, string> = {
  graduate: "Comparative, theory-aware, and more compressed.",
  phd: "Method-heavy, synthesis-first, and gap-oriented.",
  undergraduate: "Clearer definitions and step-by-step explanation.",
};

function getModelPresentation(model: ModelOption | undefined) {
  if (!model) {
    return {
      description: "Choose a chat model",
      pickerLabel: "Model",
      title: "Model",
    };
  }

  if (model.shortLabel || model.description) {
    return {
      description: model.description ?? model.host,
      pickerLabel: model.shortLabel ?? model.label,
      title: model.label,
    };
  }

  if (model.value === "Qwen/Qwen2.5-32B-Instruct") {
    return {
      description: "Faster answers for everyday research help",
      pickerLabel: "Fast Model",
      title: "Fast Model",
    };
  }

  if (model.value === "meta-llama/Llama-3.1-70B-Instruct") {
    return {
      description: "Deeper reasoning and denser synthesis",
      pickerLabel: "Thinking Model",
      title: "Thinking Model",
    };
  }

  return {
    description: model.host,
    pickerLabel: model.shortLabel ?? model.label,
    title: model.label,
  };
}

type UploadState = {
  author: string;
  citationStyle: CitationStyle;
  file: File | null;
  sourceType: SourceType;
  title: string;
};

const defaultUploadState: UploadState = {
  author: "",
  citationStyle: "MLA",
  file: null,
  sourceType: "PDF",
  title: "",
};

function ConversationActions({
  conversation,
  isPending,
  onArchive,
  onDelete,
}: {
  conversation: ConversationSummary;
  isPending: boolean;
  onArchive: (conversation: ConversationSummary) => void;
  onDelete: (conversation: ConversationSummary) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const archiveLabel = conversation.archivedAt ? "Restore chat" : "Archive chat";

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (menuRef.current?.contains(event.target as Node)) {
        return;
      }

      setMenuOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  function toggleMenu(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen((current) => !current);
  }

  function handleArchiveClick(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(false);
    onArchive(conversation);
  }

  function handleDeleteClick(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(false);
    onDelete(conversation);
  }

  return (
    <div ref={menuRef}>
      <SidebarMenuAction
        aria-expanded={menuOpen}
        aria-label="Chat options"
        aria-haspopup="menu"
        className="right-0"
        disabled={isPending}
        onClick={toggleMenu}
        showOnHover
        title="Chat options"
      >
        {isPending ? (
          <LoaderCircleIcon className="animate-spin" />
        ) : (
          <MoreHorizontalIcon />
        )}
      </SidebarMenuAction>

      {menuOpen ? (
        <div
          role="menu"
          aria-label={`Actions for ${conversation.title}`}
          className="absolute right-0 top-10 z-30 w-40 rounded-2xl border border-border/80 bg-background/95 p-1.5 shadow-xl backdrop-blur"
        >
          <button
            type="button"
            role="menuitem"
            disabled={isPending}
            onClick={handleArchiveClick}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
          >
            {conversation.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            <span>{archiveLabel}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={isPending}
            onClick={handleDeleteClick}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Trash2Icon />
            <span>Delete chat</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ScholarWorkspace({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const router = useRouter();
  const [deskOpen, setDeskOpen] = useState(false);
  const [deskInitialTab, setDeskInitialTab] = useState<
    "annotations" | "exports" | "library" | "notes" | "tools"
  >("notes");
  const [deskSeedNonce, setDeskSeedNonce] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadState, setUploadState] = useState<UploadState>(defaultUploadState);
  const [isUploading, setIsUploading] = useState(false);
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);
  const [readerFocus, setReaderFocus] = useState<{
    documentId: string;
    pageEnd: number;
    pageStart: number;
    quote?: string;
    sourceTitle: string;
  } | null>(null);
  const [annotationSeed, setAnnotationSeed] = useState<{
    comment?: string;
    documentId?: string;
    pageNumber?: number | null;
    selectedText: string;
  } | null>(null);
  const [noteSeed, setNoteSeed] = useState<{
    comment?: string;
    documentId?: string;
    pageNumber?: number | null;
    selectedText: string;
  } | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [pendingMessageAction, setPendingMessageAction] = useState<string | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const {
    conversationId,
    error,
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
  } = useScholarChat(snapshot);
  const chatModels = snapshot.models.filter(
    (model) => model.purpose === "chat" && model.availability !== "unavailable",
  );
  const selectedChatModel = chatModels.find((model) => model.value === selectedModel);
  const selectedModelPresentation = getModelPresentation(selectedChatModel);
  const activeTask = getResearchTask(researchTask as ResearchTaskId);
  const activeConversations = snapshot.conversations.filter(
    (conversation) => !conversation.archivedAt,
  );
  const archivedConversations = snapshot.conversations.filter(
    (conversation) => Boolean(conversation.archivedAt),
  );

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [turns]);

  function handlePromptKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitQuestion();
    }
  }

  function handleNewChat() {
    resetConversation();
    router.push("/");
  }

  async function handleConversationArchive(conversation: ConversationSummary) {
    setPendingConversationId(conversation.id);

    try {
      const response = await fetch(`/api/conversations/${conversation.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: conversation.archivedAt ? "restore" : "archive",
        }),
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Conversation update failed.");
      }

      toast.success(
        conversation.archivedAt ? "Chat restored." : "Chat archived.",
      );
      router.refresh();
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error
          ? caughtError.message
          : "Conversation update failed.",
      );
    } finally {
      setPendingConversationId(null);
    }
  }

  function handleDeleteIntent(conversation: ConversationSummary) {
    setDeleteTarget(conversation);
  }

  async function confirmDeleteConversation() {
    if (!deleteTarget) {
      return;
    }

    setPendingConversationId(deleteTarget.id);

    try {
      const response = await fetch(`/api/conversations/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Conversation deletion failed.");
      }

      toast.success("Chat deleted.");

      if (snapshot.initialConversationId === deleteTarget.id) {
        resetConversation();
        router.push("/");
      }

      router.refresh();
      setDeleteTarget(null);
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error
          ? caughtError.message
          : "Conversation deletion failed.",
      );
    } finally {
      setPendingConversationId(null);
    }
  }

  async function handleUpload() {
    if (!uploadState.file) {
      toast.error("Choose a source file.");
      return;
    }

    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.set("author", uploadState.author);
      formData.set("citationStyle", uploadState.citationStyle);
      formData.set("file", uploadState.file);
      formData.set("sourceType", uploadState.sourceType);
      formData.set("title", uploadState.title || uploadState.file.name);

      const response = await fetch("/api/documents", {
        method: "POST",
        body: formData,
      });

      const result = (await response.json()) as {
        error?: string;
        mode?: string;
      };

      if (!response.ok) {
        throw new Error(result.error || "Upload failed.");
      }

      toast.success(
        result.mode === "demo"
          ? "Upload validated."
          : "Document queued for indexing.",
      );
      setUploadOpen(false);
      setUploadState(defaultUploadState);
      router.refresh();
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error
          ? caughtError.message
          : "Upload could not be queued.",
      );
    } finally {
      setIsUploading(false);
    }
  }

  async function handleSignOut() {
    const response = await fetch("/api/auth/sign-out", {
      method: "POST",
    });

    if (!response.ok) {
      toast.error("ScholarVerse could not sign out.");
      return;
    }

    router.refresh();
  }

  function openReader(options: {
    documentId: string;
    pageEnd: number;
    pageStart: number;
    quote?: string;
    sourceTitle: string;
  }) {
    setReaderFocus(options);
    setReaderOpen(true);
  }

  function openAnnotationSeed(options: {
    documentId: string;
    pageNumber?: number | null;
    selectedText: string;
  }) {
    setDeskSeedNonce((current) => current + 1);
    setDeskInitialTab("annotations");
    setAnnotationSeed({
      comment: "",
      documentId: options.documentId,
      pageNumber: options.pageNumber ?? null,
      selectedText: options.selectedText,
    });
    setDeskOpen(true);
  }

  function openNoteSeed(options: {
    documentId: string;
    pageNumber?: number | null;
    selectedText: string;
  }) {
    setDeskSeedNonce((current) => current + 1);
    setDeskInitialTab("notes");
    setNoteSeed({
      comment: "",
      documentId: options.documentId,
      pageNumber: options.pageNumber ?? null,
      selectedText: options.selectedText,
    });
    setDeskOpen(true);
  }

  function openDeskSection(tab: "annotations" | "exports" | "library" | "notes" | "tools") {
    setDeskInitialTab(tab);
    setDeskSeedNonce((current) => current + 1);
    setAnnotationSeed(null);
    setNoteSeed(null);
    setDeskOpen(true);
  }

  async function handleCopyTurn(turn: {
    citations: Array<{
      locator: string;
      sourceTitle: string;
    }>;
    content: string;
    id: string;
  }) {
    const sourceLines = turn.citations.length
      ? [
          "",
          "Sources:",
          ...turn.citations.map(
            (citation) => `- ${citation.sourceTitle} (${citation.locator})`,
          ),
        ]
      : [];

    try {
      await navigator.clipboard.writeText(
        [turn.content.trim(), ...sourceLines].join("\n").trim(),
      );
      setCopiedTurnId(turn.id);
      toast.success("Answer copied.");
      window.setTimeout(() => {
        setCopiedTurnId((current) => (current === turn.id ? null : current));
      }, 1800);
    } catch {
      toast.error("ScholarVerse could not copy this answer.");
    }
  }

  async function handleReportMessage(messageId: string) {
    const finding = window.prompt(
      "Describe the problem with this answer. ScholarVerse will send it to the admin review queue.",
    );

    if (!finding?.trim()) {
      return;
    }

    setPendingMessageAction(messageId);

    try {
      const response = await fetch("/api/reports", {
        body: JSON.stringify({
          finding,
          messageId,
          severity: "warning",
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Report submission failed.");
      }

      router.refresh();
      toast.success("Answer sent to the hallucination review queue.");
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error ? caughtError.message : "Report submission failed.",
      );
    } finally {
      setPendingMessageAction(null);
    }
  }

  function renderCitationCard(
    citation: (typeof turns)[number]["citations"][number],
    index: number,
    compact = false,
  ) {
    return (
      <div
        key={citation.id}
        className={cn(
          "section-card rounded-[1.25rem] shadow-none",
          compact ? "px-4 py-3" : "px-4 py-4",
        )}
      >
        <div className="flex items-start gap-3">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
            {index + 1}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[0.96rem] font-medium leading-6 text-foreground">
              {citation.sourceTitle}
            </div>
            <div className="citation-face mt-1 text-[0.7rem] uppercase tracking-[0.18em] text-muted-foreground">
              {citation.author}
              {citation.year ? ` · ${citation.year}` : ""}
              {" · "}
              {citation.locator}
            </div>
          </div>
        </div>
        {citation.relevanceNote ? (
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            {citation.relevanceNote}
          </p>
        ) : null}
        <blockquote className="mt-3 border-l-2 border-border/70 pl-3 font-[family:var(--font-citation)] text-[0.96rem] leading-7 italic text-muted-foreground">
          {citation.quote}
        </blockquote>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full sm:w-auto"
            onClick={() =>
              openReader({
                documentId: citation.documentId,
                pageEnd: citation.pageEnd,
                pageStart: citation.pageStart,
                quote: citation.quote,
                sourceTitle: citation.sourceTitle,
              })
            }
          >
            Preview
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full sm:w-auto"
            onClick={() =>
              openAnnotationSeed({
                documentId: citation.documentId,
                pageNumber: citation.pageStart,
                selectedText: citation.quote,
              })
            }
          >
            Annotate
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full sm:w-auto"
            onClick={() =>
              openNoteSeed({
                documentId: citation.documentId,
                pageNumber: citation.pageStart,
                selectedText: citation.quote,
              })
            }
          >
            Quote
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas" variant="inset" className="border-r border-sidebar-border/80 bg-sidebar/96">
        <SidebarHeader className="gap-4 border-b border-sidebar-border/75 px-3.5 py-4 sm:px-4">
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <BrandLockup variant="sidebar" className="min-w-0 flex-1" />
              <SidebarTrigger className="hidden shrink-0 md:inline-flex" />
            </div>
            <div className="flex flex-wrap items-center gap-2 px-0.5">
              {snapshot.canManageCorpus ? (
                <Badge variant="outline" className="rounded-full px-2.5 text-[10px] tracking-[0.12em]">
                  Admin
                </Badge>
              ) : null}
            </div>
            <p className="max-w-[15.5rem] px-0.5 text-[11px] leading-5 text-muted-foreground">
              Citation-backed research across a shared academic corpus.
            </p>
          </div>

          <div className="space-y-2">
            <Button onClick={handleNewChat} className="h-10 w-full justify-start rounded-2xl px-4">
              <PlusIcon data-icon="inline-start" />
              New research
            </Button>
            <Button
              variant="outline"
              onClick={() => openDeskSection("library")}
              className="h-10 w-full justify-start rounded-2xl px-4"
            >
              <BookOpenTextIcon data-icon="inline-start" />
              Research library
            </Button>
            {snapshot.canManageCorpus ? (
              <Button
                variant="outline"
                onClick={() => setUploadOpen(true)}
                className="h-10 w-full justify-start rounded-2xl px-4"
              >
                <UploadIcon data-icon="inline-start" />
                Uploads
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => openDeskSection("annotations")}
              className="h-10 w-full justify-start rounded-2xl px-4"
            >
              <FilePenLineIcon data-icon="inline-start" />
              Annotations
            </Button>
            <Button
              variant="outline"
              onClick={() => openDeskSection("notes")}
              className="h-10 w-full justify-start rounded-2xl px-4"
            >
              <NotebookPenIcon data-icon="inline-start" />
              Notes
            </Button>
            {snapshot.canManageCorpus ? (
              <Button
                variant="outline"
                onClick={() => router.push("/admin")}
                className="h-10 w-full justify-start rounded-2xl px-4"
              >
                <ShieldCheckIcon data-icon="inline-start" />
                Admin
              </Button>
            ) : null}
          </div>
        </SidebarHeader>

        <SidebarContent className="px-2.5 py-3.5">
          <SidebarGroup>
            <SidebarGroupLabel className="px-2.5 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              Recent conversations
            </SidebarGroupLabel>
            <SidebarGroupContent>
              {snapshot.conversations.length === 0 ? (
                <div className="px-2 py-4 text-sm text-muted-foreground">
                  No chats yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {activeConversations.length ? (
                    <SidebarMenu>
                      {activeConversations.map((conversation) => (
                        <SidebarMenuItem key={conversation.id}>
                        <SidebarMenuButton
                            isActive={snapshot.initialConversationId === conversation.id}
                            onClick={() =>
                              router.push(`/?conversation=${conversation.id}`)
                            }
                            size="lg"
                            tooltip={conversation.title}
                            className="min-h-[3rem] rounded-[1rem] px-3 py-2"
                          >
                            <MessageSquareTextIcon />
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="truncate text-[0.84rem] font-medium">
                                {conversation.title}
                              </span>
                              <span className="truncate text-[11px] text-muted-foreground">
                                {formatDistanceToNow(new Date(conversation.updatedAt), {
                                  addSuffix: true,
                                })}
                              </span>
                            </span>
                          </SidebarMenuButton>
                          <ConversationActions
                            conversation={conversation}
                            isPending={pendingConversationId === conversation.id}
                            onArchive={handleConversationArchive}
                            onDelete={handleDeleteIntent}
                          />
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  ) : (
                    <div className="px-2 text-sm text-muted-foreground">
                      No active chats.
                    </div>
                  )}

                  {archivedConversations.length ? (
                    <div className="space-y-2">
                      <div className="px-2 text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                        Archived
                      </div>
                      <SidebarMenu>
                        {archivedConversations.map((conversation) => (
                          <SidebarMenuItem key={conversation.id}>
                            <SidebarMenuButton
                              isActive={snapshot.initialConversationId === conversation.id}
                              onClick={() =>
                                router.push(`/?conversation=${conversation.id}`)
                              }
                              size="lg"
                              tooltip={conversation.title}
                              className="min-h-[3rem] rounded-[1rem] px-3 py-2"
                            >
                              <ArchiveIcon />
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate text-[0.84rem] font-medium">
                                  {conversation.title}
                                </span>
                                <span className="truncate text-[11px] text-muted-foreground">
                                  Archived{" "}
                                  {formatDistanceToNow(new Date(conversation.updatedAt), {
                                    addSuffix: true,
                                  })}
                                </span>
                              </span>
                            </SidebarMenuButton>
                            <ConversationActions
                              conversation={conversation}
                              isPending={pendingConversationId === conversation.id}
                              onArchive={handleConversationArchive}
                              onDelete={handleDeleteIntent}
                            />
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    </div>
                  ) : null}
                </div>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
          <div className="mt-auto px-1 pt-4">
            <Button
              variant="ghost"
              onClick={() => void handleSignOut()}
              className="h-10 w-full justify-start rounded-2xl px-4"
            >
              <LogOutIcon data-icon="inline-start" />
              Sign out
            </Button>
          </div>
        </SidebarContent>
      </Sidebar>

      <SidebarInset className="flex min-h-svh flex-col bg-background">
        <header className="border-b border-border/70 bg-background/92 backdrop-blur-xl">
          <div className="mx-auto flex w-full max-w-[68.75rem] items-center gap-2.5 px-3 py-3 sm:gap-3 sm:px-5 lg:px-6">
            <SidebarTrigger className="md:hidden" />
            <div className="mr-auto min-w-0">
              <BrandLockup variant="header" className="inline-flex" />
            </div>

            {chatModels.length > 1 ? (
              <Select
                value={selectedModel}
                onValueChange={(value) => {
                  if (value) {
                    setSelectedModel(value);
                  }
                }}
              >
                <SelectTrigger className="h-9 w-[8.75rem] rounded-full px-3 sm:w-40">
                  <span className="flex min-w-0 flex-1 truncate text-left text-sm">
                    {selectedModelPresentation.pickerLabel}
                  </span>
                </SelectTrigger>
                <SelectContent className="w-72">
                  <SelectGroup>
                    <SelectLabel>Model</SelectLabel>
                    {chatModels.map((model) => {
                      const presentation = getModelPresentation(model);

                      return (
                        <SelectItem key={model.value} value={model.value}>
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5 whitespace-normal py-1">
                            <span className="font-medium leading-none">
                              {presentation.title}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {presentation.description}
                            </span>
                          </div>
                        </SelectItem>
                      );
                    })}
                  </SelectGroup>
                </SelectContent>
              </Select>
            ) : selectedChatModel ? (
              <Badge variant="outline" className="hidden rounded-full px-3 sm:inline-flex">
                {selectedModelPresentation.pickerLabel}
              </Badge>
            ) : null}

            <ThemeToggle />
          </div>
        </header>

        <div className="flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="mx-auto flex w-full max-w-[68.75rem] flex-col gap-5 px-3 py-5 sm:gap-7 sm:px-5 sm:py-7 lg:px-6">
              {turns.length === 0 ? (
                <section className="app-shell grid gap-5 rounded-[1.75rem] p-5 sm:rounded-[2rem] sm:p-7 xl:grid-cols-[minmax(0,1fr)_19rem]">
                  <div className="space-y-4">
                    <div className="label-muted">Research workspace</div>
                    <div className="max-w-2xl space-y-3">
                      <h1 className="font-[family:var(--font-heading)] text-[1.95rem] leading-[1.04] tracking-[-0.04em] text-foreground sm:text-[2.45rem] xl:text-[2.8rem]">
                        Ask from evidence, not instinct.
                      </h1>
                      <p className="max-w-xl text-[0.94rem] leading-7 text-muted-foreground sm:text-[0.98rem] sm:leading-8">
                        ScholarVerse is built for close reading, literature comparison, theory tracing, and citation-backed academic drafting across a shared corpus.
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="section-card rounded-[1.35rem] px-4 py-4 shadow-none">
                        <div className="label-muted">Comparative reading</div>
                        <p className="mt-2 text-sm leading-6 text-muted-foreground">
                          Contrast authors, frameworks, and debates without leaving the workspace.
                        </p>
                      </div>
                      <div className="section-card rounded-[1.35rem] px-4 py-4 shadow-none">
                        <div className="label-muted">Evidence traceability</div>
                        <p className="mt-2 text-sm leading-6 text-muted-foreground">
                          Inspect quotations, pages, and source context before writing.
                        </p>
                      </div>
                      <div className="section-card rounded-[1.35rem] px-4 py-4 shadow-none">
                        <div className="label-muted">Research output</div>
                        <p className="mt-2 text-sm leading-6 text-muted-foreground">
                          Keep notes, annotations, exports, and workflows connected.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="subtle-panel hidden rounded-[1.6rem] px-5 py-5 xl:block">
                    <div className="label-muted">Suggested first moves</div>
                    <div className="mt-4 space-y-3">
                      {[
                        "Compare two authors or books in the indexed corpus.",
                        "Ask for a grounded explanation with direct quotations.",
                        "Open the research library before uploading or annotating.",
                      ].map((item) => (
                        <div
                          key={item}
                          className="rounded-[1rem] border border-border/70 bg-background/45 px-4 py-3 text-sm leading-7 text-muted-foreground"
                        >
                          {item}
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              ) : null}

              {turns.map((turn) => (
                <motion.article
                  key={turn.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className={cn(
                    "flex",
                    turn.role === "user" ? "justify-end" : "justify-start",
                  )}
                >
                  {turn.role === "user" ? (
                    <div className="max-w-[min(100%,44rem)] rounded-[1.6rem] bg-primary px-4 py-3.5 text-primary-foreground shadow-[0_24px_64px_-42px_rgba(18,20,24,0.72)] sm:rounded-[1.9rem] sm:px-6 sm:py-4">
                      <ResearchRichText
                        content={turn.content}
                        className="text-primary-foreground [&_blockquote]:border-primary-foreground/20 [&_blockquote]:bg-primary-foreground/10 [&_code]:bg-primary-foreground/10"
                      />
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "grid w-full gap-4",
                        turn.citations.length
                          ? "xl:grid-cols-[minmax(0,42rem)_minmax(18rem,21rem)] xl:items-start"
                          : "max-w-[42rem]",
                      )}
                    >
                      <div className="app-shell rounded-[1.6rem] px-4 py-4 sm:rounded-[1.8rem] sm:px-6 sm:py-5">
                        <div className="mb-4 flex items-center justify-between gap-3">
                          <div>
                            <div className="label-muted text-[0.66rem] tracking-[0.22em]">
                              Research answer
                            </div>
                            <div className="mt-1 text-sm text-muted-foreground">
                              {activeTask.label}
                            </div>
                          </div>
                          {turn.grounding?.status ? (
                            <Badge variant="outline" className="rounded-full px-3">
                              {turn.grounding.status}
                            </Badge>
                          ) : null}
                        </div>

                        <ResearchRichText content={turn.content} className="text-foreground" />

                        <div className="mt-6 flex flex-wrap justify-end gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void handleCopyTurn({
                                citations: turn.citations,
                                content: turn.content,
                                id: turn.id,
                              })
                            }
                          >
                            {copiedTurnId === turn.id ? (
                              <CheckIcon data-icon="inline-start" />
                            ) : (
                              <CopyIcon data-icon="inline-start" />
                            )}
                            {copiedTurnId === turn.id ? "Copied" : "Copy text"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pendingMessageAction === turn.id}
                            onClick={() => void handleReportMessage(turn.id)}
                          >
                            {pendingMessageAction === turn.id ? (
                              <LoaderCircleIcon
                                data-icon="inline-start"
                                className="animate-spin"
                              />
                            ) : (
                              <FlagIcon data-icon="inline-start" />
                            )}
                            Report issue
                          </Button>
                        </div>
                      </div>

                      {turn.citations.length ? (
                          <aside className="space-y-3 xl:sticky xl:top-6">
                          <div className="section-card rounded-[1.4rem] px-4 py-4 shadow-none">
                            <div className="label-muted">Evidence</div>
                            <p className="mt-2 text-sm leading-7 text-muted-foreground">
                              Source selections, quotations, and relevant pages supporting this answer.
                            </p>
                          </div>
                          {turn.citations.slice(0, 3).map((citation, index) =>
                            renderCitationCard(citation, index, true),
                          )}
                          {turn.citations.length > 3 ? (
                            <details className="section-card rounded-[1.35rem] px-4 py-3">
                              <summary className="cursor-pointer text-sm font-medium text-foreground">
                                Show {turn.citations.length - 3} more source
                                {turn.citations.length - 3 === 1 ? "" : "s"}
                              </summary>
                              <div className="mt-3 space-y-3">
                                {turn.citations.slice(3).map((citation, index) =>
                                  renderCitationCard(citation, index + 3, true),
                                )}
                              </div>
                            </details>
                          ) : null}
                        </aside>
                      ) : null}
                    </div>
                  )}
                </motion.article>
              ))}
              <div ref={bottomAnchorRef} />
            </div>
          </ScrollArea>
        </div>

        <div className="border-t bg-background/94 backdrop-blur-xl">
          <div className="mx-auto flex w-full max-w-[68.75rem] flex-col gap-3 px-3 py-3 sm:px-5 sm:py-4 lg:px-6">
            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            <div className="app-shell rounded-[1.55rem] p-3 sm:rounded-[1.7rem] sm:p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2 px-1">
                <Badge variant="outline" className="rounded-full px-3">
                  Shared corpus
                </Badge>
                <Badge variant="outline" className="rounded-full px-3">
                  Citation-backed
                </Badge>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {activeTask.label}
                </span>
              </div>
              <Textarea
                placeholder={activeTask.placeholder}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                className="min-h-24 max-h-[180px] resize-none rounded-[1.2rem] border-0 bg-transparent px-3.5 py-3 text-[0.94rem] leading-7 shadow-none focus-visible:border-0 focus-visible:ring-0 sm:min-h-28 sm:rounded-[1.35rem] sm:px-5 sm:text-[0.98rem] dark:bg-transparent"
                onKeyDown={handlePromptKeyDown}
              />

              <div className="mt-3 flex flex-col gap-3 soft-divider px-1 pt-3 md:flex-row md:items-end md:justify-between">
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                  <div className="flex flex-col gap-2 md:flex-row md:flex-wrap">
                    <Select
                      value={mode}
                      onValueChange={(value) => setMode(value as ResearchMode)}
                    >
                      <SelectTrigger className="h-10 w-full rounded-full bg-background/70 px-4 md:w-44">
                        <SelectValue placeholder="Academic level" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectLabel>Academic level</SelectLabel>
                          {(["undergraduate", "graduate", "phd"] as ResearchMode[]).map(
                            (value) => (
                              <SelectItem key={value} value={value}>
                                {modeLabels[value]}
                              </SelectItem>
                            ),
                          )}
                        </SelectGroup>
                      </SelectContent>
                    </Select>

                    <Select
                      value={researchTask}
                      onValueChange={(value) => setResearchTask(value as ResearchTaskId)}
                    >
                      <SelectTrigger className="h-10 w-full rounded-full bg-background/70 px-4 md:min-w-[18rem] md:flex-1">
                        <SelectValue placeholder="Research workflow" />
                      </SelectTrigger>
                      <SelectContent className="sm:w-80">
                        <SelectGroup>
                          <SelectLabel>Research workflow</SelectLabel>
                          {researchTaskOptions.map((tool) => (
                            <SelectItem key={tool.id} value={tool.id}>
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-1">
                                <span className="font-medium leading-none">
                                  {tool.label}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {tool.description}
                                </span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>

                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 w-full rounded-full px-4 md:w-auto"
                      onClick={() => openDeskSection("tools")}
                    >
                      <BookOpenTextIcon data-icon="inline-start" />
                      Research desk
                    </Button>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="truncate">{modeDescriptions[mode]}</span>
                    <span className="hidden sm:inline">•</span>
                    <span className="truncate">{selectedModelPresentation.description}</span>
                  </div>
                </div>

                <div className="flex justify-end md:self-end">
                  <Button
                    size="icon"
                    className="size-11 rounded-full shadow-[0_18px_48px_-26px_rgba(18,20,24,0.7)]"
                    onClick={() => void submitQuestion()}
                    disabled={status === "streaming" || !prompt.trim()}
                  >
                    {status === "streaming" ? (
                      <LoaderCircleIcon
                        data-icon="inline-start"
                        className="animate-spin"
                      />
                    ) : (
                      <ArrowUpIcon data-icon="inline-start" />
                    )}
                    <span className="sr-only">Send</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </SidebarInset>

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload to corpus</DialogTitle>
            <DialogDescription>
              Add a document to the global ScholarVerse corpus.
            </DialogDescription>
          </DialogHeader>

          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="source-title">Title</FieldLabel>
              <FieldContent>
                <Input
                  id="source-title"
                  value={uploadState.title}
                  onChange={(event) =>
                    setUploadState((current) => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                />
              </FieldContent>
            </Field>

            <Field orientation="responsive">
              <FieldLabel htmlFor="source-author">Author</FieldLabel>
              <FieldContent>
                <Input
                  id="source-author"
                  value={uploadState.author}
                  onChange={(event) =>
                    setUploadState((current) => ({
                      ...current,
                      author: event.target.value,
                    }))
                  }
                />
              </FieldContent>
            </Field>

            <Field orientation="responsive">
              <FieldLabel htmlFor="source-type">Type</FieldLabel>
              <FieldContent>
                <Select
                  value={uploadState.sourceType}
                  onValueChange={(value) =>
                    setUploadState((current) => ({
                      ...current,
                      sourceType: value as SourceType,
                    }))
                  }
                >
                  <SelectTrigger id="source-type">
                    <SelectValue placeholder="Source type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Formats</SelectLabel>
                      {(["PDF", "DOCX", "EPUB", "TXT"] as SourceType[]).map(
                        (type) => (
                          <SelectItem key={type} value={type}>
                            {type}
                          </SelectItem>
                        ),
                      )}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </FieldContent>
            </Field>

            <Field orientation="responsive">
              <FieldLabel htmlFor="citation-style">Citation</FieldLabel>
              <FieldContent>
                <Select
                  value={uploadState.citationStyle}
                  onValueChange={(value) =>
                    setUploadState((current) => ({
                      ...current,
                      citationStyle: value as CitationStyle,
                    }))
                  }
                >
                  <SelectTrigger id="citation-style">
                    <SelectValue placeholder="Citation style" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>Styles</SelectLabel>
                      {(["MLA", "APA", "Chicago"] as CitationStyle[]).map(
                        (style) => (
                          <SelectItem key={style} value={style}>
                            {style}
                          </SelectItem>
                        ),
                      )}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </FieldContent>
            </Field>

            <Field>
              <FieldLabel htmlFor="source-file">File</FieldLabel>
              <FieldContent>
                <Input
                  id="source-file"
                  type="file"
                  accept=".pdf,.docx,.epub,.txt,application/pdf,application/epub+zip,text/plain"
                  onChange={(event) =>
                    setUploadState((current) => ({
                      ...current,
                      file: event.target.files?.[0] ?? null,
                    }))
                  }
                />
              </FieldContent>
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleUpload()} disabled={isUploading}>
              {isUploading ? (
                <LoaderCircleIcon
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : (
                <UploadIcon data-icon="inline-start" />
              )}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete chat</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? `Delete "${deleteTarget.title}" permanently? This also removes its saved messages and citations.`
                : "Delete this chat permanently?"}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmDeleteConversation()}
              disabled={pendingConversationId === deleteTarget?.id}
            >
              {pendingConversationId === deleteTarget?.id ? (
                <LoaderCircleIcon
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : (
                <Trash2Icon data-icon="inline-start" />
              )}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SourceReaderSheet
        focus={readerFocus}
        open={readerOpen}
        onOpenChange={setReaderOpen}
      />

      <ResearchDeskSheet
        key={`research-desk-${deskSeedNonce}`}
        annotations={snapshot.annotations}
        conversationId={conversationId}
        documents={snapshot.documents}
        initialTab={deskInitialTab}
        noteSeed={noteSeed}
        notes={snapshot.notes}
        open={deskOpen}
        onOpenChange={(open) => {
          setDeskOpen(open);

          if (!open) {
            setAnnotationSeed(null);
            setNoteSeed(null);
          }
        }}
        onOpenDocument={openReader}
        onRefresh={() => router.refresh()}
        onSelectTask={setResearchTask}
        onSelectedDocumentIdsChange={setSelectedDocumentIds}
        onUseTemplate={(template) => {
          if (!template) {
            return;
          }

          setPrompt(template);
          setDeskOpen(false);
        }}
        researchTask={researchTask}
        selectedDocumentIds={selectedDocumentIds}
        seedAnnotation={annotationSeed}
        turns={turns}
      />
    </SidebarProvider>
  );
}
