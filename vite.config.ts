import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { defineConfig, type Plugin } from 'vitest/config'

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? walk(join(dir, f.name)) : [join(dir, f.name)]))

/** Writes sw.js with the exact list of built files, so the whole app is available offline. */
function serviceWorker(): Plugin {
  return {
    name: 'daily-service-worker', apply: 'build',
    closeBundle() {
      const files = walk('dist').map(f => relative('dist', f).replaceAll('\\', '/'))
        .filter(f => f !== 'sw.js' && !(f.endsWith('.woff2') && !/latin-wght-normal/.test(f))).sort()
      const hash = createHash('sha256')
      for (const f of files) hash.update(f).update(readFileSync(join('dist', f)))
      const sw = readFileSync('src/sw.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files))
      writeFileSync('dist/sw.js', sw)
    },
  }
}
/** `--mode single`: one self-contained HTML file, for publishing as a private Claude page. */
function singleFile(): Plugin {
  return {
    name: 'daily-single-file', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const html = bundle['index.html']
      if (html?.type !== 'asset') return
      let page = String(html.source)
      let js = '', css = ''
      for (const [name, f] of Object.entries(bundle)) {
        if (name.endsWith('.js') && f.type === 'chunk') js += f.code.replace(/__VITE_PRELOAD__[0-9a-f]*(__)?/g, 'void 0')
        if (name.endsWith('.css') && f.type === 'asset') css += String(f.source)
        if (name !== 'index.html') delete bundle[name]
      }
      page = page.replace(/<link rel="(manifest|apple-touch-icon|icon|stylesheet|modulepreload)"[^>]*>\s*/g, '').replace(/<script type="module"[^>]*><\/script>\s*/g, '')
      page = page.replace('</head>', () => `<style>${css}</style></head>`)
        .replace('</body>', () => `<script type="module">${js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script></body>`)
      html.source = page
    },
  }
}

export default defineConfig(({ mode }) => ({
  // Relative paths, so the same build works at a domain root or under /daily/ on GitHub Pages.
  base: './',
  plugins: [react(), ...(mode === 'single' ? [singleFile()] : [serviceWorker()])],
  publicDir: mode === 'single' ? false : 'public',
  build: mode === 'single'
    ? { outDir: 'dist-single', assetsInlineLimit: 100_000, cssCodeSplit: false, rollupOptions: { output: { codeSplitting: false } } }
    : { outDir: 'dist', chunkSizeWarningLimit: 600 },
  test: { include: ['tests/unit/**/*.test.{ts,tsx}'], environment: 'jsdom', setupFiles: ['tests/unit/setup.ts'] },
}))
