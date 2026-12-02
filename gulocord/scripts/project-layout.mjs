import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

export const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

export function findProject(root = repositoryRoot) {
  // The release uses salas-chat/; the editor keeps src/App.tsx as its entry point.
  const appDir = [path.join(root, "salas-chat"), root].find((candidate) =>
    ["package.json", "index.html", "src/App.tsx", "server/package.json"].every((file) =>
      existsSync(path.join(candidate, file))
    )
  );
  if (!appDir) {
    throw new Error("Projeto incompleto. Envie a raiz do ZIP com salas-chat/src e salas-chat/server.");
  }
  return {
    appDir,
    serverDir: path.join(appDir, "server"),
    distDir: path.join(appDir, "dist"),
  };
}

export function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} falhou em ${cwd} (codigo ${result.status}).`);
  }
}

export function npm(args, cwd) {
  run(process.platform === "win32" ? "npm.cmd" : "npm", args, cwd);
}

export function installDependencies(cwd, production = false) {
  const command = existsSync(path.join(cwd, "package-lock.json")) ? "ci" : "install";
  npm([command, production ? "--omit=dev" : "--include=dev", "--no-audit", "--no-fund"], cwd);
}

export function readPackage(directory) {
  return JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
}