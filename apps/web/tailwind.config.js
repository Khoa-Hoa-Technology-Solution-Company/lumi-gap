/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  // Category presentation builds these semantic hooks from API category slugs.
  safelist: ["software-engineering", "artificial-intelligence", "data-science", "cybersecurity", "information-systems", "research-methodology", "general-research"]
    .flatMap((tone) => ["icon", "accent", "marker"].map((part) => `forum-category-${part}--${tone}`)),
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
      },
      fontFamily: {
        sans: ["var(--app-font)"],
      },
      // LumiGlass: softer, larger corners everywhere (iOS 26 style).
      borderRadius: {
        sm: "calc(var(--radius) - 6px)",
        md: "calc(var(--radius) - 4px)",
        lg: "var(--radius)",
        xl: "1.25rem",
        "2xl": "var(--radius-lg)",
        "3xl": "var(--radius-xl)",
        pill: "var(--radius-pill)",
      },
      boxShadow: {
        glass: "var(--shadow-glass)",
        float: "var(--shadow-float)",
      },
      transitionTimingFunction: {
        spring: "var(--ease-spring)",
        "out-soft": "var(--ease-out-soft)",
      },
      transitionDuration: {
        fast: "180ms",
        base: "300ms",
        slow: "450ms",
        page: "620ms",
      },
      keyframes: {
        "glass-rise": {
          from: { opacity: "0", transform: "translateY(18px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        // Centred dialogs keep their -50% translate inside the keyframes.
        "dialog-in": {
          from: { opacity: "0", transform: "translate(-50%, -46%) perspective(1200px) rotateX(10deg) scale(0.92)" },
          to: { opacity: "1", transform: "translate(-50%, -50%) perspective(1200px) rotateX(0) scale(1)" },
        },
        "dialog-out": {
          from: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" },
          to: { opacity: "0", transform: "translate(-50%, -48%) scale(0.95)" },
        },
        "glass-pop": {
          from: { opacity: "0", transform: "scale(0.92) translateY(8px)" },
          to: { opacity: "1", transform: "scale(1) translateY(0)" },
        },
      },
      animation: {
        "glass-rise": "glass-rise 640ms var(--ease-spring) both",
        "glass-pop": "glass-pop 450ms var(--ease-spring) both",
        "dialog-in": "dialog-in 520ms var(--ease-spring) both",
        "dialog-out": "dialog-out 200ms var(--ease-out-soft) both",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    require("@tailwindcss/typography"),
    // Glass material utilities: `glass`, `glass-strong`, `glass-overlay`, `glass-content`, `glass-press`.
    // `glass-overlay` is for anything that floats OVER reading content (menus, popovers, sheets,
    // dialogs): it is nearly opaque so text underneath never bleeds through, even inside another
    // backdrop root (a blurred header), where a nested backdrop-filter cannot blur the page.
    require("tailwindcss/plugin")(({ addComponents }) => {
      const material = (bg) => ({
        position: "relative",
        backgroundColor: `hsl(${bg})`,
        border: "1px solid hsl(var(--glass-border))",
        boxShadow: "var(--shadow-glass), inset 0 1px 0 hsl(var(--glass-highlight)), inset 0 -1px 0 hsl(var(--glass-edge))",
        "@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))": {
          WebkitBackdropFilter: "blur(var(--glass-blur)) saturate(var(--glass-saturate))",
          backdropFilter: "blur(var(--glass-blur)) saturate(var(--glass-saturate))",
        },
        // Without backdrop-filter (or when the user asks for less transparency) fall back to a solid surface.
        "@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))": {
          backgroundColor: "hsl(var(--card))",
        },
        "@media (prefers-reduced-transparency: reduce)": {
          backgroundColor: "hsl(var(--card))",
          WebkitBackdropFilter: "none",
          backdropFilter: "none",
        },
      });
      addComponents({
        ".glass": material("var(--glass-bg)"),
        ".glass-strong": material("var(--glass-bg-strong)"),
        ".glass-overlay": material("var(--overlay-bg)"),
        ".glass-content": {
          backgroundColor: "hsl(var(--content-bg))",
          border: "1px solid hsl(var(--glass-border))",
          boxShadow: "var(--shadow-glass)",
          "@media (prefers-reduced-transparency: reduce)": { backgroundColor: "hsl(var(--card))" },
        },
        ".glass-press": {
          transition: "transform var(--dur-base) var(--ease-spring), box-shadow var(--dur-base) var(--ease-spring)",
          "&:active:not(:disabled)": { transform: "scale(0.96)" },
          "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:active:not(:disabled)": { transform: "none" } },
        },
      });
    }),
  ],
};
