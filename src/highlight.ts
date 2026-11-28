// Lazy code highlighting: highlight.js is required on first use only.
import path from "node:path";
import { assetDir, esc } from "./types.js";

declare const require: (id: string) => any;
let hljs: any = null;

export function highlight(code: string, lang: string): string {
  lang = lang.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!lang || lang === "mermaid" || lang === "text") return "";
  hljs ??= require(path.join(assetDir(), "hljs.cjs")).default;
  if (!hljs.getLanguage(lang)) return "";
  try { return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; }
  catch { return esc(code); }
}
