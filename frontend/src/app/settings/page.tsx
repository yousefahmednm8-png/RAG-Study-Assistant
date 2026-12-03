"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeftIcon,
  BookOpenIcon,
  CheckIcon,
  CircleDashedIcon,
  ExternalLinkIcon,
  FileTextIcon,
  KeyRoundIcon,
  LanguagesIcon,
  LoaderCircleIcon,
  MonitorIcon,
  MoonIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  ServerIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SunIcon,
  WrenchIcon,
} from "lucide-react";

import { PreferencesControls } from "@/components/preferences-controls";
import { usePrefs, type Theme } from "@/components/preferences-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/storage";
import { t, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type ConnState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "ok" }
  | { kind: "error"; message: string };

const themeOptions: {
  value: Theme;
  label: Parameters<typeof t>[1];
  icon: typeof SunIcon;
}[] = [
  { value: "light", label: "light", icon: SunIcon },
  { value: "dark", label: "dark", icon: MoonIcon },
  { value: "system", label: "system", icon: MonitorIcon },
];

const languageOptions: { value: Lang; label: string; short: string }[] = [
  { value: "en", label: "English", short: "EN" },
  { value: "ar", label: "العربية", short: "AR" },
];

const pipeline = [
  { title: "stepQuestion", desc: "stepQuestionDesc", icon: CircleDashedIcon },
  { title: "stepEmbed", desc: "stepEmbedDesc", icon: SparklesIcon },
  { title: "stepSearch", desc: "stepSearchDesc", icon: SearchIcon },
  { title: "stepRerank", desc: "stepRerankDesc", icon: WrenchIcon },
  { title: "stepAnswer", desc: "stepAnswerDesc", icon: FileTextIcon },
] as const;

