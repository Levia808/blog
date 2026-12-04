# Levia Color Emoji

The site prefers the installed Apple Color Emoji. Other compatible browsers use
two self-hosted, transparent COLRv1 webfonts; older browsers use their system
emoji. The underlying content remains Unicode text and can be copied or edited.

- Everyday standalone emoji use [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji)
  Color SVGs from revision `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc` (MIT).
- Other emoji, including all joined sequences, use the unchanged outlines and
  shaping tables of [Noto Color Emoji](https://github.com/googlefonts/noto-emoji)
  `2D/fonts/Noto-COLRv1.ttf` from revision `99701e07d3d1fe1bdbcdb14964547f0fd592966f`
  (SIL OFL 1.1), repackaged as WOFF2.
- [Unicode Emoji 17.0](https://www.unicode.org/Public/17.0.0/emoji/emoji-test.txt)
  defines coverage. [Unicode terms of use](https://www.unicode.org/terms_of_use.html).

The Fluent face never claims a code point used inside a multi-code-point
sequence. Families, skin-tone combinations and flags need a single face to
shape as one glyph. The fonts load only when the browser needs their glyphs.
No Apple artwork is redistributed.

## Rebuild

Use the revisions and Unicode data above. From the repository root, with the
Python virtual environment activated:

```sh
python -m pip install nanoemoji==0.16.0 fonttools==4.69.1 brotli==1.2.1 uharfbuzz==0.57.0 ninja
python scripts/build-emoji-font.py /path/to/fluentui-emoji /path/to/Noto-COLRv1.ttf \
  /path/to/emoji-test.txt static/fonts/emoji
```

The script verifies every fully qualified sequence and regenerates the CSS
ranges. For a Unicode upgrade, also update the asset filenames and stylesheet
query version so cached PWA pages can pick up the new assets.
