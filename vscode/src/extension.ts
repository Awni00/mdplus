// VS Code extension: adds the mdplus markdown-it plugins to the built-in Markdown preview.
// Settings come from the same config discovery as the CLI, per previewed document.
import fs from "node:fs";
import * as vscode from "vscode";
import { mdplusPlugin } from "../../src/markdown.js";
import { makeContext } from "../../src/render.js";

// Rules of other preview plugins that render the same syntax as mdplus; mdplus takes precedence
// (listed in the README): VS Code's math (markdown.math.enabled) and MyST's math, ::: fences and
// front matter; Obsidian alerts' callouts. Other features of those extensions are untouched.
const OVERLAPS = {
  block: ["math_block", "colon_fence", "admonition_from_blockquote"],
  inline: ["math_inline", "math_inline_block", "math_inline_bare_block"],
  core: ["convert_front_matter", "admonition_line_offset", "admonition_numbering"],
};

// VS Code parses with env.currentDocument unset (it is only set when rendering), so the note
// is found among the open documents by its text; the active editor is the fallback.
function documentPath(env: any, src: string): string {
  if (env?.currentDocument?.fsPath) return env.currentDocument.fsPath;
  const doc = vscode.workspace.textDocuments.find((d) => d.languageId === "markdown" && d.getText() === src);
  return doc?.uri.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath ?? "";
}

export function activate() {
  return {
    extendMarkdownIt(md: any) {
      // Other extensions add their rules after this one, so overlapping rules are switched off
      // just before each parse (cheap: disable() is a no-op for rules already off or absent).
      const parse = md.parse.bind(md);
      md.parse = (src: string, env: any) => {
        md.block.ruler.disable(OVERLAPS.block, true);
        md.inline.ruler.disable(OVERLAPS.inline, true);
        md.core.ruler.disable(OVERLAPS.core, true);
        return parse(src, env);
      };
      md.use(mdplusPlugin, {
        resolve(env: any, src: string) {
          if (!env || env.mdplus) return;
          env.mdplus = makeContext(documentPath(env, src), src, { images: "link", fragment: true }).ctx;
        },
      });
      // A project theme (theme.css in the config) is applied with an inline <style>.
      md.core.ruler.push("mdplus_theme", (state: any) => {
        const css = (state.env?.mdplus?.settings.theme.css ?? []).map((f: string) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } }).join("\n");
        if (state.inlineMode || !css.trim()) return;
        const t = new state.Token("html_block", "", 0);
        t.content = `<style>\n${css}\n</style>\n`;
        state.tokens.unshift(t);
      });
      return md;
    },
  };
}

export function deactivate() {}
