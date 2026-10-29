import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [react(), cloudflare()],
  build: { chunkSizeWarningLimit: 900 },
  // the Worker reads race packs through its ASSETS binding as https://assets.local/…
  server: { allowedHosts: ["assets.local"] },
});
