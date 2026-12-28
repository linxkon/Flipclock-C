import artifact from './artifact.cjs'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
const page = readFileSync('dist/index.html', 'utf8')
const license = readFileSync('THREE-LICENSE.txt', 'utf8')
if (/<script\b[^>]*\bsrc=|<link [^>]*rel="stylesheet"/i.test(page)) throw Error('Unbundled file')
writeFileSync(
  'dist/index.html',
  page.replace('</body>', () => '<!-- Three.js\n' + license + '-->\n</body>'),
)
renameSync('dist/index.html', artifact)
