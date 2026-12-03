"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckIcon,
  ClockIcon,
  FileTextIcon,
  LoaderCircleIcon,
  Settings2Icon,
  ShieldCheckIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";

import { PreferencesControls } from "@/components/preferences-controls";
import { usePrefs } from "@/components/preferences-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { deleteDocument, listDocuments, uploadDocument } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { DocumentOut, DocumentStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_MB = 100;
const ACCEPTED = [".pdf", ".txt"];

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatusBadge({ status }: { status: DocumentStatus }) {
  const { lang } = usePrefs();

  const meta =
    status === "ready"
      ? {
          label: t(lang, "ready"),
          icon: CheckIcon,
          className: "border-success/30 bg-success/10 text-success",
          spin: false,
        }
      : status === "processing"
        ? {
            label: t(lang, "processing"),
            icon: LoaderCircleIcon,
            className: "border-warning/30 bg-warning/10 text-warning",
            spin: true,
          }
        : {
            label: t(lang, "failed"),
            icon: AlertTriangleIcon,
            className: "border-destructive/30 bg-destructive/10 text-destructive",
            spin: false,
          };

  const Icon = meta.icon;

  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 gap-1 px-2 text-[11px] font-medium",
        meta.className,
      )}
    >
      <Icon
        className={cn("size-3", meta.spin && "animate-spin")}
        aria-hidden="true"
      />
      {meta.label}
    </Badge>
  );
}

