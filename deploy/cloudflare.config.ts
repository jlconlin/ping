import { defineConfig } from "cf/config";

// Static files only: no server code, storage, secrets or paid features.
export default defineConfig({
  worker: {
    name: "ping",
    compatibilityDate: "2026-12-23",
    domains: ["ping.conlin.io"],
    workersDev: false,
    previewUrls: false,
  },
});
