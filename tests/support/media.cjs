const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

function run(binary, args) {
  return execFileSync(binary, args, { encoding: 'utf8', timeout: 45000, windowsHide: true })
}

// Tiny, original synthetic fixtures: silent audio and solid-color video only.
function createFixtures(directory, encoder) {
  fs.mkdirSync(directory, { recursive: true })
  const cover = path.join(directory, 'cover.png')
  const audio = path.join(directory, 'track one.mp3')
  const audio2 = path.join(directory, 'track two.mp3')
  const video = path.join(directory, 'clip one.mp4')
  const video2 = path.join(directory, 'clip two.mp4')
  const different = path.join(directory, 'different.mp4')
  run(encoder, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64',
    '-frames:v', '1', cover])
  run(encoder, ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    '-t', '3', '-c:a', 'libmp3lame', audio])
  fs.copyFileSync(audio, audio2)
  for (const [file, resolution, rate, color] of [
    [video, '64x64', '44100', 'red'],
    [video2, '64x64', '44100', 'green'],
    [different, '96x64', '48000', 'blue']
  ]) {
    run(encoder, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=' + color + ':s=' + resolution + ':r=12',
      '-f', 'lavfi', '-i', 'anullsrc=r=' + rate + ':cl=stereo',
      '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file])
  }
  return { cover, audio, audio2, video, video2, different }
}

function verifyVideo(file, encoder, probe, expectedDuration, tolerance = 0.75) {
  assert.ok(fs.statSync(file).size > 0, 'Output must exist and be nonempty')
  const metadata = JSON.parse(run(probe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]))
  assert.ok(metadata.streams.some(s => s.codec_type === 'video' && s.codec_name === 'h264' && !s.disposition?.attached_pic))
  assert.ok(metadata.streams.some(s => s.codec_type === 'audio' && s.codec_name === 'aac'))
  const duration = Number(metadata.format.duration)
  assert.ok(Math.abs(duration - expectedDuration) <= tolerance, 'Unexpected output duration: ' + duration + ' (expected ' + expectedDuration + ')')
  // Metadata alone can succeed for truncated/corrupt files. Decode every frame and sample.
  run(encoder, ['-v', 'error', '-xerror', '-i', file, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'])
  return metadata
}

module.exports = { createFixtures, verifyVideo }
