"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ActivityIcon,
  ArrowLeftIcon,
  FileSearchIcon,
  LoaderCircleIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { BrandLockup } from "@/components/scholarverse/brand-lockup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { WorkspaceSnapshot } from "@/lib/scholarverse/types";

export function AdminDashboard({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const router = useRouter();
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  async function updateDocumentTrust(documentId: string, trustStatus: string) {
    setPendingAction(`doc-${documentId}`);

    try {
      const response = await fetch(`/api/admin/documents/${documentId}`, {
        body: JSON.stringify({ trustStatus }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "PATCH",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Trust-state update failed.");
      }

      router.refresh();
      toast.success("Document trust state updated.");
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error ? caughtError.message : "Trust-state update failed.",
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function reindexDocument(documentId: string) {
    setPendingAction(`reindex-${documentId}`);

    try {
      const response = await fetch(`/api/admin/documents/${documentId}/reindex`, {
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Reindex request failed.");
      }

      router.refresh();
      toast.success("Reindex job queued.");
    } catch (caughtError) {
      toast.error(
        caughtError instanceof Error ? caughtError.message : "Reindex request failed.",
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function updateReportStatus(reportId: string, resolutionStatus: string) {
    setPendingAction(`report-${reportId}`);

    try {
      const response = await fetch(`/api/admin/reports/${reportId}`, {
        body: JSON.stringify({ resolutionStatus }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "PATCH",
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(result.error || "Report update failed.");
      }

      router.refresh();
      toast.success("Report updated.");
    } catch (caughtError) {
      toast.error(caughtError instanceof Error ? caughtError.message : "Report update failed.");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <main className="min-h-screen px-4 py-6 md:px-6 lg:px-8">
      <div className="app-shell mx-auto flex max-w-7xl flex-col gap-6 rounded-[2rem] px-4 py-4 sm:px-5 sm:py-5">
        <div className="subtle-panel rounded-[1.75rem] px-6 py-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-2">
              <BrandLockup variant="header" className="inline-flex" />
              <p className="section-kicker">ScholarVerse admin</p>
              <h1 className="text-2xl leading-none text-foreground sm:text-3xl">
                Corpus governance and retrieval observability
              </h1>
              <p className="max-w-3xl text-sm text-muted-foreground">
                Inspect corpus health, watch ingestion throughput, and monitor citation fidelity before a response reaches researchers.
              </p>
            </div>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline" }), "rounded-full")}
            >
              <ArrowLeftIcon data-icon="inline-start" />
              Return to workspace
            </Link>
          </div>
        </div>

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {snapshot.adminMetrics.map((metric) => (
            <Card key={metric.id} className="section-card rounded-[1.5rem] border-none bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {metric.label}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="text-3xl font-semibold text-foreground">
                  {metric.value}
                </div>
                <Badge
                  variant={
                    metric.tone === "risk"
                      ? "destructive"
                      : metric.tone === "strong"
                        ? "default"
                        : "secondary"
                  }
                >
                  {metric.changeLabel}
                </Badge>
              </CardContent>
            </Card>
          ))}
        </section>

        <section className="grid gap-4 xl:grid-cols-[1.35fr_0.9fr]">
          <Card className="section-card rounded-[1.5rem] border-none bg-card/80 shadow-none">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <p className="section-kicker">Queue state</p>
                <CardTitle className="mt-2 text-2xl">Ingestion pipeline</CardTitle>
              </div>
              <FileSearchIcon className="text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="subtle-panel overflow-x-auto rounded-[1.25rem]">
                <Table className="min-w-[40rem]">
                <TableHeader>
                  <TableRow className="border-border/70">
                    <TableHead>Document</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>ETA</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {snapshot.ingestionJobs.map((job) => (
                    <TableRow key={job.id} className="border-border/60">
                      <TableCell className="font-medium">
                        {job.documentTitle}
                      </TableCell>
                      <TableCell>{job.stage}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            job.status === "processing"
                              ? "default"
                              : job.status === "queued"
                                ? "secondary"
                                : "destructive"
                          }
                        >
                          {job.status}
                        </Badge>
                      </TableCell>
                      <TableCell>{job.eta}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="section-card rounded-[1.5rem] border-none bg-card/80 shadow-none">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <p className="section-kicker">Reliability</p>
                <CardTitle className="mt-2 text-2xl">Control plane</CardTitle>
              </div>
              <ShieldCheckIcon className="text-muted-foreground" />
            </CardHeader>
            <CardContent className="space-y-4">
              {snapshot.runtimeConnections.map((connection) => (
                <div
                  key={connection.label}
                  className="subtle-panel rounded-[1.25rem] px-4 py-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="font-medium">{connection.label}</div>
                    <Badge variant={connection.active ? "default" : "outline"}>
                      {connection.active ? "active" : "pending"}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {connection.description}
                  </p>
                </div>
              ))}

              <div className="subtle-panel rounded-[1.25rem] px-4 py-3">
                <div className="flex items-center gap-2 font-medium">
                  <SparklesIcon className="size-4 text-muted-foreground" />
                  Hallucination logging
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  Route reviewer feedback into `hallucination_reports`, then sample failed runs back into retrieval evaluation.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
          <Card className="section-card rounded-[1.5rem] border-none bg-card/80 shadow-none">
            <CardHeader>
              <p className="section-kicker">Corpus governance</p>
              <CardTitle className="mt-2 text-2xl">Document review</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="subtle-panel overflow-x-auto rounded-[1.25rem]">
                <Table className="min-w-[44rem]">
                <TableHeader>
                  <TableRow className="border-border/70">
                    <TableHead>Source</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Trust</TableHead>
                    <TableHead>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {snapshot.documents.slice(0, 12).map((document) => (
                    <TableRow key={document.id} className="border-border/60">
                      <TableCell className="font-medium">
                        <div>{document.title}</div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {document.author}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{document.ingestionStatus}</Badge>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={document.trustState}
                          onValueChange={(value) => {
                            if (value) {
                              void updateDocumentTrust(document.id, value);
                            }
                          }}
                        >
                          <SelectTrigger className="w-36">
                            <SelectValue placeholder="Trust state" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectLabel>Trust state</SelectLabel>
                              <SelectItem value="draft">draft</SelectItem>
                              <SelectItem value="reviewing">reviewing</SelectItem>
                              <SelectItem value="verified">verified</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-full"
                          disabled={Boolean(pendingAction)}
                          onClick={() => void reindexDocument(document.id)}
                        >
                          {pendingAction === `reindex-${document.id}` ? (
                            <span className="inline-flex items-center gap-2">
                              <LoaderCircleIcon className="size-4 animate-spin" />
                              Reindexing
                            </span>
                          ) : (
                            "Reindex"
                          )}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="section-card rounded-[1.5rem] border-none bg-card/80 shadow-none">
            <CardHeader>
              <p className="section-kicker">Reliability review</p>
              <CardTitle className="mt-2 text-2xl">Hallucination queue</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="subtle-panel overflow-x-auto rounded-[1.25rem]">
                <Table className="min-w-[40rem]">
                <TableHeader>
                  <TableRow className="border-border/70">
                    <TableHead>Finding</TableHead>
                    <TableHead>Severity</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {snapshot.hallucinationReports.length ? (
                    snapshot.hallucinationReports.map((report) => (
                      <TableRow key={report.id} className="border-border/60">
                        <TableCell>
                          <div className="max-w-md text-sm">{report.finding}</div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {report.messagePreview}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              report.severity === "critical"
                                ? "destructive"
                                : report.severity === "major"
                                  ? "default"
                                  : "secondary"
                            }
                          >
                            {report.severity}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Select
                            value={report.resolutionStatus}
                            onValueChange={(value) => {
                              if (value) {
                                void updateReportStatus(report.id, value);
                              }
                            }}
                          >
                            <SelectTrigger className="w-36">
                              <SelectValue placeholder="Resolution" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectLabel>Resolution</SelectLabel>
                                <SelectItem value="open">open</SelectItem>
                                <SelectItem value="reviewing">reviewing</SelectItem>
                                <SelectItem value="resolved">resolved</SelectItem>
                                <SelectItem value="dismissed">dismissed</SelectItem>
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-sm text-muted-foreground">
                        No open reports yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </section>

        <Card className="section-card rounded-[1.5rem] border-none bg-card/80 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <p className="section-kicker">Recent activity</p>
              <CardTitle className="mt-2 text-2xl">Scholar operations feed</CardTitle>
            </div>
            <ActivityIcon className="text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-3">
            {snapshot.activityFeed.map((activity) => (
              <div
                key={activity}
                className="subtle-panel rounded-[1.25rem] px-4 py-3 text-sm text-muted-foreground"
              >
                {activity}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
