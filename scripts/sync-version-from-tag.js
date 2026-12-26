#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stableTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

// Use the tag for THIS checkout, never the highest tag in the repository.
// A manual branch build keeps package.json's version when HEAD is untagged.
function resolveTag() {
  if (process.env.GITHUB_REF_TYPE === 'tag') {
    const tag = process.env.GITHUB_REF_NAME
    if (!stableTag.test(tag || '')) throw new Error('Release tag must be vMAJOR.MINOR.PATCH')
    if (git('rev-parse', 'HEAD') !== git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}')) {
      throw new Error('Release tag does not match the checked-out commit')
    }
    return tag
  }
  if (process.env.GITHUB_REF_TYPE === 'branch') return null
  const tags = git('tag', '--points-at', 'HEAD').split(/\r?\n/).filter(tag => stableTag.test(tag))
  if (tags.length > 1) throw new Error('Multiple release tags at HEAD; choose an explicit release tag')
  return tags[0] || null
}

try {
  const tag = resolveTag()
  const file = path.join(root, 'package.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (tag && manifest.version !== tag.slice(1)) {
    manifest.version = tag.slice(1)
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n')
  }
  console.log('Build version: ' + manifest.version)
} catch (error) {
  console.error('Version sync failed:', error.message)
  process.exitCode = 1
}
