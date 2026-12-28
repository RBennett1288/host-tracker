import { fromDayNumber } from "./dates.ts";
import { readCsv } from "./pastStays.ts";

// Opens a downloaded file as rows of text: CSV, Excel (.xlsx and the old .xls), or a web page table
// saved with an Excel name, which some sites send. Only the first sheet, and only the values.

export class SheetError extends Error {}
const utf8 = (b: Uint8Array) => new TextDecoder().decode(b);

export async function readSheet(b: Uint8Array): Promise<string[][]> {
  try {
    if (b[0] === 0x50 && b[1] === 0x4b) return await readXlsx(b);
    if (b[0] === 0xd0 && b[1] === 0xcf) return readXls(b);
  } catch (e) {
    throw e instanceof SheetError ? e : new SheetError("That Excel file couldn't be opened. Open it on a computer, save it as CSV, and try that.");
  }
  if (utf8(b.slice(0, 5)) === "%PDF-") throw new SheetError("That's a PDF. Download the CSV or Excel version instead.");
  const text = readText(b);
  return /<table[\s>]/i.test(text) ? readHtml(text) : readCsv(text);
}

function readText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unescape = (t: string) => t.replace(/&(#x?[\da-f]+|\w+);/gi, (all, x: string) => {
  if (x[0] !== "#") return NAMED[x.toLowerCase()] ?? all;
  const n = x[1].toLowerCase() === "x" ? parseInt(x.slice(2), 16) : +x.slice(1);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
});
const readHtml = (t: string) => [...t.matchAll(/<tr[\s>][\s\S]*?(?=<\/tr>|<tr[\s>]|$)/gi)].map((r) =>
  [...r[0].matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)(?=<\/t[dh]>|<t[dh][\s>]|$)/gi)].map((c) => unescape(c[1].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim()));

// ---- what both kinds of Excel share

/** Built-in date formats, or a custom one with a day or a year in it. */
const isDateFormat = (id: number, code = "") => (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) || /[dy]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ""));
const numberText = (n: number, date: boolean, from1904: boolean) => (date && n >= 1 && n < 2958466 ? fromDayNumber(Math.floor(n) + (from1904 ? 1462 : 0) - 25569) : String(n));
const grid = () => {
  const rows: string[][] = [];
  return { put(r: number, c: number, t: string) { if (r < 20000 && c < 300) { rows[r] ??= []; rows[r][c] = t; } }, rows: () => Array.from(rows, (r) => Array.from(r ?? [], (x) => x ?? "")) };
};

// ---- .xlsx: a zip of XML files

