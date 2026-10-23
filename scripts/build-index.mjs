#!/usr/bin/env node
// Builds index.json from extensions/<id>. This is the only file the Rivet app
// fetches. CI runs it on every pull request and after merges to main.

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename, extname } from "node:path";

const ROOT = process.cwd();
const EXTENSIONS = join(ROOT, "extensions");
const INDEX = join(ROOT, "index.json");
const MAX_FILES = 600;
const MAX_BYTES = 5 * 1024 * 1024;
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const TEXT_EXTENSIONS = new Set([".toml", ".json", ".md", ".txt", ".yml", ".yaml", ".js", ".ts", ".css", ".html"]);

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function stripComment(line) {
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) { escaped = false; continue; }
    if (ch === "\\") { escaped = true; continue; }
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "#") return line.slice(0, i);
  }
  return line;
}

function parseValue(raw) {
  const value = raw.trim();
  if (value.startsWith("[") && value.endsWith("]")) {
    const inside = value.slice(1, -1).trim();
    if (!inside) return [];
    return splitArray(inside).map(parseValue);
  }
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, "\n");
  }
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  return value;
}

function splitArray(text) {
  const items = [];
  let current = "";
  let quote = null;
  let escaped = false;
  for (const ch of text) {
    if (escaped) { current += ch; escaped = false; continue; }
    if (ch === "\\") { current += ch; escaped = true; continue; }
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === ",") { items.push(current); current = ""; continue; }
    current += ch;
  }
  if (current.trim()) items.push(current);
  return items.map((item) => item.trim()).filter(Boolean);
}

function parseToml(text) {
  const result = {};
  const lines = text.split(/\r?\n/);
  let pending = "";
  for (const raw of lines) {
    const line = stripComment(raw).trim();
    if (!line) continue;
    if (pending) {
      pending += " " + line;
      if ((pending.match(/\[/g) || []).length === (pending.match(/\]/g) || []).length) {
        const eq = pending.indexOf("=");
        if (eq > 0) result[pending.slice(0, eq).trim()] = parseValue(pending.slice(eq + 1));
        pending = "";
      }
      continue;
    }
    if (line.startsWith("[")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (value.startsWith("[") && (value.match(/\[/g) || []).length !== (value.match(/\]/g) || []).length) {
      pending = line;
      continue;
    }
    result[key] = parseValue(value);
  }
  return result;
}

function walk(dir, base = dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink()) fail(`symlink is not allowed: ${relative(base, full)}`);
    if (entry.isDirectory()) {
      walk(full, base, files);
    } else if (entry.isFile()) {
      files.push(full);
    } else {
      fail(`unsupported file type: ${relative(base, full)}`);
    }
  }
  return files;
}

function packageFiles(directory) {
  const all = walk(directory);
  const files = {};
  let total = 0;
  for (const full of all) {
    const rel = relative(directory, full).split("\\").join("/");
    if (!rel || rel.includes("..")) fail(`unsafe path: ${rel}`);
    const stat = statSync(full);
    if (stat.size > 2 * 1024 * 1024) fail(`${rel} is larger than 2 MB`);
    const ext = extname(rel).toLowerCase();
    if (ext && !TEXT_EXTENSIONS.has(ext) && basename(rel) !== "LICENSE") {
      fail(`${rel}: only text files are accepted`);
    }
    const data = readFileSync(full);
    if (data.includes(0)) fail(`${rel}: binary files are not accepted`);
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      fail(`${rel}: not valid UTF-8`);
    }
    total += data.length;
    files[rel] = text;
  }
  if (!Object.keys(files).length) fail("package is empty");
  if (Object.keys(files).length > MAX_FILES) fail(`package has more than ${MAX_FILES} files`);
  if (total > MAX_BYTES) fail("package is larger than 5 MB");
  return files;
}

