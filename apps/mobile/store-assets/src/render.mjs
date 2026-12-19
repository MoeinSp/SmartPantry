// Renders the SmartPantry icon set from glyph.svg + background.svg with Playwright's Chromium.
// node store-assets/src/render.mjs  (from apps/mobile)
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const glyph = readFileSync(join(here, 'glyph.svg'), 'utf8')
const background = readFileSync(join(here, 'background.svg'), 'utf8')
const res = join(here, '..', '..', 'android', 'app', 'src', 'main', 'res')
const out = join(here, '..')
const uri = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')

const browser = await chromium.launch()
const page = await browser.newPage()

/** layers: background/glyph drawn on a size×size canvas; crop = visible fraction (adaptive icons show the middle 72/108). */
async function png(file, size, { bg = true, fg = true, crop = 1, round = 0, canvas = null, fill = null, iconSize = 0 } = {}) {
  const w = canvas ? canvas[0] : size
  const h = canvas ? canvas[1] : size
  const scale = 1 / crop
  const html = `<html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;background:${fill ?? 'transparent'}">
    <div style="position:absolute;left:${(w - (iconSize || size)) / 2}px;top:${(h - (iconSize || size)) / 2}px;width:${iconSize || size}px;height:${iconSize || size}px;overflow:hidden;border-radius:${round}%">
      ${bg ? `<img src="${uri(background)}" style="position:absolute;inset:0;width:100%;height:100%">` : ''}
      ${fg ? `<img src="${uri(glyph)}" style="position:absolute;left:50%;top:50%;width:${scale * 100}%;height:${scale * 100}%;transform:translate(-50%,-50%)">` : ''}
    </div></body></html>`
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(html)
  await page.waitForTimeout(30)
  writeFileSync(file, await page.screenshot({ omitBackground: !fill, type: 'png' }))
}

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [name, k] of Object.entries(densities)) {
  const dir = join(res, `mipmap-${name}`)
  await png(join(dir, 'ic_launcher_foreground.png'), 108 * k, { bg: false })
  await png(join(dir, 'ic_launcher_background.png'), 108 * k, { fg: false })
  await png(join(dir, 'ic_launcher.png'), 48 * k, { crop: 72 / 108, round: 22 })
  await png(join(dir, 'ic_launcher_round.png'), 48 * k, { crop: 72 / 108, round: 50 })
}

// Splash: the icon on the app's cream surface, same size as the old splash files.
for (const dir of readdirSync(res).filter((d) => d.startsWith('drawable'))) {
  const file = join(res, dir, 'splash.png')
  if (!existsSync(file)) continue
  const buf = readFileSync(file)
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20)
  const icon = Math.round(Math.min(w, h) * 0.22)
  await png(file, icon, { crop: 72 / 108, round: 22, canvas: [w, h], fill: '#fffcf6', iconSize: icon })
}

// Store icon (full bleed, the store rounds it) and a preview with rounded corners.
await png(join(out, 'icon-512.png'), 512, { crop: 72 / 108 })
await png(join(out, 'icon-512-rounded-preview.png'), 512, { crop: 72 / 108, round: 22 })
await browser.close()
console.log('icons rendered')
