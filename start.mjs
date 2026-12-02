import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.dirname(fileURLToPath(import.meta.url));
const appDir = existsSync(path.join(root, "salas-chat", "src", "App.tsx"))
  ? path.join(root, "salas-chat")
  : root;
const serverDir = path.join(appDir, "server");
const distIndex = path.join(appDir, "dist", "index.html");
const serverRequire = createRequire(path.join(serverDir, "package.json"));

function serverDepsReady() {
  try {
    for (const name of ["express", "socket.io", "pg", "dotenv", "cors"]) serverRequire.resolve(name);
    return true;
  } catch {
    return false;
  }
}

function npm(args, cwd) {
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ${args.join(" ")} falhou (codigo ${result.status}).`);
}

if (!existsSync(distIndex) || !serverDepsReady()) {
  console.log("[start] dist ou dependencias ausentes; executando npm run build...");
  try {
    // Na estrutura final, o package.json da raiz encaminha o build para salas-chat/.
    // No checkout do editor, o package.json da raiz builda Vite diretamente.
    npm(["run", "build"], root);
    if (!serverDepsReady()) npm(["install", "--omit=dev", "--no-audit", "--no-fund"], serverDir);
  } catch (err) {
    console.error(`[start] Falha ao preparar build/dependencias: ${err.message}`);
    process.exit(1);
  }
}

if (!existsSync(distIndex) || !serverDepsReady()) {
  console.error("[start] dist/ ou dependencias do servidor continuam ausentes.");
  process.exit(1);
}

// dotenv/config and static paths are relative to salas-chat/server/.
process.chdir(serverDir);
console.log(`[start] GuloCord em ${serverDir}`);
await import(pathToFileURL(path.join(serverDir, "index.js")).href);