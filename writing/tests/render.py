"""Local Hugo fixtures only. No publishing credentials or remote API."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as work:
    root = Path(work)
    for name in ['content', 'data', 'themes', 'assets', 'static']:
        shutil.copytree(repo / name, root / name)
    shutil.copy2(repo / 'hugo.yaml', root)
    for style in ['grid', 'horizontal', 'fullscreen', 'feature', 'inherit', 'archived', 'draft']:
        (root / 'content/posts' / f'check-{style}.md').write_text(f'''---
title: check-{style}|line<br>end
date: 2026-12-10T12:00:00+08:00
draft: {str(style == "draft").lower()}
archived: {str(style == "archived").lower()}
card_style: {style if style not in ["draft", "archived"] else "inherit"}
background: /header.png
cover:
  image: /cover.png
  video: /movie.mp4
---

## Test

{{{{< audio src="/test.mp3" caption="audio-body" >}}}}

{{{{< video src="/clip.mp4" poster="/poster.png" caption="video-body" >}}}}
''')
    subprocess.run(['hugo','--minify','--cacheDir',str(root / 'cache')], cwd=root, check=True,
                   env={**os.environ, 'HUGO_RESOURCEDIR': str(root / 'resources')})
    site = root / 'public'
    home = (site / 'index.html').read_text()
    home += ''.join(page.read_text() for page in site.glob('page/*/index.html'))
    assert 'check-archived' not in home and 'check-draft' not in home
    assert not (site / 'posts/check-draft/index.html').exists()
    archived = (site / 'posts/check-archived/index.html').read_text()
    for token in ['此文章已归档', '/header.png', '/test.mp3','/clip.mp4','/poster.png','audio-body','video-body']:
        assert token in archived,token
    for style in ['grid','horizontal','fullscreen','feature','inherit']:
        assert 'check-'+style in home,style
    for variant in ['grid','horizontal','fullscreen','feature']:
        assert 'data-variant='+variant in home,variant
    assert '/movie.mp4' in home
    print('PASS Hugo draft, archive, cards, header, audio and video')
