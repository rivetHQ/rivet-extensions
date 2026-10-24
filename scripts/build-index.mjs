#!/usr/bin/env node
// Builds index.json. This is the only file the Rivet app fetches.
//
// Packages are Git submodules under `extensions/<id>`, listed in the root
// `extensions.toml` (the Zed model). The index carries metadata only, plus the
// tarball URL of the extension's own GitHub repository; Rivet downloads that
// tarball when you install an extension. CI runs this on every pull request
// and after merges to main.

import { lstatSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename, extname } from "node:path";

const ROOT = process.cwd();
const ENTRIES = join(ROOT, "extensions.toml");
const EXTENSIONS = join(ROOT, "extensions");
const INDEX = join(ROOT, "index.json");
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const VERSION_RE = /^\d+(\.\d+){0,2}([-+].*)?$/;
const REPO_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(\.git)?\/?$/;
// Match the app-side install limits.
const MAX_FILES = 1500;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set([".toml", ".json", ".md", ".txt", ".yml", ".yaml", ".js", ".ts", ".css", ".html"]);

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Minimal TOML reader (key = "value", key = [values], [section] headers)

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

/// Reads a flat `key = value` file with optional `[section]` headers.
/// Keys before any header go into `_root`; each section under its own key.
function parseTomlWithSections(text) {
  const result = { _root: {} };
  let section = "_root";
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      if (!line.endsWith("]")) fail(`TOML syntax error: ${line}`);
      section = line.slice(1, -1).trim();
      if (!section || result[section]) {
        fail(`TOML section is invalid or duplicated: ${line}`);
      }
      result[section] = {};
      continue;
    }
    const eq = line.indexOf("=");
    if (eq <= 0) fail(`TOML syntax error: ${line}`);
    result[section][line.slice(0, eq).trim()] = parseValue(line.slice(eq + 1));
  }
  return result;
}

function strings(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string");
  if (typeof value === "string" && value.trim()) return [value];
  return [];
}

// ---------------------------------------------------------------------------
// Content validation (the submodule checkout is what CI validates)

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

function validateContent(directory, label) {
  const all = walk(directory);
  let total = 0;
  for (const full of all) {
    const rel = relative(directory, full).split("\\").join("/");
    if (!rel || rel.includes("..")) fail(`${label}: unsafe path ${rel}`);
    if (lstatSync(full).size > MAX_FILE_BYTES) fail(`${label}: ${rel} is larger than 2 MB`);
    const ext = extname(rel).toLowerCase();
    if (ext && !TEXT_EXTENSIONS.has(ext) && basename(rel) !== "LICENSE") {
      fail(`${label}: ${rel} is not a text file`);
    }
    const data = readFileSync(full);
    if (data.includes(0)) fail(`${label}: ${rel} is a binary file`);
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      fail(`${label}: ${rel} is not valid UTF-8`);
    }
    total += data.length;
  }
  if (!all.length) fail(`${label}: no files`);
  if (all.length > MAX_FILES) fail(`${label}: more than ${MAX_FILES} files`);
  if (total > MAX_BYTES) fail(`${label}: larger than 20 MB`);
}

function derivedProvides(directory) {
  const paths = walk(directory).map((full) => relative(directory, full).split("\\").join("/"));
  const result = new Set();
  for (const path of paths) {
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

// ---------------------------------------------------------------------------

function tarballURLs(owner, repo, version) {
  // Candidates in preference order. The app tries each one and falls back:
  // tagged archive first (so an install matches the index version exactly),
  // then the repository HEAD.
  return [
    `https://codeload.github.com/${owner}/${repo}/tar.gz/refs/tags/v${version}`,
    `https://codeload.github.com/${owner}/${repo}/tar.gz/refs/tags/${version}`,
    `https://codeload.github.com/${owner}/${repo}/tar.gz/HEAD`,
  ];
}

function build() {
  if (!existsSync(ENTRIES)) fail("extensions.toml is missing");
  const parsed = parseTomlWithSections(readFileSync(ENTRIES, "utf8"));
  const entries = Object.keys(parsed).filter((key) => key !== "_root").sort();

  const extensions = [];
  const seen = new Set();
  const ids = new Set(entries);

  for (const id of entries) {
    if (!ID_RE.test(id)) fail(`${id}: invalid extension id`);
    if (id.includes("extension")) fail(`${id}: ids cannot include the word "extension"`);
    if (seen.has(id)) fail(`duplicate id: ${id}`);
    seen.add(id);

    const entry = parsed[id];
    const submodule = typeof entry.submodule === "string" && entry.submodule.trim()
      ? entry.submodule.trim()
      : id;
    const pinned = typeof entry.version === "string" ? entry.version.trim() : "";
    if (!VERSION_RE.test(pinned)) fail(`${id}: pinned version "${pinned}" is invalid`);

    const directory = join(EXTENSIONS, submodule);
    const manifestPath = join(directory, "extension.toml");
    if (!existsSync(manifestPath)) {
      fail(`${id}: ${submodule}/extension.toml is missing (is the submodule checked out?)`);
    }
    if (relative(EXTENSIONS, directory).startsWith("..")) {
      fail(`${id}: submodule path escapes extensions/`);
    }

    const manifest = parseTomlWithSections(readFileSync(manifestPath, "utf8"))._root;
    const manifestVersion = String(manifest.version || "").trim();
    const name = String(manifest.name || "").trim();
    const repository = typeof manifest.repository === "string" ? manifest.repository : "";

    if (String(manifest.id || "").trim() !== id) fail(`${id}: extension.toml id does not match ${id}`);
    if (!name) fail(`${id}: name is required`);
    if (manifestVersion !== pinned) {
      fail(`${id}: extensions.toml pins ${pinned} but extension.toml says ${manifestVersion || "(unset)"}`);
    }
    const match = REPO_RE.exec(repository);
    if (!match) fail(`${id}: repository must be an https://github.com/OWNER/REPO URL`);
    const [, owner, repo] = match;

    validateContent(directory, id);

    let provides = strings(manifest.provides);
    if (!provides.length) provides = derivedProvides(directory);
    const categories = strings(manifest.categories).length ? strings(manifest.categories) : derivedCategories(provides);
    const summary = String(manifest.description || manifest.summary || "").trim();

    extensions.push({
      id,
      name,
      version: pinned,
      summary,
      authors: strings(manifest.authors),
      repository,
      categories,
      provides,
      symbol: typeof manifest.symbol === "string" ? manifest.symbol : "puzzlepiece.extension.fill",
      tint: typeof manifest.tint === "string" ? manifest.tint : "#5E5CE6",
      tarball: tarballURLs(owner, repo, pinned),
    });
  }

  // Submodule folders that exist but have no extensions.toml entry. Skips
  // Git's housekeeping folders.
  if (existsSync(EXTENSIONS)) {
    for (const item of readdirSync(EXTENSIONS, { withFileTypes: true })) {
      if (!item.isDirectory() || item.name.startsWith(".")) continue;
      if (!ids.has(item.name)) fail(`${item.name}: submodule is not listed in extensions.toml`);
    }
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
    console.log(`index.json is up to date (${extensions.length} extension(s)).`);
    return;
  }

  writeFileSync(INDEX, text, "utf8");
  console.log(`Wrote index.json with ${extensions.length} extension(s).`);
}

build();
