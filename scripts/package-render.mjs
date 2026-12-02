import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findProject, repositoryRoot, run } from "./project-layout.mjs";

const { appDir, serverDir } = findProject();
const staging = mkdtempSync(path.join(tmpdir(), "gulocord-package-"));
const appTarget = path.join(staging, "salas-chat");
const outputDir = path.join(repositoryRoot, "public", "downloads");
const output = path.join(outputDir, "Gulocord_Arena.zip");

const copy = (source, destination) => {
  mkdirSync(path.dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
};

try {
  // Site: exatamente os arquivos visíveis em salas-chat/ no print.
  for (const file of ["index.html", "vite.config.ts", "tsconfig.json", "package.json", "package-lock.json"]) {
    if (!existsSync(path.join(appDir, file))) throw new Error(`Arquivo do site ausente: ${file}`);
    copy(path.join(appDir, file), path.join(appTarget, file));
  }
  copy(path.join(appDir, "src"), path.join(appTarget, "src"));

  // Backend.
  for (const file of ["index.js", "db.js", "auth.js", "package.json", "package-lock.json", ".env.example"]) {
    if (!existsSync(path.join(serverDir, file))) throw new Error(`Arquivo do servidor ausente: ${file}`);
    copy(path.join(serverDir, file), path.join(appTarget, "server", file));
  }

  // Pastas/arquivos da raiz mostrados no print.
  copy(path.join(repositoryRoot, ".gitignore"), path.join(staging, ".gitignore"));
  copy(path.join(repositoryRoot, ".node-version"), path.join(staging, ".node-version"));
  copy(path.join(repositoryRoot, ".node-version"), path.join(appTarget, ".node-version"));
  copy(path.join(repositoryRoot, ".github", "workflows", "build.yml"), path.join(staging, ".github", "workflows", "build.yml"));
  mkdirSync(path.join(staging, "android"), { recursive: true });
  writeFileSync(path.join(staging, "android", ".gitkeep"), "");

  writeFileSync(path.join(appTarget, ".env.example"), [
    "# Site e API no mesmo servico: deixe vazio.",
    "# Somente para API separada, informe a URL publica dela.",
    "VITE_SERVER_URL=",
    "",
  ].join("\n"));

  writeFileSync(path.join(appTarget, "README.md"), [
    "# GuloCord - aplicativo",
    "",
    "Esta pasta contem o site em src/ e o backend em server/.",
    "Os comandos de publicacao ficam no package.json da raiz.",
    "Nao mova src/ ou server/ para fora de salas-chat/.",
    "",
  ].join("\n"));

  // Raiz: sem dependencias e sem pasta scripts. Os comandos usam npm --prefix.
  writeFileSync(path.join(staging, "package.json"), JSON.stringify({
    name: "gulocord-main",
    version: "1.0.0",
    private: true,
    description: "GuloCord - site e servidor em salas-chat",
    scripts: {
      "render:build": "npm --prefix salas-chat ci && npm --prefix salas-chat/server ci --omit=dev && npm --prefix salas-chat run build",
      build: "npm run render:build",
      start: "cd salas-chat/server && node index.js",
      dev: "npm --prefix salas-chat run dev"
    },
    engines: { node: "^20.19.0 || >=22.12.0" }
  }, null, 2) + "\n");

  writeFileSync(path.join(staging, "render.yaml"), [
    "# Um Web Service serve site, API e WebSockets na mesma URL.",
    "services:",
    "  - type: web",
    "    name: gulocord-arena",
    "    runtime: node",
    "    plan: free",
    "    buildCommand: npm run render:build",
    "    startCommand: npm start",
    "    healthCheckPath: /api/health",
    "    envVars:",
    "      - key: NODE_VERSION",
    "        value: \"22.16.0\"",
    "      - key: DATABASE_URL",
    "        sync: false",
    "      - key: ADMIN_PASSWORD",
    "        sync: false",
    "      - key: TURN_URL",
    "        sync: false",
    "      - key: TURN_USERNAME",
    "        sync: false",
    "      - key: TURN_CREDENTIAL",
    "        sync: false",
    "",
  ].join("\n"));

  mkdirSync(outputDir, { recursive: true });
  rmSync(output, { force: true });
  run("python3", ["-c", [
    "import pathlib, sys, zipfile",
    "root = pathlib.Path(sys.argv[1])",
    "with zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as archive:",
    "    for file in sorted(root.rglob('*')):",
    "        if not file.is_file(): continue",
    "        rel = file.relative_to(root)",
    "        if any(p in ('node_modules', 'dist', '.git', '__pycache__') for p in rel.parts): continue",
    "        if file.name.startswith('.env') and file.name != '.env.example': continue",
    "        archive.write(file, rel.as_posix())",
  ].join("\n"), staging, output], repositoryRoot);
  console.log(`[package] ZIP pronto: ${output}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
