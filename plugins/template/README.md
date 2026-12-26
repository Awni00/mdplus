# mdplus-plugin-shout

Draws ```` ```shout ```` blocks in [mdplus](https://github.com/Awni00/mdplus) notes: the text in
bold capitals.

````markdown
```shout {size=2}
read this first
```

: The one rule {#fig:rule}
````

- **Size:** `{size=2}` is twice the size of the text; the default is 1. It must be a positive number.
- **Lines:** each line of the block is a line of the drawing. An empty line gets a warning.
- **Limits:** plain text only; Markdown and math inside the block are not rendered.

## Making it your own

This folder is a template. Copy it, rename the package and the language in `package.json`, and
install your copy (it is linked, so your edits count):

```bash
mdplus plugin add ./my-plugin
```

The comments in `index.mjs` explain each part, and
[docs/plugins.md](https://github.com/Awni00/mdplus/blob/main/docs/plugins.md) has the contract. In
your copy, delete this section and describe your own blocks above: `mdplus plugin guide` prints
this file to people and agents who want to write them.
