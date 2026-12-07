const esbuild = require("esbuild");

esbuild.buildSync({
  entryPoints: ["separation-entry.js"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  outfile: "separation.bundle.js",
  minify: true,
  legalComments: "none",
});

console.log("Built local audio-separation bundle.");
