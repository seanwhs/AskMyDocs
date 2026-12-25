/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#1A2B40", navy: "#162235", teal: "#1B6B7A", cyan: "#37DCF2", surface: "#F4F8FC",
      },
      fontFamily: { sans: ["system-ui", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"], mono: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"] },
    },
  },
  plugins: [],
};
