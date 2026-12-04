import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["server/main.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "dist/server.js",
  packages: "external",
  sourcemap: true,
});
