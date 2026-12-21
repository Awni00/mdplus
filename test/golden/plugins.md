# Plugins

A drawn block with a caption is a figure (@fig:shout), one without is a plain drawing:

```upper
hello & <world>
```

: A shouted greeting {#fig:shout}

```upper
no caption
```

A table from a plugin whose kind is tab (@tab:pairs), captioned above:

```rows
x, y
1, 2
```

: Pairs {#tab:pairs}

The source instead of the drawing:

```upper {.code}
shown as code
```

A captioned code listing, which nothing draws (@fig:listing):

```python
print("hi")
```

: A listing {#fig:listing}

With nothing drawing it, a tab: label makes a table (@tab:listing):

```text
a b
```

: A table of text {#tab:listing}

A plugin that loads first:

```slow
abc
```

Inside a callout and a list item:

> [!note] Drawn
> ```slow
> in a callout
> ```

- An item

  ```slow
  in a list
  ```
