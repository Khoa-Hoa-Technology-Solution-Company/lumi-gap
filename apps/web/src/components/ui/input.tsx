import * as React from "react"

import { cn } from "@/utils/cn"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-11 w-full rounded-md border border-input bg-background/60 px-3.5 py-1 text-base font-medium shadow-[inset_0_1px_2px_rgb(15_23_42/0.04)] backdrop-blur-sm transition-[border-color,box-shadow,background-color] duration-base ease-spring file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:font-normal placeholder:text-muted-foreground hover:border-foreground/20 focus-visible:border-primary focus-visible:bg-background/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 md:text-sm",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }

// Code quality reviewed and formatted
