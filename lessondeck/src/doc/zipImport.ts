import type JSZip from "jszip";
import { decodeHtml } from "./html";
import { byName, classifyFile, extOf } from "./importKinds";
import { baseName } from "./media";

// 묶음 파일(.zip) 넣기 (v0.82, SPEC 5장 "묶음 파일"): HTML이 있으면 웹앱 폴더로 보고 한 파일로 합치고, 없으면 안의 파일들을 순서대로

/** 풀었을 때 이보다 크면 넣지 않는다 (태블릿 메모리 보호) */
const MAX_TOTAL = 600 * 1024 * 1024;
const MAX_FILES = 500;

export type ZipContents = { web: File } | { files: File[] };

/** 압축에 섞여 드는 것 (맥·윈도우가 만든 숨은 파일) */
const JUNK = /(?:^|\/)(?:__MACOSX\/|\.|Thumbs\.db$|desktop\.ini$)/i;

export async function readZip(file: Blob, name: string): Promise<ZipContents> {
  const { default: Zip } = await import("jszip");
  let zip: JSZip;
  try {
    zip = await Zip.loadAsync(file, { decodeFileName: (b) => decodeName(b as Uint8Array) });
  } catch {
    throw new Error("압축 파일을 열지 못했습니다 (암호가 걸렸거나 깨진 파일일 수 있습니다)");
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir && !JUNK.test(f.name));
  if (!entries.length) throw new Error("빈 압축 파일입니다");
  if (entries.length > MAX_FILES) throw new Error(`파일이 너무 많은 압축 파일입니다 (${entries.length}개)`);
  let total = 0;
  const read = async (path: string): Promise<Uint8Array<ArrayBuffer>> => {
    const bytes = new Uint8Array(await zip.files[path].async("arraybuffer"));
    total += bytes.length;
    if (total > MAX_TOTAL) throw new Error("압축을 풀면 너무 큰 파일입니다");
    return bytes;
  };

  const home = mainHtml(entries.map((e) => e.name));
  if (home) {
    const html = await bundleHtml(home, new Set(entries.map((e) => e.name)), read);
    return { web: new File([html], `${baseName(name)}.html`, { type: "text/html;charset=utf-8" }) };
  }
  const files: File[] = [];
  for (const e of entries.map((x) => x.name).sort(byName)) {
    const kind = classifyFile({ name: e }).kind;
    if (!kind || kind === "zip" || kind === "project") continue;
    files.push(new File([await read(e)], e.split("/").pop()!, { type: MIME[extOf(e)] ?? "" }));
  }
  if (!files.length) throw new Error("압축 파일 안에 넣을 수 있는 파일이 없습니다");
  return { files };
}

/** 이름이 UTF-8이 아니면 한글 윈도우(cp949)로 */
export function decodeName(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/** 웹앱의 첫 화면: 가장 위 폴더의 index.html, 없으면 하나뿐인 HTML */
export function mainHtml(names: string[]): string | null {
  const htmls = names.filter((n) => /\.html?$/i.test(n)).sort((a, b) => a.split("/").length - b.split("/").length || byName(a, b));
  return htmls.find((n) => /(?:^|\/)index\.html?$/i.test(n)) ?? (htmls.length === 1 ? htmls[0] : null);
}

const MIME: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  html: "text/html",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  avif: "image/avif",
  bmp: "image/bmp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  pdf: "application/pdf",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  txt: "text/plain",
  csv: "text/csv",
  wasm: "application/wasm",
};

