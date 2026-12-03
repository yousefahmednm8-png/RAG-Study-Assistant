import Link from "next/link";
import { ArrowLeftIcon, BookOpenIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <div className="reading-desk flex min-h-dvh items-center justify-center bg-background px-4 py-16">
      <Empty className="max-w-lg rounded-2xl border border-border/80 bg-card/70 px-6 py-10">
        <EmptyHeader>
          <EmptyMedia className="size-12 rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <BookOpenIcon className="size-5" aria-hidden="true" />
          </EmptyMedia>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            404
          </p>
          <EmptyTitle className="font-serif text-2xl tracking-tight">
            This page isn’t on the desk
          </EmptyTitle>
          <EmptyDescription className="max-w-sm text-sm leading-relaxed">
            The page may have moved, or the link might be mistyped. Head back to
            your study session.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "default" }),
              "h-11 gap-2 rounded-lg px-4",
            )}
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to chat
          </Link>
        </EmptyContent>
      </Empty>
    </div>
  );
}
