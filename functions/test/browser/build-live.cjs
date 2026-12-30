"use strict";
const path = require("node:path");
const esbuild = require(path.join(__dirname, "runtime", "node_modules", "esbuild"));
const runtime = path.join(__dirname, "runtime");
esbuild.build({
  entryPoints: [path.join(__dirname, "live-client.js")],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  logLevel: "silent",
  plugins: [{
    name: "local-firebase",
    setup(build) {
      build.onResolve({ filter: /firebase\/firebase\.js$/ }, () =>
        ({ path: path.join(__dirname, "live-firebase.js") }));
      build.onResolve({ filter: /^https:\/\/www\.gstatic\.com\/firebasejs\// }, args => {
        const name = args.path.match(/firebase-(\w+)\.js$/)?.[1];
        return name ? build.resolve("firebase/" + name, {
          resolveDir: runtime, kind: args.kind, pluginData: { localResolved: true },
        }) : undefined;
      });
      build.onResolve({ filter: /^firebase\// }, args => {
        if (args.pluginData?.localResolved) return;
        return build.resolve(args.path, {
          resolveDir: runtime, kind: args.kind, pluginData: { localResolved: true },
        });
      });
    },
  }],
}).then(result => {
  console.log("LIVE BUNDLE OK", result.outputFiles[0].contents.length);
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
