import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/utils/cn";

/**
 * LumiGlass surface. Use `glass` / `strong` for navigation chrome (bars,
 * floating panels, toolbars) and `content` for reading surfaces, which stay
 * near-opaque so long academic text remains legible.
 */
const glassSurfaceVariants = cva("text-foreground", {
  variants: {
    variant: {
      glass: "glass",
      strong: "glass-strong",
      content: "glass-content",
    },
    radius: {
      md: "rounded-lg",
      lg: "rounded-2xl",
      xl: "rounded-3xl",
      pill: "rounded-pill",
    },
    padding: {
      none: "",
      sm: "p-3",
      md: "p-5",
      lg: "p-6 sm:p-8",
    },
  },
  defaultVariants: {
    variant: "glass",
    radius: "lg",
    padding: "md",
  },
});

export interface GlassSurfaceProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof glassSurfaceVariants> {
  /** Render the styles onto the single child element instead of a `<div>`. */
  asChild?: boolean;
}

const GlassSurface = React.forwardRef<HTMLDivElement, GlassSurfaceProps>(
  ({ className, variant, radius, padding, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "div";
    return <Comp ref={ref} className={cn(glassSurfaceVariants({ variant, radius, padding }), className)} {...props} />;
  },
);
GlassSurface.displayName = "GlassSurface";

export { GlassSurface, glassSurfaceVariants };