function DeleteDocument({
  doc,
  onDelete,
}: {
  doc: DocumentOut;
  onDelete: (doc: DocumentOut) => void;
}) {
  const { lang } = usePrefs();

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`${t(lang, "delete")}: ${doc.filename}`}
            className="size-11 text-muted-foreground/70 hover:text-destructive sm:size-8"
          />
        }
      >
        <Trash2Icon aria-hidden="true" />
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(lang, "deleteDocTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(lang, "deleteDocBody")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="truncate rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs font-medium" dir="auto">
          {doc.filename}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(lang, "cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => onDelete(doc)}
          >
            {t(lang, "delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function DocumentsPage() {
  const { lang } = usePrefs();
  const tr = useCallback(
    (key: Parameters<typeof t>[1]) => t(lang, key),
    [lang],
  );

  const [docs, setDocs] = useState<DocumentOut[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments());
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load documents",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // Poll while anything is still being indexed.
  useEffect(() => {
    if (!docs.some((doc) => doc.status === "processing")) return;
    const timer = setInterval(() => {
      void refresh();
    }, 2500);
    return () => clearInterval(timer);
  }, [docs, refresh]);

  const handleUpload = useCallback(
    async (file: File) => {
      const name = file.name.toLowerCase();
      if (!ACCEPTED.some((extension) => name.endsWith(extension))) {
        setError(t(lang, "onlyPdfTxt"));
        return;
      }
      if (file.size > MAX_MB * 1024 * 1024) {
        setError(
          t(lang, "tooLarge").replace("{mb}", String(MAX_MB)),
        );
        return;
      }

      setUploading(`${file.name} · ${formatSize(file.size)}`);
      setError(null);
      try {
        await uploadDocument(file);
        await refresh();
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : t(lang, "uploadFailed"),
        );
      } finally {
        setUploading(null);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [lang, refresh, t],
  );

  const handleDelete = useCallback(
    async (doc: DocumentOut) => {
      try {
        await deleteDocument(doc.id);
        setDocs((current) => current.filter((item) => item.id !== doc.id));
        setError(null);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : t(lang, "deleteFailed"),
        );
      }
    },
    [lang, t],
  );

  const ready = docs.filter((doc) => doc.status === "ready").length;
  const processing = docs.filter((doc) => doc.status === "processing").length;

  const stats: { label: string; value: number; icon: typeof FileTextIcon }[] = [
    { label: tr("totalDocs"), value: docs.length, icon: FileTextIcon },
    { label: tr("readyToSearch"), value: ready, icon: ShieldCheckIcon },
    { label: tr("processing"), value: processing, icon: ClockIcon },
  ];

  return (
    <div className="reading-desk flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-20 border-b border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center gap-2 px-3 sm:px-6">
          <Link
            href="/"
            aria-label={tr("backToChat")}
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-lg" }),
              "size-11 shrink-0 text-muted-foreground hover:text-foreground",
            )}
          >
            <ArrowLeftIcon aria-hidden="true" />
          </Link>

          <div className="flex-1" />

          <PreferencesControls />

          <Link
            href="/settings"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "h-11 gap-2 rounded-lg border-border/70 bg-card/60 px-3 shadow-none",
            )}
          >
            <Settings2Icon className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{tr("settings")}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-7 sm:px-6 sm:pt-9">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl tracking-tight sm:text-4xl">
              {tr("library")}
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
              {tr("libraryHint")}
            </p>
          </div>
          <Badge
            variant="outline"
            className="h-7 gap-1.5 rounded-lg border-border/70 bg-card/60 px-2.5 text-[11px] font-medium text-muted-foreground"
          >
            <FileTextIcon className="size-3 text-primary" aria-hidden="true" />
            {docs.length} {tr("documents")}
          </Badge>
        </div>

        <section className="mt-6 grid grid-cols-3 gap-2.5 sm:gap-3">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card
                key={stat.label}
                className="gap-1 py-4 shadow-none sm:py-5"
              >
                <CardContent className="px-3 sm:px-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
                      {stat.value}
                    </p>
                    <Icon
                      className="size-4 text-primary/60"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 truncate text-[11px] text-muted-foreground sm:text-xs">
                    {stat.label}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </section>

        <section className="mt-5">
          <label
            htmlFor="document-upload"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) void handleUpload(file);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors focus-within:ring-3 focus-within:ring-ring/40 sm:py-11",
              dragging
                ? "border-primary/60 bg-primary/8"
                : "border-border bg-card/50 hover:border-primary/35 hover:bg-card",
            )}
          >
            <input
              id="document-upload"
              ref={fileRef}
              type="file"
              accept=".pdf,.txt"
              disabled={uploading !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleUpload(file);
              }}
              className="sr-only"
            />
            <span
              className="grid size-12 place-items-center rounded-2xl border border-primary/20 bg-primary/10 text-primary"
              aria-hidden="true"
            >
              {uploading ? (
                <LoaderCircleIcon className="size-5 animate-spin" />
              ) : (
                <UploadIcon className="size-5" />
              )}
            </span>
            <span className="space-y-1" aria-live="polite">
              <span className="block text-sm font-semibold">
                {uploading ? tr("uploadingIndexing") : tr("dropHere")}
              </span>
              <span className="block text-xs text-muted-foreground">
                {uploading ?? tr("dropOrBrowse")}
              </span>
            </span>
          </label>
        </section>

        {error ? (
          <Alert variant="destructive" className="mt-4">
            <AlertTriangleIcon aria-hidden="true" />
            <AlertTitle>{tr("failed")}</AlertTitle>
            <AlertDescription>
              <p className="break-words text-foreground">{error}</p>
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => void refresh()}
                className="h-auto px-0 text-destructive underline underline-offset-2"
              >
                {tr("retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {loading || docs.length > 0 ? (
        <section className="mt-9">
          <h2 className="text-sm font-semibold tracking-tight">
            {tr("allDocuments")}
          </h2>

          {loading ? (
            <div className="mt-3 space-y-2">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-[76px] w-full rounded-xl" />
              ))}
            </div>
          ) : (
            <>
              <Card className="mt-3 hidden gap-0 overflow-hidden py-0 shadow-none md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="ps-5">{tr("fileName")}</TableHead>
                      <TableHead>{tr("status")}</TableHead>
                      <TableHead>{tr("pagesHeader")}</TableHead>
                      <TableHead>{tr("added")}</TableHead>
                      <TableHead className="pe-5 text-end">
                        {tr("actions")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {docs.map((doc) => (
                      <TableRow key={doc.id}>
                        <TableCell className="max-w-[22rem] ps-5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="grid size-8 shrink-0 place-items-center rounded-lg border border-border/70 bg-muted/40 text-muted-foreground"
                              aria-hidden="true"
                            >
                              <FileTextIcon className="size-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium" dir="auto">
                                {doc.filename}
                              </p>
                              {doc.error ? (
                                <p className="truncate text-[11px] text-destructive">
                                  {doc.error}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={doc.status} />
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {doc.page_count != null
                            ? t(lang, "pages").replace(
                                "{n}",
                                String(doc.page_count),
                              )
                            : tr("pagesPending")}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(doc.created_at).toLocaleString(lang, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </TableCell>
                        <TableCell className="pe-5 text-end">
                          <DeleteDocument doc={doc} onDelete={handleDelete} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>

              <ul className="mt-3 grid gap-2 md:hidden">
                {docs.map((doc) => (
                  <li key={doc.id}>
                    <Card className="gap-0 py-3.5 shadow-none">
                      <CardHeader className="flex items-start gap-3 px-3.5">
                        <span
                          className="grid size-9 shrink-0 place-items-center rounded-lg border border-border/70 bg-muted/40 text-muted-foreground"
                          aria-hidden="true"
                        >
                          <FileTextIcon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <CardTitle className="truncate text-[13px] font-medium" dir="auto">
                            {doc.filename}
                          </CardTitle>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {doc.page_count != null
                              ? t(lang, "pages").replace(
                                  "{n}",
                                  String(doc.page_count),
                                )
                              : tr("pagesPending")}
                            {" · "}
                            {new Date(doc.created_at).toLocaleDateString(
                              lang,
                              { dateStyle: "medium" },
                            )}
                          </p>
                        </div>
                        <DeleteDocument doc={doc} onDelete={handleDelete} />
                      </CardHeader>
                      <CardContent className="mt-2 flex items-center justify-between gap-2 px-3.5">
                        <StatusBadge status={doc.status} />
                        {doc.error ? (
                          <p className="truncate text-[11px] text-destructive">
                            {doc.error}
                          </p>
                        ) : null}
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        ) : null}
      </main>
    </div>
  );
}
