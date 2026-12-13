// Builds build/keys-win.exe (native/keys-win.cs), the dictation key helper,
// with the C# compiler that ships with Windows (.NET Framework 4). Runs on the
// Windows runner before packing; also works on any Windows PC.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const windir = process.env.WINDIR || "C:\\Windows";
const csc = [
  path.join(windir, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
  path.join(windir, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe"),
].find(existsSync);
if (!csc) throw new Error("csc.exe (.NET Framework 4) not found");

mkdirSync(path.join(root, "build"), { recursive: true });
const out = path.join(root, "build", "keys-win.exe");
execFileSync(
  csc,
  [
    "/nologo",
    "/optimize+",
    "/target:winexe",
    "/platform:x64",
    `/out:${out}`,
    path.join(root, "native", "keys-win.cs"),
  ],
  { stdio: "inherit" },
);
console.log(`built ${out}`);
