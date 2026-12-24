import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#070B16",
          900: "#0B1020",
          850: "#101729",
          800: "#141D31",
          750: "#1A253D",
          700: "#22304D",
        },
        periwinkle: {
          300: "#C5D0FF",
          400: "#B0C0FF",
          500: "#9CAFFF",
          600: "#7B93F5",
          700: "#5A73DC",
        },
        mint: {
          400: "#5EEAD4",
          500: "#34D399",
          600: "#10B981",
        },
        surface: "var(--surface)",
        "surface-elevated": "var(--surface-elevated)",
        "surface-muted": "var(--surface-muted)",
        canvas: "var(--canvas)",
        "ink-primary": "var(--ink-primary)",
        "ink-secondary": "var(--ink-secondary)",
        "ink-muted": "var(--ink-muted)",
        "line-subtle": "var(--line-subtle)",
        "line-strong": "var(--line-strong)",
        accent: "var(--accent)",
        "accent-hover": "var(--accent-hover)",
        "accent-ink": "var(--accent-ink)",
        live: "var(--live)",
        danger: "var(--danger)",
        warning: "var(--warning)",
      },
      fontFamily: {
        sans: [
          '"Noto Sans"',
          '"Noto Sans Devanagari"',
          '"Kohinoor Devanagari"',
          '"Devanagari Sangam MN"',
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
      },
      borderRadius: {
        card: "16px",
        control: "14px",
        sheet: "18px",
      },
      maxWidth: {
        ballot: "1180px",
      },
      boxShadow: {
        card: "0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -12px rgba(2,6,23,0.45)",
        "card-light":
          "0 1px 2px rgba(15,23,42,0.05), 0 8px 24px -16px rgba(15,23,42,0.14)",
        sheet: "0 24px 64px -16px rgba(2,6,23,0.65)",
      },
      keyframes: {
        "pulse-live": {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.45", transform: "scale(0.9)" },
        },
        "feed-in": {
          "0%": { opacity: "0", transform: "translateY(-8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "sheet-up": {
          "0%": { opacity: "0", transform: "translateY(20px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "modal-in": {
          "0%": { opacity: "0", transform: "scale(0.97)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
      },
      animation: {
        "pulse-live": "pulse-live 2.2s ease-in-out infinite",
        "feed-in": "feed-in 260ms cubic-bezier(0.22, 1, 0.36, 1)",
        "sheet-up": "sheet-up 240ms cubic-bezier(0.22, 1, 0.36, 1)",
        "modal-in": "modal-in 180ms cubic-bezier(0.22, 1, 0.36, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
