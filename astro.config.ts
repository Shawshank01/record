import { defineConfig } from "astro/config";
import { unified } from "@astrojs/markdown-remark";
import tailwindcss from "@tailwindcss/vite";
import { remarkAlert } from "remark-github-blockquote-alert";
import remarkJxlHint from "./remark-jxl-hint.ts";

export default defineConfig({
  site: "https://michifumi.de",

  markdown: {
    processor: unified({
      remarkPlugins: [remarkAlert, remarkJxlHint],
    }),
  },

  vite: {
    plugins: [tailwindcss()],
    build: {
      // Keep executable scripts external so the CSP can block inline scripts.
      assetsInlineLimit: (filePath) => filePath.endsWith(".js") ? false : undefined,
    },
  },
});
