import { defineConfig } from "@playwright/test";

// The windows run in a plain browser with a stand-in for the Rust process
// (src/dev/mockBackend.ts). The browser is the installed Chrome, the same engine as the
// Microsoft Edge WebView2 that runs Blue Bit on Windows.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: [["list"]],
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:1421",
    channel: process.env.PW_CHANNEL ?? "chrome",
    viewport: { width: 1160, height: 780 },
  },
  webServer: {
    command: "npx vite --port 1421 --strictPort",
    url: "http://localhost:1421/panel.html",
    reuseExistingServer: !process.env.CI,
  },
});