const MOST = 60_000_000; // a small zip can unpack to something enormous
async function unzip(b: Uint8Array): Promise<(name: string) => Promise<string>> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const files = new Map<string, { at: number; size: number; packed: boolean }>();
  for (let i = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true); i > 0; i--) {
    const name = v.getUint16(p + 28, true);
    files.set(utf8(b.subarray(p + 46, p + 46 + name)), { at: v.getUint32(p + 42, true), size: v.getUint32(p + 20, true), packed: v.getUint16(p + 10, true) === 8 });
    p += 46 + name + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return "";
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.slice(from, from + f.size);
    if (!f.packed) return utf8(raw);
    const read = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), words = new TextDecoder();
    let text = "", n = 0;
    for (let x = await read.read(); !x.done; x = await read.read()) {
      if ((n += x.value.length) > MOST) { await read.cancel(); throw new SheetError("That file is too big. Download a shorter stretch of dates."); }
      text += words.decode(x.value, { stream: true });
    }
    return text + words.decode();
  };
}
const attr = (tag: string, name: string) => unescape(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? "");
const texts = (xml: string) => unescape([...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

async function readXlsx(b: Uint8Array): Promise<string[][]> {
  const open = await unzip(b), xml = async (name: string) => (await open(name)).replace(/<(\/?)\w+:/g, "<$1");
  const book = await xml("xl/workbook.xml"), first = book.match(/<sheet\s[^>]*>/)?.[0] ?? "", id = first.match(/\s\w+:id="([^"]*)"/)?.[1];
  const link = [...(await xml("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\s[^>]*>/g)].find((m) => attr(m[0], "Id") === id);
  const target = link ? attr(link[0], "Target") : "worksheets/sheet1.xml";
  const [sheet, shared, styles] = await Promise.all([xml(target.startsWith("/") ? target.slice(1) : "xl/" + target), xml("xl/sharedStrings.xml"), xml("xl/styles.xml")]);
  if (!sheet) throw new Error("no sheet");
  const strings = [...shared.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => texts(m[1] ?? ""));
  const codes = new Map([...styles.matchAll(/<numFmt\s[^>]*>/g)].map((m) => [+attr(m[0], "numFmtId"), attr(m[0], "formatCode")]));
  const dates = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] ?? "").matchAll(/<xf\s[^>]*>/g)].map((m) => { const n = +attr(m[0], "numFmtId"); return isDateFormat(n, codes.get(n)); });
  const from1904 = /date1904="(1|true)"/.test(book), g = grid();
  let row = -1;
  for (const r of sheet.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    row = attr(r[1] ?? "", "r") ? +attr(r[1], "r") - 1 : row + 1;
    let col = -1;
    for (const c of (r[2] ?? "").matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = c[1] ?? "", at = attr(tag, "r").match(/^[A-Z]+/)?.[0], kind = attr(tag, "t"), v = c[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1];
      col = at ? [...at].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : col + 1;
      if (kind === "inlineStr") g.put(row, col, texts(c[2] ?? ""));
      else if (v === undefined || kind === "e") continue;
      else if (kind === "s") g.put(row, col, strings[+v] ?? "");
      else if (kind === "str" || kind === "b") g.put(row, col, unescape(v));
      else if (kind === "d") g.put(row, col, v.slice(0, 10));
      else g.put(row, col, numberText(+v, !!dates[+attr(tag, "s")], from1904));
    }
  }
  return g.rows();
}

// ---- .xls: the pre-2007 format, a little disk of 512-byte blocks holding a list of records

function readXls(b: Uint8Array): string[][] {
  const s = workbook(b), v = new DataView(s.buffer, s.byteOffset, s.byteLength);
  const strings: string[] = [], codes = new Map<number, string>(), formats: number[] = [], g = grid();
  let from1904 = false, start = -1, modern = true;
  const chars = (at: number, n: number, wide: boolean) => new TextDecoder(wide ? "utf-16le" : "windows-1252").decode(s.subarray(at, at + n * (wide ? 2 : 1)));
  /** Text inside one record: its length, whether it's two bytes a letter, then the letters. */
  const label = (at: number) => (modern ? chars(at + 3, v.getUint16(at, true), !!(s[at + 2] & 1)) : chars(at + 2, v.getUint16(at, true), false));
  for (let p = 0; p + 4 <= s.length;) {
    const type = v.getUint16(p, true), size = v.getUint16(p + 2, true), at = p + 4;
    p = at + size;
    if (type === 0x0809 && at === 4) modern = v.getUint16(at, true) === 0x0600;
    else if (type === 0x002f) throw new SheetError("That file has a password. Save a copy without one and try again.");
    else if (type === 0x0022) from1904 = v.getUint16(at, true) === 1;
    else if (type === 0x041e) codes.set(v.getUint16(at, true), modern ? label(at + 2) : chars(at + 3, s[at + 2], false));
    else if (type === 0x00e0) formats.push(v.getUint16(at + 2, true));
    else if (type === 0x0085 && start < 0 && s[at + 5] === 0) start = v.getUint32(at, true);
    else if (type === 0x00fc) {
      const parts = [[at, at + size]]; // long lists carry on into the records after
      while (p + 4 <= s.length && v.getUint16(p, true) === 0x003c) { const n = v.getUint16(p + 2, true); parts.push([p + 4, p + 4 + n]); p += 4 + n; }
      readStrings(s, v, parts, strings, chars);
    } else if (type === 0x000a) break;
  }
  if (start < 0) throw new Error("no sheet");
  const num = (r: number, c: number, xf: number, n: number) => g.put(r, c, numberText(n, isDateFormat(formats[xf], codes.get(formats[xf])), from1904));
  /** A number squeezed into four bytes. */
  const rk = (at: number) => {
    const x = v.getInt32(at, true), d = new DataView(new ArrayBuffer(8));
    d.setInt32(4, x & ~3, true);
    const n = x & 2 ? x >> 2 : d.getFloat64(0, true);
    return x & 1 ? n / 100 : n;
  };
  let waiting: [number, number] | null = null; // a formula whose text comes next
  for (let p = start; p + 4 <= s.length;) {
    const type = v.getUint16(p, true), size = v.getUint16(p + 2, true), at = p + 4;
    p = at + size;
    if (type === 0x000a) break;
    if (type === 0x0207 && waiting) { g.put(...waiting, label(at)); waiting = null; continue; }
    if (size < 6) continue;
    const r = v.getUint16(at, true), c = v.getUint16(at + 2, true), xf = v.getUint16(at + 4, true);
    if (type === 0x00fd) g.put(r, c, strings[v.getUint32(at + 6, true)] ?? "");
    else if (type === 0x0204) g.put(r, c, label(at + 6));
    else if (type === 0x0203) num(r, c, xf, v.getFloat64(at + 6, true));
    else if (type === 0x027e) num(r, c, xf, rk(at + 6));
    else if (type === 0x00bd) for (let i = 0; i < (size - 6) / 6; i++) num(r, c + i, v.getUint16(at + 4 + i * 6, true), rk(at + 6 + i * 6));
    else if (type === 0x0006) { if (v.getUint16(at + 12, true) !== 0xffff) num(r, c, xf, v.getFloat64(at + 6, true)); else if (s[at + 6] === 0) waiting = [r, c]; }
  }
  return g.rows();
}

function readStrings(s: Uint8Array, v: DataView, parts: number[][], out: string[], chars: (at: number, n: number, wide: boolean) => string) {
  let i = 0, p = parts[0][0] + 8;
  const total = v.getUint32(parts[0][0] + 4, true);
  const room = () => { while (i < parts.length && p >= parts[i][1]) { i++; p = parts[i]?.[0] ?? 0; } return i < parts.length; };
  const skip = (n: number) => { while (n > 0 && room()) { const k = Math.min(n, parts[i][1] - p); p += k; n -= k; } };
  while (out.length < total && room()) {
    let n = v.getUint16(p, true);
    const flags = s[p + 2];
    let wide = !!(flags & 1), text = "";
    p += 3;
    const runs = flags & 8 ? v.getUint16(p, true) : 0;
    if (flags & 8) p += 2;
    const extra = flags & 4 ? v.getUint32(p, true) : 0;
    if (flags & 4) p += 4;
    while (n > 0) {
      if (p >= parts[i][1]) { // cut in two: the next record starts by saying how wide the letters are
        i++;
        if (!parts[i]) return;
        p = parts[i][0];
        wide = !!(s[p++] & 1);
      }
      const k = Math.min(n, Math.floor((parts[i][1] - p) / (wide ? 2 : 1)));
      if (k <= 0) return;
      text += chars(p, k, wide);
      p += k * (wide ? 2 : 1);
      n -= k;
    }
    skip(runs * 4 + extra);
    out.push(text);
  }
}

/** Finds the workbook inside the little disk and joins its blocks back together. */
function workbook(b: Uint8Array): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), big = 1 << v.getUint16(30, true), small = 1 << v.getUint16(32, true), u = (at: number) => v.getUint32(at, true);
  const block = (n: number) => (n + 1) * big, LAST = 0xfffffffa;
  const fatBlocks: number[] = [];
  for (let i = 0; i < 109; i++) if (u(76 + i * 4) < LAST) fatBlocks.push(u(76 + i * 4));
  for (let n = u(68), k = 0; n < LAST && k < 1000; k++) { for (let i = 0; i < big / 4 - 1; i++) { const x = u(block(n) + i * 4); if (x < LAST) fatBlocks.push(x); } n = u(block(n) + big - 4); }
  const next = (n: number) => u(block(fatBlocks[Math.floor(n / (big / 4))]) + (n % (big / 4)) * 4);
  const chain = (n: number, step: (n: number) => number) => { const all: number[] = []; while (n < LAST && all.length < 100_000) { all.push(n); n = step(n); } return all; };
  const join = (list: Uint8Array[]) => { const all = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of list) { all.set(x, p); p += x.length; } return all; };
  const load = (n: number) => join(chain(n, next).map((x) => b.subarray(block(x), block(x) + big)));
  const folder = load(u(48)), fv = new DataView(folder.buffer);
  const entry = (i: number) => ({ name: new TextDecoder("utf-16le").decode(folder.subarray(i, i + Math.max(0, fv.getUint16(i + 64, true) - 2))), start: fv.getUint32(i + 116, true), size: fv.getUint32(i + 120, true) });
  const all = Array.from({ length: folder.length / 128 }, (_, i) => entry(i * 128)), book = all.find((x) => x.name === "Workbook") ?? all.find((x) => x.name === "Book");
  if (!book) throw new Error("no workbook");
  if (book.size >= u(56)) return load(book.start).slice(0, book.size);
  const mini = load(all[0].start), table = load(u(60)), tv = new DataView(table.buffer);
  return join(chain(book.start, (n) => tv.getUint32(n * 4, true)).map((x) => mini.subarray(x * small, (x + 1) * small))).slice(0, book.size);
}
