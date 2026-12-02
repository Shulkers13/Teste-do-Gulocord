import { createRequire } from "node:module";
import path from "node:path";
import { findProject, run } from "./project-layout.mjs";

const { appDir, serverDir } = findProject();
const require = createRequire(path.join(appDir, "package.json"));
run(process.execPath, [require.resolve("typescript/bin/tsc"), "--noEmit", "-p", appDir], appDir);
for (const entry of ["index.js", "db.js", "auth.js"]) {
  run(process.execPath, ["--check", path.join(serverDir, entry)], serverDir);
}
console.log("[check] TypeScript e sintaxe do servidor: OK.");