function derivedProvides(files) {
  const result = new Set();
  for (const path of Object.keys(files)) {
    if (path.startsWith("themes/") && path.endsWith(".json")) result.add("themes");
    if (path.startsWith("icon-themes/") && path.endsWith(".json")) result.add("icon-themes");
    if (path.startsWith("snippets/") || path === "snippets.json") result.add("snippets");
    if (path.startsWith("languages/") && path.endsWith(".toml")) result.add("languages");
    if (path.startsWith("mcp/") && path.endsWith(".json")) result.add("mcp-servers");
    if (path.startsWith("language-servers/") && path.endsWith(".json")) result.add("language-servers");
    if (path.startsWith("debuggers/") && path.endsWith(".json")) result.add("debug-adapters");
  }
  return [...result];
}

function derivedCategories(provides) {
  const result = new Set();
  for (const item of provides) {
    if (item === "themes") result.add("themes");
    if (item === "icon-themes") result.add("icons");
    if (item === "languages") result.add("languages");
    if (item === "snippets") result.add("snippets");
    if (["mcp-servers", "language-servers", "debug-adapters"].includes(item)) result.add("tools");
  }
  return [...result];
}

function strings(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string");
  if (typeof value === "string" && value.trim()) return [value];
  return [];
}

function build() {
  if (!existsSync(EXTENSIONS)) fail("extensions/ folder is missing");
  const directories = readdirSync(EXTENSIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();

  if (!directories.length) fail("extensions/ is empty");

  const extensions = [];
  const seen = new Set();

  for (const folder of directories) {
    if (!ID_RE.test(folder)) fail(`invalid folder id: ${folder}`);
    const directory = join(EXTENSIONS, folder);
    const manifestPath = join(directory, "extension.toml");
    if (!existsSync(manifestPath)) fail(`${folder}: extension.toml is missing`);

    const manifest = parseToml(readFileSync(manifestPath, "utf8"));
    const id = String(manifest.id || folder);
    const name = String(manifest.name || "").trim();
    const version = String(manifest.version || "0.0.0").trim();

    if (!ID_RE.test(id)) fail(`${folder}: invalid id "${id}"`);
    if (id !== folder) fail(`${folder}: folder name must match id "${id}"`);
    if (!name) fail(`${folder}: name is required`);
    if (!/^\d+(\.\d+){0,2}([-+].*)?$/.test(version)) fail(`${folder}: invalid version "${version}"`);
    if (seen.has(id)) fail(`duplicate id: ${id}`);
    seen.add(id);

    const files = packageFiles(directory);
    if (!files["extension.toml"]) fail(`${folder}: extension.toml must be a text package file`);

    const provides = strings(manifest.provides).length ? strings(manifest.provides) : derivedProvides(files);
    const categories = strings(manifest.categories).length ? strings(manifest.categories) : derivedCategories(provides);
    const summary = String(manifest.description || manifest.summary || "").trim();

    extensions.push({
      id,
      name,
      version,
      summary,
      authors: strings(manifest.authors),
      repository: typeof manifest.repository === "string" ? manifest.repository : undefined,
      categories,
      provides,
      symbol: typeof manifest.symbol === "string" ? manifest.symbol : "puzzlepiece.extension.fill",
      tint: typeof manifest.tint === "string" ? manifest.tint : "#5E5CE6",
      files,
    });
  }

  extensions.sort((a, b) => a.name.localeCompare(b.name));

  // Keep the date stable when only unrelated files change, so the registry
  // doesn't get a daily commit just to bump a timestamp.
  let updated = new Date().toISOString().slice(0, 10);
  if (existsSync(INDEX)) {
    try {
      const current = JSON.parse(readFileSync(INDEX, "utf8"));
      if (current.schema_version === 1 && current.updated
          && JSON.stringify(current.extensions) === JSON.stringify(extensions)) {
        updated = current.updated;
      }
    } catch {
      // A broken index is replaced below.
    }
  }

  const catalog = {
    schema_version: 1,
    updated,
    extensions,
  };

  const text = JSON.stringify(catalog, null, 2) + "\n";

  if (process.argv.includes("--check")) {
    const current = existsSync(INDEX) ? readFileSync(INDEX, "utf8") : "";
    if (current !== text) {
      fail("index.json is out of date. Run `node scripts/build-index.mjs`.");
    }
    console.log(`index.json is up to date (${extensions.length} extensions).`);
    return;
  }

  writeFileSync(INDEX, text, "utf8");
  console.log(`Wrote index.json with ${extensions.length} extension(s).`);
}

build();
