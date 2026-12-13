import { build } from 'esbuild'
import fs from 'node:fs'
import { parse } from 'yaml'
const outdir = '../static/admin-cms/writing'
const config = parse(fs.readFileSync('../static/admin-cms/config.yml', 'utf8'))
const globalStyle = parse(fs.readFileSync('../data/cards.yaml', 'utf8')).style
const result = await build({
  entryPoints: ['src/start.js', 'src/workspace.css'],
  outdir,
  format: 'esm',
  target: 'es2022',
  bundle: true,
  minify: true,
  splitting: true,
  metafile: true,
  chunkNames: 'chunks/[name]-[hash]',
  define: { 'process.env.NODE_ENV': '"production"', GLOBAL_CARD: JSON.stringify(globalStyle) },
  legalComments: 'eof',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  logLevel: 'warning',
})
if (
  !config.collections
    .find((c) => c.name === 'posts')
    ?.fields.some((f) => f.name === 'body' && f.widget === 'markdown')
)
  throw Error('请先核对 posts 配置')
for (const name of fs.readdirSync(outdir + '/chunks')) {
  const file = outdir + '/chunks/' + name
  if (/^[\w-]+-[A-Z0-9]{8}\.js$/.test(name) && !result.metafile.outputs[file]) fs.unlinkSync(file)
}
console.log(
  Object.keys(result.metafile.outputs).length,
  'files',
  Object.values(result.metafile.outputs).reduce((s, v) => s + v.bytes, 0),
  'bytes',
)

// Sveltia 5.7.5 has no public API for the backup key or completion event.
// Adapt only the emitted copy. Refuse a version change until this seam is reviewed.
import { createHash } from 'node:crypto'
const cms = 'node_modules/@sveltia/cms'
const bundle = fs.readFileSync(cms + '/dist/sveltia-cms.js', 'utf8')
if (
  createHash('sha256').update(bundle).digest('hex') !==
  '84bb459270eb1004207c830f55efa6129559e74e65b564a42d866f0a7ab3dbc8'
)
  throw Error('Review CMS backup adapter')
const scoped = bundle
  .replace('new n5(e,`draft-backups`', 'new n5(e+":"+window.writingOwner,`draft-backups`')
  .replace(
    'await sY?.put(o)',
    'await sY?.put(o),window.dispatchEvent(new CustomEvent("writing:backup",{detail:{collection:t,slug:a}}))',
  )
fs.mkdirSync(outdir + '/cms', { recursive: true })
fs.writeFileSync(outdir + '/cms/sveltia-cms.js', scoped)
fs.copyFileSync(cms + '/LICENSE.txt', outdir + '/cms/LICENSE.txt')
fs.cpSync(cms + '/dist/chunks', outdir + '/cms/chunks', {
  recursive: true,
  filter: (file) => !file.endsWith('.map'),
})

const packages = new Set()
for (const output of Object.values(result.metafile.outputs))
  for (const [input, used] of Object.entries(output.inputs)) {
    if (!input.startsWith('node_modules/') || !used.bytesInOutput) continue
    const folder = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)[0]
    packages.add(folder)
  }
const notices = []
for (const dir of [...packages].sort()) {
  const pkg = JSON.parse(fs.readFileSync(dir + '/package.json'))
  const file = fs.readdirSync(dir).find((f) => /^licen[cs]e(?:\.|$)/i.test(f))
  const notice =
    file && fs.statSync(dir + '/' + file).isFile()
      ? fs.readFileSync(dir + '/' + file, 'utf8')
      : pkg.homepage || ''
  notices.push(pkg.name + ' ' + pkg.version + ' · ' + pkg.license + '\n' + notice)
}
fs.writeFileSync(outdir + '/NOTICES.txt', notices.join('\n\n'))
