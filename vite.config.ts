import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Em dev local, /api/offers é servido pelo `vercel dev` ou cai no seed.
      "/api": "http://localhost:3000",
    },
  },
});
