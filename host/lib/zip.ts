import { deflateRawSync } from "node:zlib";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b: Buffer) {
  let c = 0xffffffff;
  for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP を作る（ファイル名は UTF-8） */
export function makeZip(files: { name: string; data: Buffer }[], now = new Date()): Buffer {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body: Buffer[] = [], dir: Buffer[] = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8"), z = deflateRawSync(f.data);
    const h = Buffer.alloc(26); // 2つのヘッダーの共通部分
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8);
    h.writeUInt32LE(crc32(f.data), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(f.data.length, 18); h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(14); c.writeUInt32LE(off, 10);
    body.push(Buffer.from("PK\x03\x04", "latin1"), h, name, z);
    dir.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), h, c, name);
    off += 30 + name.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.write("PK\x05\x06", "latin1"); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...body, d, e]);
}

// お客さまに渡すものだけを列挙する。.env（キー）・host（運営管理）は入れない
const DIRS = ["app", "components", "lib", "prisma", "scripts", "public"];
const FILES = [".env.example", ".gitattributes", "README.md", "instrumentation.ts", "middleware.ts", "next.config.ts", "package.json", "package-lock.json", "tsconfig.json", "start-windows.bat", "setup-db-windows.bat", "setup-ai-windows.bat", "demo-windows.bat"];

/** AI総務本体のフォルダから、配布するファイルを集める */
export function collectApp(root: string) {
  const out: { name: string; data: Buffer }[] = [];
  const walk = (rel: string) => {
    for (const n of readdirSync(join(root, rel)).sort()) {
      if (n.startsWith(".") || n === "node_modules") continue;
      const r = `${rel}/${n}`, st = lstatSync(join(root, r));
      if (st.isDirectory()) walk(r);
      else if (st.isFile()) out.push({ name: `ai-soumu/${r}`, data: readFileSync(join(root, r)) });
    }
  };
  const top = new Set(readdirSync(root));
  for (const d of DIRS) if (top.has(d)) walk(d);
  for (const f of FILES) if (top.has(f)) out.push({ name: `ai-soumu/${f}`, data: readFileSync(join(root, f)) });
  return out;
}
