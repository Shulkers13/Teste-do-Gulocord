import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findProject, npm, repositoryRoot, run } from "./project-layout.mjs";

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
  for (const file of ["index.html", "vite.config.ts", "tsconfig.json", "package.json", "package-lock.json"]) {
    if (!existsSync(path.join(appDir, file))) throw new Error(`Arquivo do site ausente: ${file}`);
    copy(path.join(appDir, file), path.join(appTarget, file));
  }
  copy(path.join(appDir, "src"), path.join(appTarget, "src"));

  for (const file of ["index.js", "db.js", "auth.js", "package.json", "package-lock.json", ".env.example"]) {
    if (!existsSync(path.join(serverDir, file))) throw new Error(`Arquivo do servidor ausente: ${file}`);
    copy(path.join(serverDir, file), path.join(appTarget, "server", file));
  }

  const publicDir = path.join(appDir, "public");
  if (existsSync(publicDir)) {
    cpSync(publicDir, path.join(appTarget, "public"), {
      recursive: true,
      filter: (source) => {
        const parts = path.relative(publicDir, source).split(path.sep);
        return !parts.includes("downloads") && !parts.includes("node_modules") && !parts.includes(".env");
      },
    });
  }

  for (const file of ["render.yaml", ".gitignore", ".node-version", "README.md", "DEPLOY.md"]) {
    copy(path.join(repositoryRoot, file), path.join(staging, file));
  }
  for (const file of ["project-layout.mjs", "render-build.mjs", "start-server.mjs", "check.mjs"]) {
    copy(path.join(repositoryRoot, "scripts", file), path.join(staging, "scripts", file));
  }
  copy(path.join(repositoryRoot, ".github", "workflows", "build.yml"), path.join(staging, ".github", "workflows", "build.yml"));
  copy(path.join(repositoryRoot, ".node-version"), path.join(appTarget, ".node-version"));

  writeFileSync(path.join(appTarget, ".env.example"), [
    "# Site e API no mesmo servico: deixe vazio.",
    "# Somente para API separada, informe a URL publica dela.",
    "VITE_SERVER_URL=",
    "",
  ].join("\n"));
  writeFileSync(path.join(appTarget, "README.md"), [
    "# Aplicativo GuloCord",
    "",
    "Esta pasta contem o site (src/) e o backend (server/).",
    "Para publicar, use o package.json e o render.yaml um nivel acima.",
    "Na raiz: npm run render:build; depois npm start.",
    "Nao ha necessidade de mover arquivos ou enviar node_modules.",
    "",
  ].join("\n"));

  // npm generates both manifests/locks; the application dependencies stay unchanged.
  npm(["pkg", "delete", "scripts.render:build", "scripts.start", "scripts.package:render"], appTarget);
  npm(["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], appTarget);

  npm(["init", "--yes"], staging);
  npm(["pkg", "delete", "main", "scripts.test", "keywords", "author", "license"], staging);
  npm(["pkg", "set", "name=gulocord-arena", "version=1.0.0", "type=module",
    "description=GuloCord - site e servidor em salas-chat",
    "scripts.build=node scripts/render-build.mjs",
    "scripts.render:build=node scripts/render-build.mjs",
    "scripts.start=node scripts/start-server.mjs",
    "scripts.dev=npm --prefix salas-chat run dev",
    "scripts.check=node scripts/check.mjs",
    "engines.node=^20.19.0 || >=22.12.0",
  ], staging);
  npm(["pkg", "set", "--json", "private=true"], staging);
  npm(["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], staging);

  const releaseReadme = readFileSync(path.join(staging, "README.md"), "utf8").split("## Gerar novamente o ZIP")[0];
  writeFileSync(path.join(staging, "README.md"), releaseReadme);
  mkdirSync(outputDir, { recursive: true });
  rmSync(output, { force: true });
  // ZIP entries start at the repository root, not at a third wrapping directory.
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