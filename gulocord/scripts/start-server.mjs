import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { findProject } from "./project-layout.mjs";

try {
  const { serverDir, distDir } = findProject();
  if (!existsSync(path.join(distDir, "index.html"))) {
    throw new Error("Site ainda nao compilado. Execute npm run render:build antes de npm start.");
  }
  const require = createRequire(path.join(serverDir, "package.json"));
  for (const dependency of ["express", "socket.io", "pg", "dotenv", "cors"]) {
    try {
      require.resolve(dependency);
    } catch {
      throw new Error(`Dependencia ${dependency} ausente. Execute npm run render:build na raiz.`);
    }
  }

  // dotenv and static assets must resolve relative to the application's server.
  process.chdir(serverDir);
  console.log(`[start] Servidor: ${serverDir}`);
  await import(pathToFileURL(path.join(serverDir, "index.js")).href);
} catch (error) {
  console.error(`[start] ${error.message}`);
  process.exitCode = 1;
}