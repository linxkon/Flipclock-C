import artifact from './artifact.cjs'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
const page = readFileSync('dist/index.html', 'utf8')
const license = readFileSync('THREE-LICENSE.txt', 'utf8')
if (/<script\b[^>]*\bsrc=|<link [^>]*rel="stylesheet"/i.test(page)) throw Error('Unbundled file')
writeFileSync(
  'dist/index.html',
  // Vite inlines the entire module in the head. Parse the loader before downloading it.
  page
    .replace(
      /^    (<script type="module"[^>]*>[\s\S]*?<\/script>)([\s\S]*?)<\/body>/m,
      (_, module, body) => body + module + '</body>',
    )
    .replace('</body>', () => '<!-- Three.js\n' + license + '-->\n</body>'),
)
renameSync('dist/index.html', artifact)
