import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectApp, makeZip } from "./zip";

test("配布ファイルにキーと運営管理を含めず、ZIPを展開できる", () => {
  const root = mkdtempSync(join(tmpdir(), "rel-"));
  for (const d of ["app/(app)", "host", "lib", "node_modules/x"]) mkdirSync(join(root, d), { recursive: true });
  for (const [f, s] of [["app/(app)/a.ts", "こんにちは".repeat(500)], ["lib/empty.ts", ""], ["host/secret.ts", "x"], [".env", "KEY=1"], [".env.example", "KEY="], ["package.json", "{}"], ["node_modules/x/i.js", "x"]]) writeFileSync(join(root, f), s);
  const files = collectApp(root);
  assert.deepEqual(files.map((f) => f.name).sort(), ["ai-soumu/.env.example", "ai-soumu/app/(app)/a.ts", "ai-soumu/lib/empty.ts", "ai-soumu/package.json"]);
  const zip = join(root, "o.zip"), out = join(root, "out");
  writeFileSync(zip, makeZip(files));
  try { execFileSync("unzip", ["-q", zip, "-d", out]); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return; throw e; }
  assert.equal(readFileSync(join(out, "ai-soumu/app/(app)/a.ts"), "utf8"), "こんにちは".repeat(500));
});
