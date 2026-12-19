import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
const d = 'C:/Users/moein/SmartPantry/apps/mobile/store-assets/src/'
const uri = (f) => 'data:image/svg+xml;base64,' + Buffer.from(readFileSync(d + f)).toString('base64')
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 512, height: 512 } })
await p.setContent(`<body style="margin:0"><div style="position:relative;width:512px;height:512px;border-radius:22%;overflow:hidden"><img src="${uri('background.svg')}" style="position:absolute;inset:0;width:100%"><img src="${uri('glyph.svg')}" style="position:absolute;left:50%;top:50%;width:150%;transform:translate(-50%,-50%)"></div></body>`)
writeFileSync(process.argv[2], await p.screenshot()); await b.close()
