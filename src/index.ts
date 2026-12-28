// Library entry: used by the tests and by anything embedding mdplus.
export { render, renderFile, makeContext, prepare } from "./render.js";
export { loadPlugins, prefixIds, parseInfo as parseFenceInfo, pluginsDir } from "./plugins.js";
export type { Block, Drawn, PluginModule } from "./plugins.js";
export type { RenderOptions, RenderResult } from "./render.js";
export { mdplusPlugin, markdown } from "./markdown.js";
export { splice } from "./include.js";
export type { Spliced } from "./include.js";
export { resolveSettings, findConfig, globToRegExp } from "./config.js";
export { convertSty, loadMacros } from "./macros.js";
export { parseBib } from "./bib.js";
export type { Diag, Settings, Thread } from "./types.js";
export { rootOf } from "./page.js";
export { crumbs, landing, noteIndex, projectOf } from "./notes.js";
export type { Note, NoteIndex } from "./notes.js";
export { clearMathCache } from "./math.js";
export { mathWidth } from "./mathwidth.js";
export { applyEdit, changeOf } from "./annotate.js";
export type { Edit, Piece } from "./annotate.js";
