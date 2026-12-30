// Bundle only the inspector. The main game's Vite entry and dist/ stay untouched.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const output = process.argv[2]
assert(output?.endsWith('.html'), 'Pass the destination .html file as the sole argument')
const root = new URL('../../', import.meta.url)
const read = (file) => readFileSync(new URL(file, root))
const embed = (file, type) => 'data:' + type + ';base64,' + read(file).toString('base64')

const bundle = await build({
  root: fileURLToPath(root),
  configFile: false,
  publicDir: false,
  build: {
    write: false,
    minify: true,
    lib: {
      entry: fileURLToPath(new URL('studio.js', import.meta.url)),
      name: 'LIonTune',
      formats: ['iife'],
      fileName: 'studio',
    },
  },
})
const result = Array.isArray(bundle) ? bundle[0] : bundle
const chunks = result.output.filter((entry) => entry.type === 'chunk')
assert.equal(chunks.length, 1)
const code = chunks[0].code
  .replace('/models/concept-01.glb', () => embed('public/models/concept-01.glb', 'model/gltf-binary'))
  .replace(/<\/script/gi, '<\\/script')
assert(code.includes('data:model/gltf-binary;base64,'))
const html = read('preview/sedan/index.html').toString()
  .replace('<meta charset="utf-8" />', () => `<meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; connect-src data: blob:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
    <!--
${read('LICENSE')}
${read('node_modules/three/LICENSE')}
    -->`)
  .replace('/favicon-32.png', () => embed('public/favicon-32.png', 'image/png'))
  .replace('/docs/images/logo.jpg', () => embed('docs/images/logo.jpg', 'image/jpeg'))
  .replace('<link rel="stylesheet" href="./studio.css" />', () => '<style>' + read('preview/sedan/studio.css') + '</style>')
  .replace('<script type="module" src="./studio.js"></script>', () => '<script>' + code + '</script>')
assert(!html.includes('./studio.css') && !html.includes('./studio.js'))
writeFileSync(output, html, { flag: 'wx' })
console.log(`Wrote ${output} (${Buffer.byteLength(html)} bytes)`)
