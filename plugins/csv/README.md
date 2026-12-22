# @awni/mdplus-plugin-csv

Turns ```` ```csv ```` and ```` ```tsv ```` blocks in [mdplus](https://github.com/Awni00/mdplus) notes
into tables, from the block's own rows or from a data file. No dependencies.

```bash
mdplus plugin add csv
```

````markdown
```csv {file=results/sweep.csv}
```

: Test accuracy over the learning-rate sweep {#tab:sweep}
````

- **From a file:** `{file=path}`, from the note's folder. The page updates when the file changes.
- **Header:** the first row, unless `{header=false}`.
- **Separator:** a comma (a tab for ```` ```tsv ````), or `{sep=;}`, `{sep=tab}`.
- **Numbers:** a column of numbers is right-aligned, in figures of one width.
- **Caption:** a `: Caption {#tab:x}` line after the block makes it a numbered table, as for a
  Markdown table. Quoted fields (`"a, b"`, `""` for a quote) work as in RFC 4180.
