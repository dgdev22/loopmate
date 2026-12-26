const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')

// ffprobe-static@3.1.0's darwin/arm64 executable is actually x86_64.
// Use the probe from the same upstream release as ffmpeg-static@5.3.0.
// Asset SHA-256 values are published by that upstream GitHub release.
const upstream = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/'
const assets = [
  ['ffprobe-darwin-arm64', 'ffprobe', 'bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64'],
  ['darwin-arm64.LICENSE', 'UPSTREAM-LICENSE', 'cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2'],
  ['darwin-arm64.README', 'UPSTREAM-README', '05ba4b92c96605434b1aaae3eedf5a2c280c9607bf78ffca9a5b536d9af2dc6a']
]

function verifyDigest(bytes, expected) {
  const actual = crypto.createHash('sha256').update(bytes).digest('hex')
  if (actual !== expected) throw new Error('Media binary checksum mismatch: ' + actual)
}

async function prepare() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') return
  const probe = require('ffprobe-static').path
  const directory = path.dirname(probe)
  for (const [asset, filename, digest] of assets) {
    const destination = path.join(directory, filename)
    if (fs.existsSync(destination)) {
      try {
        verifyDigest(fs.readFileSync(destination), digest)
        continue
      } catch { /* old or damaged asset must be replaced */ }
    }
    const response = await fetch(upstream + asset, { signal: AbortSignal.timeout(120000) })
    if (!response.ok) throw new Error('Media asset download failed: ' + response.status + ' ' + asset)
    const bytes = Buffer.from(await response.arrayBuffer())
    verifyDigest(bytes, digest)
    const staging = destination + '.download'
    try {
      fs.writeFileSync(staging, bytes, { mode: filename === 'ffprobe' ? 0o755 : 0o644 })
      fs.renameSync(staging, destination)
    } finally {
      fs.rmSync(staging, { force: true })
    }
  }
  fs.chmodSync(probe, 0o755)
  const arch = execFileSync('lipo', ['-archs', probe], { encoding: 'utf8' }).trim().split(/\s+/)
  if (!arch.includes('arm64')) throw new Error('FFprobe is not Apple Silicon native')
  console.log('Verified ARM64 FFprobe from upstream b6.1.1')
}

if (require.main === module) {
  prepare().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}

module.exports = { verifyDigest }
