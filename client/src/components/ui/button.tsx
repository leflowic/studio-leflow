import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"

// Button system (2026-12 design pass). Rectangular, 8px radius (6px at sm),
// three fixed heights 32/40/48, Satoshi 500/600, no shadows, no gradients,
// no scale on press - state is shown with color only, in ~150ms.
// Round buttons are reserved for audio transport controls: pass
// className="rounded-full" with an icon size there, nowhere else.
const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium select-none cursor-pointer",
    "transition-[background-color,border-color,color,opacity] duration-150 ease-out",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-45 aria-busy:cursor-progress",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  ].join(" "),
  {
    variants: {
      variant: {
        // primary: the one action per block
        default: "bg-primary text-primary-foreground font-semibold hover:bg-primary/90 active:bg-primary/80",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/75 active:bg-secondary/60",
        outline: "border border-border bg-transparent text-foreground hover:bg-muted hover:border-foreground/20 active:bg-muted/70",
        ghost: "bg-transparent text-foreground hover:bg-muted active:bg-muted/70",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80",
        link: "h-auto px-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-8 rounded-md px-3 text-[13px]",
        default: "h-10 px-4 text-sm",
        lg: "h-12 px-6 text-[15px]",
        icon: "h-10 w-10",
        "icon-sm": "h-8 w-8 rounded-md",
        "icon-lg": "h-12 w-12 [&_svg]:size-5",
      },
    },
    compoundVariants: [{ variant: "link", class: "h-auto px-0" }],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean
  /** Rolling label (owner, 2026-12-06): on hover/focus the label rolls up
   *  and this second text rolls in from below. Marketing CTAs only. */
  rollTo?: string
}

/** CSS in index.css (.roll-text). The second text is for sighted mouse users
 *  only, so screen readers get the label once. */
function RollText({ children, to }: { children: string; to: string }) {
  return (
    <span className="roll-text">
      <span>{children}</span>
      <span aria-hidden="true">{to}</span>
    </span>
  )
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, rollTo, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    if (asChild) {
      return (
        <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props}>
          {children}
        </Comp>
      )
    }
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }), rollTo && "btn-fill")}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
        {rollTo
          ? React.Children.map(children, c => (typeof c === "string" && c.trim() ? <RollText to={rollTo}>{c.trim()}</RollText> : c))
          : children}
      </Comp>
    )
  },
)
Button.displayName = "Button"

/** A label that rolls to a second one while `on` is true - for confirming an
 *  action in place ("Kopiraj link" -> "Kopirano"). Same motion as the CTA
 *  roll, driven by state instead of hover. Both sides may hold an icon. */
function RollLabel({ on, from, to }: { on: boolean; from: React.ReactNode; to: React.ReactNode }) {
  return (
    <span className="roll-text roll-state" data-on={on || undefined}>
      <span className="inline-flex items-center justify-center gap-2" aria-hidden={on || undefined}>{from}</span>
      <span className="inline-flex items-center justify-center gap-2" aria-hidden={!on || undefined}>{to}</span>
    </span>
  )
}

export { Button, buttonVariants, RollLabel }