/** 상대 주소 → 압축 안의 경로 (바깥 주소·data:·#이면 null) */
export function resolvePath(from: string, ref: string, has: (path: string) => boolean): string | null {
  const clean = ref.trim().split(/[?#]/)[0];
  if (!clean || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(clean)) return null;
  const dir = from.split("/").slice(0, -1);
  let raw = clean;
  try {
    raw = decodeURIComponent(clean);
  } catch {
    // 풀 수 없는 %는 그대로
  }
  const parts = raw.startsWith("/") ? [] : [...dir];
  // "/js/app.js"는 웹앱 폴더(첫 화면이 있는 곳)가 뿌리
  if (raw.startsWith("/")) parts.push(...dir);
  for (const p of raw.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") parts.pop();
    else parts.push(p);
  }
  const path = parts.join("/");
  return has(path) ? path : null;
}

function dataUrl(bytes: Uint8Array, mime: string): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/**
 * HTML 하나로 합치기: 상대 주소의 스타일시트·스크립트는 글로, 그림·소리·글꼴은 data: 주소로 안에 넣는다.
 * 스크립트가 실행 중에 찾는 파일(fetch("data.json"), img.src = "a.png")은 주소표를 심어 둔 작은 스크립트가 바꿔 준다.
 */
export async function bundleHtml(home: string, names: Set<string>, read: (path: string) => Promise<Uint8Array>): Promise<string> {
  const has = (p: string) => names.has(p);
  const text = async (p: string) => new TextDecoder().decode(await read(p));
  const urls = new Map<string, string>();
  const asUrl = async (p: string): Promise<string> => {
    let u = urls.get(p);
    if (!u) {
      u = dataUrl(await read(p), MIME[extOf(p)] ?? "application/octet-stream");
      urls.set(p, u);
    }
    return u;
  };
  const css = async (path: string, depth = 0): Promise<string> => {
    let out = await text(path);
    if (depth < 4)
      out = await replaceAsync(out, /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*([^;]*);/gi, async (all, ref, media) => {
        const p = resolvePath(path, ref, has);
        if (!p) return all;
        const inner = await css(p, depth + 1);
        return media.trim() ? `@media ${media.trim()} {\n${inner}\n}` : inner;
      });
    return replaceAsync(out, /url\(\s*(["']?)([^"')]+)\1\s*\)/gi, async (all, _q, ref) => {
      const p = resolvePath(path, ref, has);
      return p ? `url("${await asUrl(p)}")` : all;
    });
  };

  let html = decodeHtml(new Uint8Array(await read(home)).buffer as ArrayBuffer);
  html = await replaceAsync(html, /<link\b[^>]*>/gi, async (tag) => {
    if (!/\brel\s*=\s*["']?[^"'>]*stylesheet/i.test(tag)) return tag;
    const p = resolvePath(home, attr(tag, "href") ?? "", has);
    if (!p) return tag;
    const media = attr(tag, "media");
    return `<style${media ? ` media="${media.replace(/"/g, "&quot;")}"` : ""}>\n${(await css(p)).replace(/<\/style/gi, "<\\/style")}\n</style>`;
  });
  html = await replaceAsync(html, /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, async (all, attrs) => {
    const p = resolvePath(home, attr(`<s ${attrs}>`, "src") ?? "", has);
    if (!p) return all;
    // 모듈은 서로 부르는 파일이 있을 수 있어 주소로, 보통 스크립트는 글로 (defer·async는 글이면 뜻이 없어 끝으로 미루는 것만 지킨다)
    if (/\btype\s*=\s*["']?module/i.test(attrs)) return `<script type="module" src="${await asUrl(p)}"></script>`;
    const body = (await text(p)).replace(/<\/script/gi, "<\\/script");
    return /\bdefer\b/i.test(attrs) ? `<script type="module">\n(0,eval)(${JSON.stringify(body).replace(/<\/script/gi, "<\\/script")});\n</script>` : `<script>\n${body}\n</script>`;
  });
  // 그림·소리·동영상·아이콘 (src·poster·href)
  html = await replaceAsync(html, /<(?:img|audio|video|source|image|input|embed|link|track)\b[^>]*>/gi, async (tag) =>
    replaceAsync(tag, /\b(src|poster|href|xlink:href)\s*=\s*(["'])([^"']+)\2/gi, async (all, name, q, ref) => {
      const p = resolvePath(home, ref, has);
      return p ? `${name}=${q}${await asUrl(p)}${q}` : all;
    }),
  );
  html = await replaceAsync(html, /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, async (_all, open, body, close) =>
    `${open}${await replaceAsync(body, /url\(\s*(["']?)([^"')]+)\1\s*\)/gi, async (u, _q, ref) => {
      const p = resolvePath(home, ref, has);
      return p ? `url("${await asUrl(p)}")` : u;
    })}${close}`,
  );

  // 실행 중에 찾을 수 있는 나머지 파일: 상대 경로 → data: 주소
  const dir = home.includes("/") ? home.slice(0, home.lastIndexOf("/") + 1) : "";
  const table: Record<string, string> = {};
  for (const n of names) {
    if (n === home || !n.startsWith(dir) || !(extOf(n) in MIME) || /\.(?:html?|css|m?js)$/i.test(n)) continue;
    table[n.slice(dir.length)] = await asUrl(n);
  }
  if (Object.keys(table).length) {
    const boot = `<script>${RUNTIME.replace("__TABLE__", () => JSON.stringify(table).replace(/</g, "\\u003c"))}</script>`;
    html = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (h) => h + boot) : boot + html;
  }
  return html;
}

/** 상대 주소로 파일을 찾는 스크립트를 위한 주소표 (fetch · XMLHttpRequest · img/audio/video의 src) */
const RUNTIME = `(function(t){
function f(u){if(typeof u!=="string")return u;var c=u.split(/[?#]/)[0].replace(/^\\.?\\//,"");try{c=decodeURIComponent(c)}catch(e){}return Object.prototype.hasOwnProperty.call(t,c)?t[c]:u}
var F=window.fetch;if(F)window.fetch=function(u,o){return F.call(window,f(u),o)};
var O=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=f(u);return O.apply(this,arguments)};
[["HTMLImageElement","src"],["HTMLMediaElement","src"],["HTMLSourceElement","src"]].forEach(function(p){var C=window[p[0]];if(!C)return;var d=Object.getOwnPropertyDescriptor(C.prototype,p[1]);if(!d||!d.set)return;Object.defineProperty(C.prototype,p[1],{configurable:true,enumerable:true,get:d.get,set:function(v){d.set.call(this,f(v))}})});
var A=window.Audio;if(A){window.Audio=function(u){return u===undefined?new A():new A(f(u))};window.Audio.prototype=A.prototype}
})(__TABLE__);`;

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3]).replace(/&amp;/g, "&") : null;
}

async function replaceAsync(s: string, re: RegExp, fn: (...m: string[]) => Promise<string>): Promise<string> {
  const found = [...s.matchAll(re)];
  if (!found.length) return s;
  let out = "";
  let at = 0;
  for (const m of found) {
    out += s.slice(at, m.index) + (await fn(...(m as unknown as string[])));
    at = m.index + m[0].length;
  }
  return out + s.slice(at);
}
