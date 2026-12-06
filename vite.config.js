import { defineConfig } from "vite-plus";
import { prerender } from "./site.js";

export default defineConfig({
  plugins: [prerender()],
});
