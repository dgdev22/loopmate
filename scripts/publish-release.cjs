const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

function collectReleaseAssets(directory, tag) {
  if (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) {
    throw new Error('Release tag must be vMAJOR.MINOR.PATCH')
  }
  const version = tag.slice(1)
  const names = [
    'LoopMate-Mac-' + version + '-arm64.dmg',
    'LoopMate-Mac-' + version + '-arm64.zip',
    'LoopMate-Mac-' + version + '-x64.dmg',
    'LoopMate-Mac-' + version + '-x64.zip',
    'LoopMate-Windows-' + version + '-Portable.exe',
    'LoopMate-Store-' + version + '.appx'
  ]
  const files = []
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const child = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(child)
      else if (entry.isFile()) files.push(child)
    }
  }
  scan(directory)
  return names.map(name => {
    const matches = files.filter(file => path.basename(file) === name)
    if (matches.length !== 1 || !fs.statSync(matches[0]).size) {
      throw new Error('Missing, empty or duplicated release asset: ' + name)
    }
    return path.resolve(matches[0])
  })
}

function publishRelease(directory, tag, run = args => execFileSync('gh', args, { stdio: 'inherit' })) {
  const files = collectReleaseAssets(directory, tag)
  // Stage privately. If creation/upload fails, never execute the public publish step.
  // gh release create also refuses to overwrite an existing release.
  run(['release', 'create', tag, '--verify-tag', '--draft', '--generate-notes', ...files])
  run(['release', 'edit', tag, '--draft=false'])
}

if (require.main === module) {
  try {
    publishRelease(process.argv[2], process.argv[3])
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { collectReleaseAssets, publishRelease }
