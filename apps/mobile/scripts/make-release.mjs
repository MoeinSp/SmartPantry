// Writes the update manifest the app polls (see src/update.ts).
// Usage: node scripts/make-release.mjs --apk-url https://host/app.apk [--channel stable|beta] [--notes "..."] [--out dist]
// The stable channel writes app-release.json; beta writes app-release-beta.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

const channel = arg('channel', 'stable')
if (!['stable', 'beta'].includes(channel)) {
  console.error(`unknown channel: ${channel}`)
  process.exit(1)
}
const apkUrl = arg('apk-url', process.env.APK_URL ?? '')
if (!apkUrl.startsWith('https://')) {
  console.error('--apk-url must be an https:// URL (the app refuses anything else)')
  process.exit(1)
}

const gradle = readFileSync('android/app/build.gradle', 'utf8')
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1])
const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1]
if (!Number.isInteger(versionCode) || !versionName) {
  console.error('could not read versionCode/versionName from android/app/build.gradle')
  process.exit(1)
}

const release = {
  versionCode,
  versionName,
  apkUrl,
  notes: arg('notes', 'نسخهٔ تازه‌ای از برنامه آماده است.'),
  channel,
}
const out = arg('out', 'dist')
mkdirSync(out, { recursive: true })
const file = join(out, channel === 'stable' ? 'app-release.json' : 'app-release-beta.json')
writeFileSync(file, JSON.stringify(release, null, 2) + '\n')
console.log(`${file}: ${versionName} (${versionCode}) on ${channel}`)
