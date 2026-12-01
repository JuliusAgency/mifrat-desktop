// A project's folder on this computer as Julius chat context: its file list
// (the folder's map) and the text of the files the person picks. Only the
// folder the person chose for the project ("Run on this computer" uses the
// same one) can be read, nothing outside it, and only text files.
const fs = require("node:fs");
const path = require("node:path");
const { folderFor, pickFolder, saveFolder } = require("./localRun");

const MAX_ENTRIES = 4000;
const MAX_DEPTH = 10;
const MAX_FILE_BYTES = 200_000;
const MAX_TOTAL_BYTES = 600_000;
const MAX_FILES = 30;
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "coverage",
  ".turbo",
  ".cache",
  "Pods",
  "DerivedData",
  ".venv",
  "venv",
  "__pycache__",
  ".idea",
  ".vscode",
]);
const BINARY =
  /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|psd|ai|sketch|fig|pdf|zip|gz|tgz|rar|7z|jar|war|exe|dll|so|dylib|a|o|class|bin|dat|db|sqlite|mp3|mp4|mov|avi|wav|ogg|webm|woff2?|ttf|otf|eot)$/i;
// Never offered: secrets and keys, even inside the folder.
const SECRET = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|keystore)|id_rsa.*|\.npmrc|\.netrc)$/i;

/** The project's folder, real path, or "". */
function rootOf(projectId) {
  const folder = folderFor(projectId);
  try {
    return folder ? fs.realpathSync(folder) : "";
  } catch {
    return "";
  }
}

/** A relative path inside `root`, or null when it would leave it. */
function inside(root, relative) {
  if (typeof relative !== "string" || !relative || relative.length > 500) return null;
  if (path.isAbsolute(relative) || /[\x00-\x1f]/.test(relative)) return null;
  const full = path.resolve(root, relative);
  try {
    const real = fs.realpathSync(full);
    return real === root || real.startsWith(root + path.sep) ? real : null;
  } catch {
    return null;
  }
}

/** The folder's text files, relative paths with "/", sorted and capped. */
function tree(projectId) {
  const root = rootOf(projectId);
  if (!root) return { folder: "", files: [], truncated: false };
  const files = [];
  let truncated = false;
  const walk = (dir, depth) => {
    if (depth > MAX_DEPTH || truncated) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= MAX_ENTRIES) {
        truncated = true;
        return;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const relative = path.relative(root, full).split(path.sep).join("/");
      if (BINARY.test(relative) || SECRET.test(relative)) continue;
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        continue;
      }
      files.push({ path: relative, size });
    }
  };
  walk(root, 0);
  return { folder: path.basename(root), files, truncated };
}

/** The text of the picked files (each and all together capped). */
function read(projectId, paths) {
  const root = rootOf(projectId);
  if (!root || !Array.isArray(paths)) return { files: [], skipped: [] };
  const files = [];
  const skipped = [];
  let total = 0;
  for (const relative of paths.slice(0, MAX_FILES)) {
    const full = inside(root, String(relative));
    const name = String(relative);
    if (!full || BINARY.test(name) || SECRET.test(name.replace(/\\/g, "/"))) {
      skipped.push(name);
      continue;
    }
    let bytes;
    try {
      if (!fs.statSync(full).isFile()) throw new Error("not a file");
      const handle = fs.openSync(full, "r");
      try {
        bytes = Buffer.alloc(Math.min(MAX_FILE_BYTES + 1, MAX_TOTAL_BYTES - total + 1));
        bytes = bytes.subarray(0, fs.readSync(handle, bytes, 0, bytes.length, 0));
      } finally {
        fs.closeSync(handle);
      }
    } catch {
      skipped.push(name);
      continue;
    }
    if (bytes.subarray(0, 8000).includes(0)) {
      skipped.push(name);
      continue;
    }
    const truncated = bytes.length > MAX_FILE_BYTES || total + bytes.length > MAX_TOTAL_BYTES;
    const keep = bytes.subarray(0, Math.min(bytes.length, MAX_FILE_BYTES, MAX_TOTAL_BYTES - total));
    total += keep.length;
    files.push({ path: name, text: keep.toString("utf8"), truncated });
    if (total >= MAX_TOTAL_BYTES) break;
  }
  return { files, skipped };
}

/** Asks the person for the project's folder (a system dialog) and keeps it. */
async function choose(win, projectId, projectName) {
  if (!/^[\w-]{1,128}$/.test(String(projectId || ""))) return "";
  const folder = await pickFolder(win, String(projectName || ""));
  if (folder) saveFolder(projectId, folder);
  return folder ? path.basename(folder) : "";
}

module.exports = { tree, read, choose };
