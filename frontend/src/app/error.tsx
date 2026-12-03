"use client";

import { AlertTriangleIcon, RotateCcwIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="reading-desk flex min-h-dvh items-center justify-center bg-background px-4 py-16">
      <Empty className="max-w-lg rounded-2xl border border-border/80 bg-card/70 px-6 py-10">
        <EmptyHeader>
          <EmptyMedia className="size-12 rounded-xl border border-destructive/25 bg-destructive/10 text-destructive">
            <AlertTriangleIcon className="size-5" aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle className="font-serif text-2xl tracking-tight">
            Something went wrong
          </EmptyTitle>
          <EmptyDescription className="max-w-sm text-sm leading-relaxed">
            The page hit an unexpected error. Your documents and conversations
            are safe.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {error.message ? (
            <p className="w-full truncate rounded-lg border border-border/70 bg-muted/40 px-3 py-2 font-mono text-[11px] text-muted-foreground">
              {error.message}
            </p>
          ) : null}
          <Button
            type="button"
            onClick={reset}
            className="h-11 gap-2 rounded-lg px-4"
          >
            <RotateCcwIcon className="size-4" aria-hidden="true" />
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
