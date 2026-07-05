import type { ProjectTemplateId } from "../types";
import type { TemplateDescriptor } from "./types";

export const templateRegistry: TemplateDescriptor[] = [
  {
    id: "empty",
    version: "1.0.0",
    displayName: "Empty project",
    projectKind: "unknown",
    directories: [],
    defaultValidation: [],
    networkRequired: false,
    packageInstallRequired: false,
    licenseNotice: "Generated locally by Cluex.",
    variables: [],
    files: [],
  },
  {
    id: "static_html",
    version: "1.0.0",
    displayName: "Static HTML",
    projectKind: "static",
    directories: ["assets"],
    defaultValidation: [],
    networkRequired: false,
    packageInstallRequired: false,
    licenseNotice: "Generated locally by Cluex.",
    variables: [],
    files: [
      file("index.html", [
        "<!doctype html>",
        '<html lang="en">',
        "  <head>",
        '    <meta charset="UTF-8" />',
        '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        "    <title>Cluex App</title>",
        '    <link rel="stylesheet" href="./assets/styles.css" />',
        "  </head>",
        "  <body>",
        "    <main>",
        "      <h1>Cluex App</h1>",
        "      <p>Local-first starter project.</p>",
        "    </main>",
        '    <script src="./assets/app.js"></script>',
        "  </body>",
        "</html>",
        "",
      ]),
      file("assets/styles.css", [
        "body {",
        "  margin: 0;",
        "  min-height: 100vh;",
        "  display: grid;",
        "  place-items: center;",
        "  background: #0b0f14;",
        "  color: #f8fafc;",
        "  font-family: Inter, system-ui, sans-serif;",
        "}",
        "main { max-width: 720px; padding: 32px; }",
        "",
      ]),
      file("assets/app.js", ['console.log("Cluex static app ready");', ""]),
      file("README.md", ["# Cluex Static App", "", "Created locally by Cluex.", ""]),
    ],
  },
  {
    id: "react_vite_ts",
    version: "1.0.0",
    displayName: "React + Vite + TS",
    projectKind: "react-vite",
    directories: ["src"],
    defaultValidation: ["npm run build"],
    networkRequired: false,
    packageInstallRequired: true,
    licenseNotice: "Generated locally by Cluex. Install dependencies only after explicit approval.",
    variables: [],
    files: [
      file("package.json", [
        "{",
        '  "name": "cluex-react-app",',
        '  "version": "0.1.0",',
        '  "private": true,',
        '  "type": "module",',
        '  "scripts": {',
        '    "dev": "vite",',
        '    "build": "tsc && vite build",',
        '    "preview": "vite preview"',
        "  },",
        '  "dependencies": {',
        '    "@vitejs/plugin-react": "^4.3.4",',
        '    "typescript": "^5.6.3",',
        '    "vite": "^6.4.3",',
        '    "react": "^18.3.1",',
        '    "react-dom": "^18.3.1",',
        '    "@types/react": "^18.3.12",',
        '    "@types/react-dom": "^18.3.1"',
        "  }",
        "}",
        "",
      ]),
      file("index.html", ['<div id="root"></div><script type="module" src="/src/main.tsx"></script>', ""]),
      file("src/main.tsx", [
        'import React from "react";',
        'import { createRoot } from "react-dom/client";',
        'import "./styles.css";',
        "",
        "function App() {",
        '  return <main><h1>Cluex React App</h1><p>Local-first starter project.</p></main>;',
        "}",
        "",
        'createRoot(document.getElementById("root")!).render(<App />);',
        "",
      ]),
      file("src/styles.css", ["body { margin: 0; font-family: Inter, system-ui, sans-serif; }", "main { padding: 32px; }", ""]),
      file("tsconfig.json", ['{"compilerOptions":{"jsx":"react-jsx","strict":true,"module":"ESNext","target":"ES2020","moduleResolution":"Bundler"},"include":["src"]}', ""]),
      file("README.md", ["# Cluex React App", "", "Run `npm install` only after approving package installation.", ""]),
    ],
  },
  {
    id: "node_api",
    version: "1.0.0",
    displayName: "Node API",
    projectKind: "node",
    directories: ["src"],
    defaultValidation: ["npm test"],
    networkRequired: false,
    packageInstallRequired: true,
    licenseNotice: "Generated locally by Cluex. Dependencies are declared but not installed automatically.",
    variables: [],
    files: [
      file("package.json", [
        "{",
        '  "name": "cluex-node-api",',
        '  "version": "0.1.0",',
        '  "private": true,',
        '  "type": "module",',
        '  "scripts": {',
        '    "start": "node src/server.js",',
        '    "test": "node --check src/server.js"',
        "  }",
        "}",
        "",
      ]),
      file("src/server.js", [
        'import { createServer } from "node:http";',
        "",
        "const server = createServer((request, response) => {",
        '  response.setHeader("content-type", "application/json");',
        '  response.end(JSON.stringify({ ok: true, path: request.url }));',
        "});",
        "",
        "server.listen(3000, () => {",
        '  console.log("Cluex Node API listening on http://127.0.0.1:3000");',
        "});",
        "",
      ]),
      file("README.md", ["# Cluex Node API", "", "Run `npm test` for a local syntax check.", ""]),
    ],
  },
  {
    id: "python_fastapi",
    version: "1.0.0",
    displayName: "Python FastAPI",
    projectKind: "python",
    directories: ["app", "tests"],
    defaultValidation: ["python -m pytest"],
    networkRequired: false,
    packageInstallRequired: true,
    licenseNotice: "Generated locally by Cluex. Create a venv/install dependencies only after approval.",
    variables: [],
    files: [
      file("pyproject.toml", [
        "[project]",
        'name = "cluex-fastapi-app"',
        'version = "0.1.0"',
        'requires-python = ">=3.10"',
        'dependencies = ["fastapi", "uvicorn"]',
        "",
        "[tool.pytest.ini_options]",
        'testpaths = ["tests"]',
        "",
      ]),
      file("app/main.py", [
        "from fastapi import FastAPI",
        "",
        "app = FastAPI()",
        "",
        '@app.get("/")',
        "def read_root():",
        '    return {"ok": True, "service": "cluex-fastapi-app"}',
        "",
      ]),
      file("tests/test_smoke.py", [
        "def test_smoke():",
        "    assert True",
        "",
      ]),
      file("README.md", ["# Cluex FastAPI App", "", "Run `python -m pytest` after installing dependencies with approval.", ""]),
    ],
  },
  {
    id: "tauri_react",
    version: "1.0.0",
    displayName: "Tauri + React",
    projectKind: "tauri-react",
    directories: ["src", "src-tauri/src"],
    defaultValidation: ["npm run build", "cargo check"],
    networkRequired: false,
    packageInstallRequired: true,
    licenseNotice: "Generated locally by Cluex. Dependency installation and native builds require approval.",
    variables: [],
    files: [
      file("package.json", [
        "{",
        '  "name": "cluex-tauri-react",',
        '  "version": "0.1.0",',
        '  "private": true,',
        '  "type": "module",',
        '  "scripts": {',
        '    "build": "tsc && vite build",',
        '    "tauri": "tauri"',
        "  },",
        '  "dependencies": {',
        '    "@tauri-apps/api": "^2.5.0",',
        '    "react": "^18.3.1",',
        '    "react-dom": "^18.3.1"',
        "  },",
        '  "devDependencies": {',
        '    "@tauri-apps/cli": "^2.5.0",',
        '    "@vitejs/plugin-react": "^4.3.4",',
        '    "typescript": "^5.6.3",',
        '    "vite": "^6.4.3"',
        "  }",
        "}",
        "",
      ]),
      file("index.html", ['<div id="root"></div><script type="module" src="/src/main.tsx"></script>', ""]),
      file("src/main.tsx", [
        'import React from "react";',
        'import { createRoot } from "react-dom/client";',
        "",
        "function App() {",
        '  return <main><h1>Cluex Tauri App</h1></main>;',
        "}",
        "",
        'createRoot(document.getElementById("root")!).render(<App />);',
        "",
      ]),
      file("src-tauri/Cargo.toml", [
        "[package]",
        'name = "cluex_tauri_app"',
        'version = "0.1.0"',
        'edition = "2021"',
        "",
        "[dependencies]",
        "",
      ]),
      file("src-tauri/src/main.rs", ["fn main() {", '    println!("Cluex Tauri starter");', "}", ""]),
      file("README.md", ["# Cluex Tauri React App", "", "Starter files only. Complete Tauri config before packaging.", ""]),
    ],
  },
];

