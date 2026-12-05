#!/usr/bin/env python3
"""Check the built Pages deliverables before deployment."""
from pathlib import Path
import sys

root = Path(sys.argv[1] if len(sys.argv) > 1 else 'public')
files = [(p.relative_to(root), p.stat().st_size) for p in root.rglob('*') if p.is_file()]
used = sum(size for _, size in files)
print(f'Pages: {len(files):,} files · {used / 1024**2:.1f} MiB')
large = [(name, size) for name, size in files if size > 25 * 1024**2]
for name, size in large:
    print(f'Cloudflare Pages single-file limit exceeded: {name} ({size:,} B)', file=sys.stderr)
if not files or large or used >= 1_000_000_000 or len(files) > 20_000:
    sys.exit('Site build was not deployed: Pages size or file count is outside the shared limits.')
