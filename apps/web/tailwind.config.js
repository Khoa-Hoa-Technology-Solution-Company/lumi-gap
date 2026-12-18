/** @type {import('tailwindcss').Config} */

// LumiGap palette remap. Hard-coded Tailwind classes across the app
// (`slate-*`, `gray-*`, `indigo-*`, `violet-*`...) follow the new design without
// touching every file: neutrals become one cool gray scale, and every purple
// family resolves to the brand blue (the design uses no purple).
const coolGray = {
  50: "#f7f9fb",
  100: "#eef2f5",
  200: "#e6eaef",
  300: "#d5dbe2",
  400: "#a3adba",
  500: "#687384",
  600: "#4f5a69",
  700: "#3a4553",
  800: "#222b36",
  900: "#0f1720",
  950: "#0a0f16",
};
const brandBlue = {
  50: "#f2f6fd",
  100: "#eaf1fc",
  200: "#cfe0f7",
  300: "#a8c5f0",
  400: "#6f9ee6",
  500: "#4a82df",
  600: "#2f6bd8",
  700: "#2557b4",
  800: "#20478f",
  900: "#1d3c73",
  950: "#142647",
};
const token = (name) => `hsl(var(--${name}) / <alpha-value>)`;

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
        slate: coolGray,
        gray: coolGray,
        zinc: coolGray,
        neutral: coolGray,
        stone: coolGray,
        blue: brandBlue,
        indigo: brandBlue,
        violet: brandBlue,
        purple: brandBlue,
        fuchsia: brandBlue,
        page: token("page"),
        "surface-2": token("surface-2"),
        "surface-3": token("surface-3"),
        "border-strong": token("border-strong"),
        "foreground-2": token("foreground-2"),
        "primary-soft": token("primary-soft"),
        teal: { DEFAULT: token("teal"), soft: token("teal-soft") },
        apricot: { DEFAULT: token("apricot"), soft: token("apricot-soft") },
        sage: { DEFAULT: token("sage"), soft: token("sage-soft") },
        mark: token("mark"),
        compare: token("compare"),
        success: token("success"),
        warning: token("warning"),
        info: token("info"),
        verdict: {
          rising: token("verdict-rising"),
          saturated: token("verdict-saturated"),
          "past-peak": token("verdict-past-peak"),
          declining: token("verdict-declining"),
          stable: token("verdict-stable"),
          insufficient: token("verdict-insufficient"),
        },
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
        display: ["var(--display-font)"],
        mono: ["var(--mono-font)"],
      },
      // Controls 8px, cards 12px, large panels 14-18px, pills fully round.
      borderRadius: {
        sm: "6px",
        md: "8px",
        lg: "var(--radius)",
        xl: "12px",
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
        slow: "300ms",
        page: "220ms",
      },
      keyframes: {
        "glass-rise": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        // Centred dialogs keep their -50% translate inside the keyframes.
        "dialog-in": {
          from: { opacity: "0", transform: "translate(-50%, -48%) scale(0.98)" },
          to: { opacity: "1", transform: "translate(-50%, -50%)" },
        },
        "dialog-out": {
          from: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" },
          to: { opacity: "0", transform: "translate(-50%, -48%) scale(0.95)" },
        },
        "glass-pop": {
          from: { opacity: "0", transform: "scale(0.98) translateY(4px)" },
          to: { opacity: "1", transform: "scale(1) translateY(0)" },
        },
      },
      animation: {
        "glass-rise": "glass-rise 260ms var(--ease-out-soft) both",
        "glass-pop": "glass-pop 200ms var(--ease-out-soft) both",
        "dialog-in": "dialog-in 200ms var(--ease-out-soft) backwards",
        "dialog-out": "dialog-out 200ms var(--ease-out-soft) both",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    require("@tailwindcss/typography"),
    // Former glass utilities, kept as class names so existing markup keeps working:
    // `glass`, `glass-strong`, `glass-overlay`, `glass-content` are now flat surfaces
    // (white card, hairline border, faint shadow); `glass-press` is a plain transition.
    require("tailwindcss/plugin")(({ addComponents }) => {
      const surface = (bg, shadow = "var(--shadow-glass)") => ({
        position: "relative",
        backgroundColor: `hsl(${bg})`,
        border: "1px solid hsl(var(--glass-border))",
        boxShadow: shadow,
      });
      addComponents({
        ".glass": surface("var(--glass-bg)"),
        ".glass-strong": surface("var(--glass-bg-strong)"),
        ".glass-overlay": surface("var(--overlay-bg)", "var(--shadow-float)"),
        ".glass-content": surface("var(--content-bg)"),
        ".glass-press": {
          transition: "background-color var(--dur-fast) ease-out, border-color var(--dur-fast) ease-out, box-shadow var(--dur-fast) ease-out",
        },
      });
    }),
  ],
};
