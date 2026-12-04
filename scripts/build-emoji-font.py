#!/usr/bin/env python3
"""Rebuild the emoji webfonts from pinned sources (see static/fonts/emoji/README.md)."""
import argparse
import io
import json
import subprocess
import sys
import tempfile
from itertools import groupby
from pathlib import Path

import uharfbuzz as hb
from fontTools.ttLib import TTFont


def qualified_sequences(emoji_test):
    return [tuple(int(cp, 16) for cp in line.split(';', 1)[0].split())
            for line in emoji_test.read_text().splitlines()
            if not line.startswith('#') and '; fully-qualified' in line]


def fluent_standalones(fluent, sequences):
    # Overriding any joined component with a different face can split its ligature.
    eligible = {parts[0] for parts in sequences if len(parts) == 1}
    eligible -= {cp for parts in sequences if len(parts) > 1 for cp in parts}
    glyphs = {}
    for entry in sorted((fluent / 'assets').glob('*/metadata.json')):
        codepoints = [int(cp, 16) for cp in json.loads(entry.read_text()).get('unicode', '').split()
                      if int(cp, 16) != 0xFE0F]
        if len(codepoints) != 1 or codepoints[0] not in eligible:
            continue
        cp = codepoints[0]
        if not (0x1F600 <= cp <= 0x1F64F or 0x1F900 <= cp <= 0x1F9FF or 0x1FA70 <= cp <= 0x1FAFF):
            continue
        for directory in ('Color', 'Default/Color'):
            svg = next(iter(sorted((entry.parent / directory).glob('*.svg'))), None)
            if svg and b'<mask' not in svg.read_bytes():
                glyphs[cp] = svg
    return glyphs


def to_woff2(source, output):
    with TTFont(source, recalcTimestamp=False) as font:
        font.flavor = 'woff2'
        font.save(output)


def verify_shaping(font_path, sequences):
    with TTFont(font_path) as font:
        colored = {font.getGlyphID(record.BaseGlyph)
                   for record in font['COLR'].table.BaseGlyphList.BaseGlyphPaintRecord}
        sfnt = io.BytesIO()
        font.flavor = None
        font.save(sfnt)
    face = hb.Font(hb.Face(sfnt.getvalue()))
    for sequence in sequences:
        buffer = hb.Buffer()
        buffer.add_codepoints(list(sequence))
        buffer.guess_segment_properties()
        hb.shape(face, buffer)
        glyphs = [g.codepoint for g, pos in zip(buffer.glyph_infos, buffer.glyph_positions) if pos.x_advance]
        if len(glyphs) != 1 or glyphs[0] not in colored:
            label = ' '.join(f'U+{cp:X}' for cp in sequence)
            raise ValueError(f'Incorrect color glyph for {label}: {glyphs}')
    print(f'{font_path.name}: verified {len(sequences)} emoji sequences')


def css_face(filename, codepoints):
    ranges = []
    for _, group in groupby(enumerate(sorted(codepoints)), lambda pair: pair[1] - pair[0]):
        values = [value for _, value in group]
        ranges.append(f'U+{values[0]:04X}' + (f'-{values[-1]:04X}' if len(values) > 1 else ''))
    range_lines = ',\n    '.join(', '.join(ranges[i:i+6]) for i in range(0, len(ranges), 6))
    return f'''@font-face {{
  font-family: "Levia Color Emoji";
  src: url("{filename}") format(woff2) tech(color-COLRv1);
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  unicode-range:
    {range_lines};
}}
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('fluent', 'noto_colrv1', 'emoji_test', 'output'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    qualified = qualified_sequences(args.emoji_test)
    normalized = [tuple(cp for cp in sequence if cp != 0xFE0F) for sequence in qualified]
    glyphs = fluent_standalones(args.fluent.resolve(), normalized)
    if not glyphs:
        raise ValueError('No eligible Fluent source art')
    noto_file, fluent_file = 'noto-color-emoji-17.woff2', 'levia-fluent-emoji-17.woff2'

    with tempfile.TemporaryDirectory(prefix='levia-emoji-') as scratch:
        folder = Path(scratch)
        for cp, svg in sorted(glyphs.items()):
            (folder / f'emoji_u{cp:04x}.svg').symlink_to(svg)
        subprocess.run(['nanoemoji', '--noexec_ninja', '--color_format=glyf_colr_1',
                        '--family=Levia Fluent Emoji', '--output_file=LeviaColorEmoji.ttf',
                        '--width=1100', '--ascender=900', '--descender=-224', '--ignore_reuse_error',
                        *sorted(str(path) for path in folder.glob('*.svg'))], cwd=folder, check=True)
        build = folder / 'build'
        subprocess.run(['ninja', 'LeviaColorEmoji.fea'], cwd=build, check=True)
        # The COLRv1 writer in nanoemoji 0.16 does not use the shared SVG parts cache.
        subprocess.run([sys.executable, '-m', 'nanoemoji.write_font', '--config_file=LeviaColorEmoji.toml',
                        '--fea_file=LeviaColorEmoji.fea', '--glyphmap_file=LeviaColorEmoji.glyphmap'],
                       cwd=build, check=True)
        args.output.mkdir(parents=True, exist_ok=True)
        to_woff2(args.noto_colrv1, args.output / noto_file)
        to_woff2(build / 'LeviaColorEmoji.ttf', args.output / fluent_file)
        verify_shaping(args.output / noto_file, qualified)
        verify_shaping(args.output / fluent_file, [(cp,) for cp in glyphs])

    all_codepoints = {cp for sequence in qualified for cp in sequence}
    css = '/* Generated by scripts/build-emoji-font.py. */\n' + css_face(noto_file, all_codepoints)
    css += '\n/* The later face overrides standalone glyphs only. */\n' + css_face(fluent_file, glyphs.keys())
    css += '\n:root {\n  --font-emoji: "Apple Color Emoji", "Levia Color Emoji", "Segoe UI Emoji", "Noto Color Emoji";\n}\n'
    (args.output / 'emoji.css').write_text(css)


if __name__ == '__main__':
    main()
