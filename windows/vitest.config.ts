import { defineConfig } from "vitest/config";

// Day arithmetic must not depend on the computer's time zone. Running the tests in a zone
// with daylight saving changes (and setting it here, before workers start) catches slips
// on every platform, including the Windows build machine.
process.env.TZ = "Europe/Paris";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
  },
});