export function getTemplateDescriptor(id: ProjectTemplateId): TemplateDescriptor {
  const descriptor = templateRegistry.find((item) => item.id === id);
  if (!descriptor) {
    throw new Error(`Unknown project template: ${id}`);
  }
  return descriptor;
}

export function validateTemplateRelativePath(path: string): string {
  const normalized = path.replace(/\\/g, "/").trim();
  if (!normalized) throw new Error("Template path is required.");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new Error("Template path must be relative.");
  }
  const parts = normalized.split("/");
  if (parts.includes("..")) throw new Error("Template path cannot contain parent traversal.");
  for (const part of parts) {
    if (!part || /[<>:"|?*\u0000-\u001f]/.test(part)) {
      throw new Error("Template path contains an invalid Windows file name segment.");
    }
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) {
      throw new Error("Template path contains a reserved Windows file name.");
    }
  }
  return normalized;
}

export function getTemplateFiles(id: ProjectTemplateId) {
  return getTemplateDescriptor(id).files.map((item) => ({
    path: validateTemplateRelativePath(item.path),
    content: item.content,
  }));
}

export function getTemplateDirectories(id: ProjectTemplateId): string[] {
  return getTemplateDescriptor(id).directories.map(validateTemplateRelativePath);
}

export function templateToArtifactPayload(id: ProjectTemplateId): string {
  const descriptor = getTemplateDescriptor(id);
  return JSON.stringify({
    id: descriptor.id,
    version: descriptor.version,
    defaultValidation: descriptor.defaultValidation,
    packageInstallRequired: descriptor.packageInstallRequired,
    networkRequired: descriptor.networkRequired,
  });
}

function file(path: string, lines: string[]) {
  return {
    path,
    content: lines.join("\n"),
  };
}
