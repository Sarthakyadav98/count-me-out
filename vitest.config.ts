import { defineConfig } from "vitest/config";

// Many tests run the whole pipeline on a small dataset, which can be slow on a busy laptop.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
