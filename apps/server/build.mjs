import { rm } from "node:fs/promises";
import { build } from "esbuild";

await rm("dist", { recursive: true, force: true });

await build({
  entryPoints: ["src/index.js"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: true,
  logLevel: "info",
  plugins: [
    {
      name: "preservar-dependencias-do-workspace",
      setup(context) {
        context.onResolve({ filter: /^[^./]/ }, (args) => {
          return { path: args.path, external: true };
        });
      },
    },
  ],
});
