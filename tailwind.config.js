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
        surface: {
          canvas: "#F4F7FA",
          card: "#FFFFFF",
          subtle: "#EBF0F6",
          border: "#D8E1EC",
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
      },
    },
  },
  plugins: [],
};
