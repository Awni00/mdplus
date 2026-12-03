# mdplus preview

Adds the mdplus Markdown plugins and stylesheet to VS Code's built-in Markdown preview:
math with your project's macros (from `.mdplus/config.yaml` or `mdplus.yaml`), theorem-like
blocks, callouts, `@type:key` cross-references and citations.

The preview keeps VS Code's scroll sync and live updates; the page shell differs from
`mdplus render` (no title block or ToC sidebar). For the exact page, run `mdplus serve` and
open the URL in the Simple Browser.

## Comments

Comments (`{==text==}{>>@name: comment<<}`) show in the preview as a highlight with the thread
on a card below the paragraph. **mdplus: Add comment** (`Cmd+Alt+M` / `Ctrl+Alt+M`, also in the
editor's context menu) wraps the selection and puts the cursor in the comment; with no selection
it inserts a comment at the cursor. The name comes from the `mdplus.author` setting, or your
user name.

## Conflicts with other preview extensions

Other extensions can render the same syntax in the preview. mdplus takes precedence and
switches off only their overlapping rules:

| Extension | Rules switched off | Syntax |
|---|---|---|
| VS Code Markdown Math (built in) | `math_block`, `math_inline`, `math_inline_block`, `math_inline_bare_block` | `$...$`, `$$...$$` |
| MyST Markdown | `math_block`, `math_inline`, `colon_fence`, `convert_front_matter` | math, `:::` blocks, front matter |
| Markdown Obsidian Alert | `admonition_from_blockquote`, `admonition_line_offset`, `admonition_numbering` | `> [!note]` callouts |

Their other features keep working. Front matter is never shown (it holds settings); a
front-matter `title` becomes the title block.

If the preview still looks wrong, **Developer: Show Running Extensions** lists the active
extensions; look for others that contribute Markdown preview plugins.
