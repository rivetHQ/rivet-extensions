import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const DIR = "extensions";
const OUT = "dist";
const PREVIOUS = process.env.PREVIOUS_INDEX ?? "";
const ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const TYPES = new Set([".toml", ".json", ".md", ".txt"]);
const MAX_PACKAGE = 200 * 1024;
const MAX_INDEX = 10 * 1024 * 1024;
const FOLDERS = ["themes", "icon-themes", "snippets", "languages", "mcp", "language-servers", "debuggers"];
const FEATURE = { mcp: "mcp-servers", debuggers: "debug-adapters" };

const errors = [];

function readFiles(root, sub = "", out = {}) {
  for (const e of readdirSync(join(root, sub), { withFileTypes: true })) {
    const path = sub ? `${sub}/${e.name}` : e.name;
    if (e.isDirectory() && !e.name.startsWith(".")) { readFiles(root, path, out); continue; }
    const type = e.name.slice(e.name.lastIndexOf(".")).toLowerCase();
    if (!e.isFile() || e.name.startsWith(".") || !(TYPES.has(type) || e.name === "LICENSE")) {
      errors.push(`${root}/${path}: file type not allowed`);
      continue;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(join(root, path)));
      if (path.endsWith(".json")) JSON.parse(text);
      out[path] = text.replace(/\r\n/g, "\n");
    } catch (err) {
      errors.push(`${root}/${path}: ${err.message}`);
    }
  }
  return out;
}

function manifest(text) {
  const bare = text.replace(/("(?:\\.|[^"\\\n])*"|'[^'\n]*')|#.*/g, (_, quoted) => quoted ?? "");
  const top = bare.split(/^\s*\[\w[^\]\n"]*\]\s*$/m)[0];
  const out = {};
  for (const [, key, raw] of top.matchAll(/^[ \t]*(\w+)[ \t]*=[ \t]*(\[[^\]]*\]|.+?)[ \t]*$/gm)) {
    try {
      out[key] = raw.startsWith("'") ? raw.slice(1, -1) : JSON.parse(raw.replace(/,(\s*\])/, "$1"));
    } catch {
      errors.push(`bad manifest value for "${key}"`);
    }
  }
  return out;
}

const previous = PREVIOUS && existsSync(PREVIOUS) ? JSON.parse(readFileSync(PREVIOUS, "utf8")) : { extensions: [] };
const extensions = [];
const packages = new Map();

const folders = existsSync(DIR) ? readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isDirectory()) : [];
for (const { name: id } of folders.sort((a, b) => a.name.localeCompare(b.name))) {
  if (!ID.test(id)) { errors.push(`${id}: folder name must be a lowercase id`); continue; }
  const files = readFiles(join(DIR, id));
  if (!files["extension.toml"]) { errors.push(`${id}: extension.toml is missing`); continue; }
  const m = manifest(files["extension.toml"]);
  if (m.id !== id) errors.push(`${id}: "id" must match the folder name`);
  if (typeof m.name !== "string" || !m.name.trim()) errors.push(`${id}: "name" is required`);
  if (!VERSION.test(m.version ?? "")) errors.push(`${id}: "version" must look like 1.0.0`);

  if (m.min_rivet !== undefined && !VERSION.test(m.min_rivet)) errors.push(`${id}: "min_rivet" must look like 1.0.0`);
  for (const doc of ["README.md", "CHANGELOG.md"]) if (!files[doc]?.trim()) errors.push(`${id}: ${doc} is required`);
  if (typeof m.license !== "string" || !m.license.trim()) errors.push(`${id}: "license" is required`);
  const repo = m.repository;
  const gh = typeof repo === "string" && repo.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)\/?$/);
  if (repo !== undefined && !gh) errors.push(`${id}: "repository" must be a https://github.com/owner/name link`);
  let topics = m.topics;
  if (!topics?.length && gh) {
    const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
    const res = await fetch(`https://api.github.com/repos/${gh[1]}`, { headers }).catch(() => null);
    topics = res?.ok ? (await res.json()).topics : [];
  }
  if (!Array.isArray(topics) || !topics.length || !topics.every((t) => /^[a-z0-9][a-z0-9-]{0,34}$/.test(t))) {
    errors.push(`${id}: add "topics" (lowercase words), or set them on the GitHub repository`);
    topics = [];
  }
  const paths = Object.keys(files);
  const provides = FOLDERS.filter((f) => paths.some((p) => p.startsWith(`${f}/`))).map((f) => FEATURE[f] ?? f);
  if (!provides.length) errors.push(`${id}: add at least one of: ${FOLDERS.join(", ")}`);
  if (paths.reduce((n, p) => n + Buffer.byteLength(files[p]), 0) > MAX_PACKAGE) errors.push(`${id}: larger than 200 KB`);

  for (const p of paths.filter((p) => p.startsWith("themes/") && p.endsWith(".json"))) {
    let bg;
    try { bg = JSON.parse(files[p]).colors?.["editor.background"]; } catch {}
    if (!/^#[0-9a-fA-F]{6}$/.test(bg ?? "")) errors.push(`${id}/${p}: colors["editor.background"] must be #RRGGBB`);
  }

  const sorted = Object.fromEntries(Object.entries(files).sort(([x], [y]) => (x < y ? -1 : 1)));
  const body = JSON.stringify({ files: sorted }) + "\n";
  const entry = {
    id, name: m.name, version: m.version, summary: m.description ?? "",
    authors: m.authors ?? [], provides, min_rivet: m.min_rivet,
    license: m.license, repository: repo, topics: topics.slice(0, 8),
    package: `packages/${id}-${m.version}.json`,
    sha256: createHash("sha256").update(body).digest("hex"),
  };

  const old = previous.extensions.find((e) => e.id === id);
  if (old?.sha256 && old.sha256 !== entry.sha256) {
    const newer = String(entry.version).localeCompare(old.version, undefined, { numeric: true }) > 0;
    if (!newer) errors.push(`${id}: files changed, so raise "version" above ${old.version}`);
  }
  entry.updated = old?.sha256 === entry.sha256 && old.updated ? old.updated : Date.now();
  packages.set(entry.package, body);
  extensions.push(entry);
}

const blocked = existsSync("blocked.json") ? JSON.parse(readFileSync("blocked.json", "utf8")) : {};
const serial = Math.max(Date.now(), (previous.serial ?? 0) + 1);
const text = JSON.stringify({ schema_version: 1, serial, blocked, extensions }) + "\n";
if (Buffer.byteLength(text) > MAX_INDEX) errors.push("index.json is larger than 10 MB");

if (errors.length) {
  for (const e of errors) console.error(`error: ${e}`);
  process.exit(1);
}
if (!process.argv.includes("--check")) {
  mkdirSync(`${OUT}/packages`, { recursive: true });
  for (const [path, body] of packages) writeFileSync(`${OUT}/${path}`, body);
  writeFileSync(`${OUT}/index.json`, text);
}
console.log(`OK: ${extensions.length} extension(s)`);
