import { existsSync } from "node:fs";
import path from "node:path";
import { findProject, installDependencies, npm, readPackage } from "./project-layout.mjs";

try {
  const { appDir, serverDir, distDir } = findProject();
  const build = readPackage(appDir).scripts?.build;
  if (!build || build.includes("render-build.mjs")) {
    throw new Error("Falta o pacote do site em salas-chat/. Nao envie apenas o package.json da raiz.");
  }

  console.log(`[build] Site: ${appDir}`);
  installDependencies(appDir);
  console.log(`[build] Servidor: ${serverDir}`);
  installDependencies(serverDir, true);
  npm(["run", "build"], appDir);

  if (!existsSync(path.join(distDir, "index.html"))) {
    throw new Error("O build nao gerou o index.html do site.");
  }
  console.log(`[build] Pronto: ${path.join(distDir, "index.html")}`);
} catch (error) {
  console.error(`[build] ${error.message}`);
  process.exitCode = 1;
}