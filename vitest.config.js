import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "apps/**/*.{test,spec}.{js,jsx}",
      "packages/**/*.{test,spec}.{js,jsx}",
      "scripts/**/*.{test,spec}.js",
    ],
    exclude: ["**/node_modules/**", "**/dist/**", "packages/database/src/generated/**"],
    testTimeout: 10_000,
  },
});
