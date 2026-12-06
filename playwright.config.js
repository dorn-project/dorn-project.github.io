import { defineConfig } from "@playwright/test";

const live = process.env.SITE_URL;
const baseURL = live || "http://127.0.0.1:4173/";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL },
  webServer: live ? undefined : {
    command: "npm run preview -- --host 127.0.0.1 --strictPort",
    url: baseURL,
  },
});