export default function SettingsPage() {
  const { lang, theme, setTheme, setLang } = usePrefs();
  const tr = useCallback(
    (key: Parameters<typeof t>[1]) => t(lang, key),
    [lang],
  );

  const [apiUrl, setApiUrl] = useState(DEFAULT_SETTINGS.apiUrl);
  const [saved, setSaved] = useState(false);
  const [conn, setConn] = useState<ConnState>({ kind: "idle" });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setApiUrl(loadSettings().apiUrl);
  }, []);

  const save = useCallback(() => {
    saveSettings({ apiUrl: apiUrl.trim() || DEFAULT_SETTINGS.apiUrl });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  }, [apiUrl]);

  const check = useCallback(async () => {
    setConn({ kind: "checking" });
    try {
      const response = await fetch(
        `${(apiUrl || DEFAULT_SETTINGS.apiUrl).replace(/\/$/, "")}/health`,
        { headers: { Accept: "application/json" } },
      );
      if (!response.ok) {
        setConn({
          kind: "error",
          message: `${response.status} ${response.statusText}`.trim(),
        });
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      if (
        body &&
        typeof body === "object" &&
        "status" in body &&
        typeof (body as { status: unknown }).status === "string"
      ) {
        setConn({ kind: "ok" });
      } else {
        setConn({
          kind: "error",
          message: t(lang, "unexpectedResponse").replace(
            "{value}",
            JSON.stringify(body),
          ),
        });
      }
    } catch (cause) {
      setConn({
        kind: "error",
        message: cause instanceof Error ? cause.message : tr("backendUnreachable"),
      });
    }
  }, [apiUrl, lang, tr]);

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
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-7 sm:px-6 sm:pt-9">
        <div className="max-w-2xl">
          <h1 className="font-serif text-3xl tracking-tight sm:text-4xl">
            {tr("settings")}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {tr("settingsHint")}
          </p>
        </div>

        <div className="mt-7 grid items-start gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          <Card className="gap-0 py-0 shadow-none">
            <CardHeader className="border-b border-border/60 px-4 py-4 sm:px-5">
              <div className="flex items-start gap-3">
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"
                  aria-hidden="true"
                >
                  <ServerIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <CardTitle className="text-sm font-semibold tracking-tight">
                    {tr("backendConn")}
                  </CardTitle>
                  <CardDescription className="mt-0.5 text-xs leading-relaxed">
                    {tr("backendDesc")}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="px-4 py-4 sm:px-5 sm:py-5">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="api-url">{tr("apiUrl")}</FieldLabel>
                  <Input
                    id="api-url"
                    value={apiUrl}
                    onChange={(event) => {
                      setApiUrl(event.target.value);
                      setSaved(false);
                      setConn({ kind: "idle" });
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        save();
                      }
                    }}
                    spellCheck={false}
                    autoComplete="off"
                    inputMode="url"
                    placeholder={DEFAULT_SETTINGS.apiUrl}
                    className="h-11 font-mono text-[13px]"
                  />
                  <FieldDescription>{tr("apiUrlHint")}</FieldDescription>
                </Field>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="default"
                    onClick={save}
                    className="h-11 gap-2 rounded-lg px-3.5"
                  >
                    {saved ? (
                      <CheckIcon className="size-4" aria-hidden="true" />
                    ) : (
                      <SaveIcon className="size-4" aria-hidden="true" />
                    )}
                    {saved ? tr("save") : tr("saveBtn")}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void check()}
                    disabled={conn.kind === "checking"}
                    className="h-11 gap-2 rounded-lg border-border/70 px-3.5"
                  >
                    {conn.kind === "checking" ? (
                      <LoaderCircleIcon
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ShieldCheckIcon className="size-4" aria-hidden="true" />
                    )}
                    {tr("testConn")}
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setApiUrl(DEFAULT_SETTINGS.apiUrl);
                      saveSettings({ apiUrl: DEFAULT_SETTINGS.apiUrl });
                      setConn({ kind: "idle" });
                      setSaved(true);
                      window.setTimeout(() => setSaved(false), 1800);
                    }}
                    className="h-11 gap-2 rounded-lg px-3 text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcwIcon className="size-4" aria-hidden="true" />
                    {tr("reset")}
                  </Button>
                </div>
              </FieldGroup>

              <div
                className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2.5"
                aria-live="polite"
              >
                <span className="flex min-w-0 items-center gap-2 text-xs">
                  {conn.kind === "checking" ? (
                    <LoaderCircleIcon
                      className="size-3.5 shrink-0 animate-spin text-warning"
                      aria-hidden="true"
                    />
                  ) : conn.kind === "ok" ? (
                    <span
                      className="size-2 shrink-0 rounded-full bg-success"
                      aria-hidden="true"
                    />
                  ) : conn.kind === "error" ? (
                    <span
                      className="size-2 shrink-0 rounded-full bg-destructive"
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      className="size-2 shrink-0 rounded-full bg-muted-foreground/40"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={cn(
                      "min-w-0 break-words",
                      conn.kind === "error"
                        ? "text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {conn.kind === "checking"
                      ? tr("checking")
                      : conn.kind === "ok"
                        ? tr("healthy")
                        : conn.kind === "error"
                          ? conn.message
                          : tr("notChecked")}
                  </span>
                </span>

                <a
                  href={`${(apiUrl || DEFAULT_SETTINGS.apiUrl).replace(/\/$/, "")}/docs`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline sm:min-h-0"
                >
                  {tr("openApiDocs")}
                  <ExternalLinkIcon className="size-3" aria-hidden="true" />
                </a>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4">
            <Card className="gap-0 py-0 shadow-none">
              <CardHeader className="border-b border-border/60 px-4 py-4">
                <CardTitle className="text-sm font-semibold tracking-tight">
                  {tr("appearance")}
                </CardTitle>
                <CardDescription className="mt-0.5 text-xs leading-relaxed">
                  {tr("appearanceHint")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 px-4 py-4">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {tr("theme")}
                  </p>
                  <ToggleGroup
                    value={[theme]}
                    onValueChange={(value) => {
                      const next = value[0] as Theme | undefined;
                      if (next) setTheme(next);
                    }}
                    spacing={1}
                    className="w-full rounded-xl border border-border/70 bg-muted/30 p-1"
                    aria-label={tr("theme")}
                  >
                    {themeOptions.map((option) => {
                      const Icon = option.icon;
                      return (
                        <ToggleGroupItem
                          key={option.value}
                          value={option.value}
                          aria-label={tr(option.label)}
                          className="h-11 flex-1 gap-1.5 rounded-lg text-xs aria-pressed:bg-foreground/10 aria-pressed:text-foreground aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-border"
                        >
                          <Icon className="size-3.5" aria-hidden="true" />
                          {tr(option.label)}
                        </ToggleGroupItem>
                      );
                    })}
                  </ToggleGroup>
                </div>

                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <LanguagesIcon className="size-3.5" aria-hidden="true" />
                    {tr("language")}
                  </p>
                  <ToggleGroup
                    value={[lang]}
                    onValueChange={(value) => {
                      const next = value[0] as Lang | undefined;
                      if (next) setLang(next);
                    }}
                    spacing={1}
                    className="w-full rounded-xl border border-border/70 bg-muted/30 p-1"
                    aria-label={tr("language")}
                  >
                    {languageOptions.map((option) => (
                      <ToggleGroupItem
                        key={option.value}
                        value={option.value}
                        className="h-11 flex-1 gap-2 rounded-lg text-xs aria-pressed:bg-foreground/10 aria-pressed:text-foreground aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-border"
                      >
                        <span className="font-mono text-[10px] text-primary">
                          {option.short}
                        </span>
                        {option.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
              </CardContent>
            </Card>

            <Alert className="border-primary/25 bg-primary/5">
              <KeyRoundIcon className="text-primary" aria-hidden="true" />
              <AlertTitle>{tr("singleUser")}</AlertTitle>
              <AlertDescription className="text-xs leading-relaxed">
                {tr("singleUserBody")}
              </AlertDescription>
            </Alert>
          </div>

          <Card className="gap-0 py-0 shadow-none lg:col-span-2">
            <CardHeader className="border-b border-border/60 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-semibold tracking-tight">
                    {tr("retrievalPipeline")}
                  </CardTitle>
                  <CardDescription className="mt-0.5 text-xs">
                    {tr("pipelineDesc")}
                  </CardDescription>
                </div>
                <Badge
                  variant="outline"
                  className="h-6 gap-1.5 rounded-md border-primary/25 bg-primary/8 px-2 font-mono text-[10px] uppercase tracking-[0.12em] text-primary"
                >
                  <BookOpenIcon className="size-3" aria-hidden="true" />
                  RAG
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="px-4 py-4 sm:px-5 sm:py-5">
              <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5 xl:gap-3">
                {pipeline.map((step, index) => {
                  const Icon = step.icon;
                  return (
                    <li
                      key={step.title}
                      className="relative rounded-xl border border-border/70 bg-card/60 p-3.5"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="grid size-7 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-primary"
                          aria-hidden="true"
                        >
                          <Icon className="size-3.5" />
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                      </div>
                      <p className="mt-2.5 text-[13px] font-medium leading-tight">
                        {tr(step.title)}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        {tr(step.desc)}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
