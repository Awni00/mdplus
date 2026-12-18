// Library entry: used by the tests and by anything embedding mdplus.
export { render, renderFile, makeContext } from "./render.js";
export type { RenderOptions, RenderResult } from "./render.js";
export { mdplusPlugin, markdown } from "./markdown.js";
export { splice } from "./include.js";
export type { Spliced } from "./include.js";
export { resolveSettings, findConfig, globToRegExp } from "./config.js";
export { convertSty, loadMacros } from "./macros.js";
export { parseBib } from "./bib.js";
export type { Diag, Settings, Thread } from "./types.js";
export { rootOf } from "./page.js";
export { clearMathCache } from "./math.js";
export { applyEdit, changeOf } from "./annotate.js";
export type { Edit, Piece } from "./annotate.js";
