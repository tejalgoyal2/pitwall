import { defineConfig } from "vitest/config";

// Plain Node tests for the shared strategy core (no Workers runtime needed).
export default defineConfig({ test: { include: ["test/**/*.test.ts"], testTimeout: 60000 } });
