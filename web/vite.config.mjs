import { defineConfig } from "vite";
import { copyFileSync } from "node:fs";
const backend = "http://127.0.0.1:" + (process.env.PORT || 8012);
export default defineConfig({
  server: {
    proxy: Object.fromEntries(
      ["/api", "/health", "/docs", "/openapi.json", "/swagger-ui"].map((p) => [
        p,
        backend,
      ]),
    ),
  },
  plugins: [
    {
      name: "offline-api-docs",
      writeBundle() {
        copyFileSync(
          "node_modules/@fontsource-variable/source-serif-4/LICENSE",
          "dist/source-serif-4-license.txt",
        );
        for (const name of [
          "swagger-ui-bundle.js",
          "swagger-ui.css",
          "swagger-ui-bundle.js.LICENSE.txt",
          "LICENSE",
          "NOTICE",
        ]) {
          copyFileSync("node_modules/swagger-ui-dist/" + name, "dist/" + name);
        }
      },
    },
  ],
});
