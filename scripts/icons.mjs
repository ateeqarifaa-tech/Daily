/** Draws the app icons. Run with `node scripts/icons.mjs` after changing the artwork; needs Chrome (set CHROME). */
import { chromium } from 'playwright-core'
const art = pad => {
  const rays = Array.from({ length: 9 }, (_, i) => `<path d="M-6 0L0-46L6 0Z" transform="translate(256 318) rotate(${-90 + i * 22.5}) translate(0 -112)" fill="url(#g)"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#f3d998"/><stop offset="1" stop-color="#b98d3c"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#25282b"/><stop offset="1" stop-color="#121314"/></linearGradient></defs><rect width="512" height="512" fill="url(#b)"/><g transform="translate(256 262) scale(${pad}) translate(-256 -262)"><clipPath id="c"><rect width="512" height="318"/></clipPath><g clip-path="url(#c)">${rays}<circle cx="256" cy="318" r="88" fill="url(#g)"/></g><rect x="104" y="336" width="304" height="15" rx="7.5" fill="#d5b06a"/><rect x="152" y="368" width="208" height="13" rx="6.5" fill="#bdc4cb" opacity=".7"/></g></svg>`
}
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
for (const [name, size, pad] of [['icon-192', 192, 1.12], ['icon-512', 512, 1.12], ['icon-maskable-512', 512, 0.86], ['apple-touch-icon', 180, 1.02]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } })
  await p.setContent(`<style>*{margin:0;display:block}</style><div style="width:${size}px;height:${size}px">${art(pad)}</div>`)
  await p.screenshot({ path: `public/icons/${name}.png` })
}
await b.close()
