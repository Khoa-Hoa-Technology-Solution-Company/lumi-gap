import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";


export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const next = theme === "dark" ? "light" : "dark";
  const label = `Switch to ${next} mode`;

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className="shrink-0 rounded-full text-foreground/70 hover:text-foreground"
      onClick={() => setTheme(next)}
    >
      {theme === "dark" ? (
        <>
          <Sun className="h-5 w-5" /> 
        </>
      ) : (
        <>
          <Moon className="h-5 w-5" />
        </>
      )}
    </Button>
  );
}
