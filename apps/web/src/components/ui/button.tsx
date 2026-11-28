import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "@/utils/cn"

const buttonVariants = cva(
  // LumiGlass: pill geometry, bold label, spring press feedback.
  "inline-flex touch-manipulation items-center justify-center gap-2 whitespace-nowrap rounded-pill text-sm font-semibold transition-[color,background-color,border-color,box-shadow,transform,filter,scale] duration-base ease-spring motion-safe:active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_8px_20px_-8px_hsl(var(--primary)/0.7),inset_0_1px_0_rgb(255_255_255/0.3)] hover:brightness-110 hover:shadow-[0_12px_24px_-8px_hsl(var(--primary)/0.75),inset_0_1px_0_rgb(255_255_255/0.3)]",
        discussion:
          "forum-discussion-button shadow-sm focus-visible:ring-2 focus-visible:ring-[var(--discussion-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_8px_20px_-8px_hsl(var(--destructive)/0.7),inset_0_1px_0_rgb(255_255_255/0.25)] hover:brightness-110",
        outline:
          "border border-[hsl(var(--glass-border))] bg-[hsl(var(--glass-bg-strong))] shadow-[0_2px_8px_-2px_rgb(15_23_42/0.12),inset_0_1px_0_hsl(var(--glass-highlight))] backdrop-blur-md hover:bg-accent hover:text-accent-foreground dark:border-white/10",
        secondary:
          "bg-secondary/80 text-secondary-foreground backdrop-blur-md hover:bg-secondary",
        glass:
          "glass-strong text-foreground hover:brightness-[1.03]",
        ghost: "hover:bg-foreground/[0.06] hover:text-foreground dark:hover:bg-white/[0.08]",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 px-4 py-2 sm:h-9",
        sm: "h-10 px-3.5 text-xs sm:h-8",
        lg: "h-12 px-8 text-[0.9375rem] sm:h-11",
        icon: "h-11 w-11 rounded-full sm:h-9 sm:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** Variants that get the liquid light (rim + specular) and the squash-on-press. */
const LIQUID_VARIANTS = new Set(["default", "destructive", "outline", "glass", undefined, null]);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
  loadingText?: React.ReactNode
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, loadingText, disabled, children, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot
          className={cn(buttonVariants({ variant, size, className }), LIQUID_VARIANTS.has(variant) && "lumi-liquid-press")}
          data-liquid={LIQUID_VARIANTS.has(variant) ? "" : undefined}
          ref={ref}
          aria-busy={loading || undefined}
          {...props}
        >
          {children}
        </Slot>
      )
    }

    return (
      <button
        className={cn(buttonVariants({ variant, size, className }), LIQUID_VARIANTS.has(variant) && "lumi-liquid-press")}
        data-liquid={LIQUID_VARIANTS.has(variant) ? "" : undefined}
        ref={ref}
        disabled={Boolean(disabled || loading)}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading ? (
          loadingText ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span>{loadingText}</span>
            </>
          ) : (
            <span className="inline-grid items-center justify-items-center">
              <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-2 invisible" aria-hidden="true">
                {children}
              </span>
              <span className="col-start-1 row-start-1 inline-flex items-center justify-center">
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              </span>
            </span>
          )
        ) : (
          children
        )}
      </button>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
