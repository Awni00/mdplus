# mdplus preview

Install or update with `mdplus vscode` (the extension ships with the `@awni/mdplus` npm package; for
another editor, `mdplus vscode --editor cursor`).

Adds the mdplus Markdown plugins and stylesheet to VS Code's built-in Markdown preview:
math with your project's macros (from `.mdplus/config.yaml` or `mdplus.yaml`), theorem-like
blocks, callouts, `@type:key` cross-references and citations.

The built-in preview keeps VS Code's scroll sync and live updates; its width and layout are
VS Code's, not those of the page `mdplus render` writes.

## The mdplus preview panel

**mdplus: Open preview to the side** (the book button in a Markdown editor's title bar, or
`Cmd+Alt+V` / `Ctrl+Alt+V`) opens a panel with exactly the page `mdplus render` writes: title block, ToC sidebar, and comment
cards in the margin when the panel is wide enough.

- It shows the document as it stands in the editor, saved or not, and updates as you type,
  and when the config, a macro file, the bibliography or a theme stylesheet changes.
- The editor and the page scroll together; a double click on the page moves the editor's
  cursor to that line.
- Light or dark follows the VS Code theme.
- Links within the page work; web links open in the browser, links to local files in VS Code.
- One panel per document. Scripts in a note's own HTML do not run in the panel.

The same page is also an editor of its own: **Reopen Editor With... → mdplus Preview** shows it
in the note's tab, in place of the text editor, and **Set Default for '\*.md'** there makes it
what opens for every Markdown file. Reopen with **Text Editor** to edit, or double-click the page
to open the text beside it.

To put the panel on VS Code's own preview shortcut, add this to `keybindings.json`:

```json
{ "key": "cmd+k v", "command": "mdplus.openPreview", "when": "editorLangId == markdown" }
```

## Comments

Comments (`{==text==}{>>@name: comment<<}`) show in the built-in preview as a highlight with
the thread on a card below the paragraph. **mdplus: Add comment** (`Cmd+Alt+M` / `Ctrl+Alt+M`,
also in the editor's context menu) wraps the selection and puts the cursor in the comment; with
no selection it inserts a comment at the cursor. The name comes from the `mdplus.author`
setting, or your user name.

In the mdplus preview panel you can also comment on the page itself, as on a page shown by
`mdplus serve`: select text and press **Comment**; point at a card for **Reply** and
**Resolve**, and at a comment for **Edit** (your own) and **Delete**. Each is an ordinary edit of the document, which you can undo and which is
written when you save.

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
