/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#061326",
          900: "#0B1F3A",
          800: "#102A4C",
          700: "#1B3B66",
          600: "#284F82",
          100: "#E4EAF3",
          50: "#F2F5FA",
        },
        clinical: {
          900: "#1E3A8A",
          700: "#1D4ED8",
          600: "#2563EB",
          500: "#3B82F6",
          100: "#DBEAFE",
          50: "#EFF6FF",
        },
        brand: {
          950: "#022C22",
          900: "#064E3B",
          800: "#115E59",
          700: "#0F766E",
          600: "#0D9488",
          500: "#14B8A6",
          400: "#2DD4BF",
          200: "#99F6E4",
          100: "#CCFBF1",
          50: "#F0FDFA",
        },
        emeraldTrust: {
          700: "#047857",
          600: "#059669",
          500: "#10B981",
          100: "#D1FAE5",
          50: "#ECFDF5",
        },
        alert: {
          amber: "#D97706",
          "amber-bg": "#FEF3C7",
          "amber-ink": "#92400E",
          "amber-border": "#FCD34D",
          coral: "#E14D43",
          "coral-bg": "#FFF1F0",
          "coral-ink": "#9F1D1D",
          "coral-border": "#FECACA",
        },
        surface: {
          base: "var(--bg-canvas)",
          glass: "var(--bg-glass)",
          elevated: "var(--bg-surface)",
          canvas: "#F4F7FA",
          card: "#FFFFFF",
          subtle: "#F1F5F9",
          border: "#E2E8F0",
          "border-strong": "#CBD5E1",
        },
        ink: {
          primary: "var(--ink-primary)",
          secondary: "var(--ink-secondary)",
          muted: "var(--ink-muted)",
          subtle: "var(--ink-muted)",
          inverse: "var(--ink-inverse)",
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "Inter", "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "sans-serif"],
        display: ['"Plus Jakarta Sans"', "Inter", "sans-serif"],
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgba(11, 31, 58, 0.05)",
        card: "0 1px 2px rgba(11, 31, 58, 0.04), 0 4px 12px rgba(11, 31, 58, 0.03)",
        "card-hover": "0 4px 12px rgba(11, 31, 58, 0.07), 0 12px 24px rgba(11, 31, 58, 0.05)",
        elevated: "0 12px 32px rgba(11, 31, 58, 0.12)",
        "contact-sm":
          "0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 10px -2px rgba(11, 31, 58, 0.05)",
        "contact-md":
          "0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 20px -6px rgba(11, 31, 58, 0.08), 0 2px 6px -1px rgba(13, 148, 136, 0.05)",
        "contact-lg":
          "0 2px 4px rgba(15, 23, 42, 0.04), 0 16px 36px -10px rgba(11, 31, 58, 0.13), 0 6px 16px -6px rgba(13, 148, 136, 0.08)",
        glass:
          "0 1px 2px rgba(15, 23, 42, 0.04), 0 10px 26px -8px rgba(11, 31, 58, 0.10), inset 0 1px 0 0 rgba(255, 255, 255, 0.90)",
        "glass-scrolled":
          "0 2px 6px rgba(15, 23, 42, 0.05), 0 18px 40px -12px rgba(11, 31, 58, 0.16), 0 4px 12px -4px rgba(13, 148, 136, 0.08), inset 0 1px 0 0 rgba(255, 255, 255, 0.95)",
        tactile:
          "0 1px 2px rgba(11, 31, 58, 0.10), 0 6px 16px -4px rgba(13, 148, 136, 0.22), inset 0 1px 0 0 rgba(255, 255, 255, 0.28)",
      },
    },
  },
  plugins: [],
};
