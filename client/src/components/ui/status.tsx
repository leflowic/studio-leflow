import type * as React from "react";
import { cn } from "@/lib/utils";

// Status design system (owner, 2026-12-06): the "level mark".
//
// No colored dots, no pulsing, no pill badges. A status is its label in plain
// text next to a small level meter - three bars of rising height, like the
// meter on a mixing desk. How many bars are lit says how far along the thing
// is, so the state reads without color too (color-blind safe), and the label
// always carries the meaning for screen readers.
//
//   draft / off       0 bars   neutral
//   pending / waiting 1 bar    amber
//   in progress/info  2 bars   oak (primary)
//   done / approved   3 bars   green
//   live              3 bars   oak, label in oak
//   rejected / error  3 bars   red, label in red
//
// Use <Status> for every status in the app (admin, dashboard, portal...).
// <LevelMark> alone is for places with no room for a label (it then needs
// an aria-label). <MarkerTick> is the positional marker on timelines, and
// <UnreadRail> replaces "unread" dots.

export type StatusTone = "neutral" | "pending" | "progress" | "positive" | "live" | "negative";

const TONE: Record<StatusTone, { level: 0 | 1 | 2 | 3; mark: string; text: string }> = {
  neutral: { level: 0, mark: "text-muted-foreground", text: "text-muted-foreground" },
  pending: { level: 1, mark: "text-amber-500", text: "text-foreground/85" },
  progress: { level: 2, mark: "text-primary", text: "text-foreground/85" },
  positive: { level: 3, mark: "text-emerald-500", text: "text-foreground/85" },
  live: { level: 3, mark: "text-primary", text: "text-primary" },
  negative: { level: 3, mark: "text-destructive", text: "text-destructive" },
};

export function LevelMark({ tone, className, label }: { tone: StatusTone; className?: string; label?: string }) {
  const { level, mark } = TONE[tone];
  const bars = [
    { x: 0, h: 4 },
    { x: 4, h: 7 },
    { x: 8, h: 10 },
  ];
  return (
    <svg
      viewBox="0 0 10 10"
      width="10"
      height="10"
      className={cn("shrink-0", mark, className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {bars.map((b, i) => (
        <rect
          key={i}
          x={b.x}
          y={10 - b.h}
          width="2"
          height={b.h}
          rx="0.5"
          fill="currentColor"
          opacity={i < level ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

export function Status({ tone, children, className, ...rest }: {
  tone: StatusTone;
  children: React.ReactNode;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLSpanElement>, "children">) {
  return (
    <span
      className={cn("inline-flex items-center gap-2 whitespace-nowrap text-xs font-medium leading-none", TONE[tone].text, className)}
      {...rest}
    >
      <LevelMark tone={tone} />
      {children}
    </span>
  );
}

/** Positional marker on a timeline (comments on a track): a short vertical
 *  tick instead of a dot. `tone` colors it, `active` makes it taller. */
export function MarkerTick({ className, active }: { className?: string; active?: boolean }) {
  return <span aria-hidden="true" className={cn("block w-[2px] rounded-[1px] bg-current", active ? "h-4" : "h-3", className)} />;
}

/** "Unread" marker: a 2px oak rail on the item's leading edge, not a dot. */
export function UnreadRail({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("absolute left-0 top-2 bottom-2 w-[2px] rounded-r-[1px] bg-primary", className)} />;
}
