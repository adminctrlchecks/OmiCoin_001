import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig(({ mode }) => {
  // Make server-only settings from .env (for example SUPABASE_SERVICE_ROLE_KEY) visible to
  // server code through process.env while developing. Real environment variables win.
  for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }

  return {
    server: { host: "127.0.0.1", port: 3000, strictPort: true },
    resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-query"] },
    plugins: [
      // Order matters: tanstackStart before viteReact.
      // Redirect the bundled server entry to src/server.ts (our SSR error wrapper).
      tanstackStart({ server: { entry: "server" } }),
      viteReact(),
      tailwindcss(),
      tsConfigPaths(),
      nitro(),
    ],
  };
});
