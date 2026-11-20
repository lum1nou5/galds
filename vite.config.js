import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // In development the API comes from the Galds server (`npm start`, port 5174).
  server: { proxy: { "/api": "http://127.0.0.1:5174" } },
});
