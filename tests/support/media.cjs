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
  // Three one-second colors with a long GOP make keyframe-only trimming errors visible.
  const sequence = path.join(directory, 'color sequence.mp4')
  run(encoder, ['-v', 'error',
    ...['red', 'green', 'blue'].flatMap(color => ['-f', 'lavfi', '-i', 'color=c=' + color + ':s=64x64:r=12:d=1']),
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a',
    '-t', '3', '-c:v', 'libx264', '-g', '120', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sequence])
  const silent = path.join(directory, 'no audio.mp4')
  run(encoder, ['-v', 'error', '-i', sequence, '-an', '-c:v', 'copy', silent])
  return { cover, audio, audio2, video, video2, different, sequence, silent }
}

function verifyVideo(file, encoder, probe, expectedDuration, tolerance = 0.75, withAudio = true) {
  assert.ok(fs.statSync(file).size > 0, 'Output must exist and be nonempty')
  const metadata = JSON.parse(run(probe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]))
  assert.ok(metadata.streams.some(s => s.codec_type === 'video' && s.codec_name === 'h264' && !s.disposition?.attached_pic))
  assert.equal(metadata.streams.some(s => s.codec_type === 'audio' && s.codec_name === 'aac'), withAudio)
  if (!withAudio) assert.ok(!metadata.streams.some(s => s.codec_type === 'audio'))
  const duration = Number(metadata.format.duration)
  assert.ok(Math.abs(duration - expectedDuration) <= tolerance, 'Unexpected output duration: ' + duration + ' (expected ' + expectedDuration + ')')
  // Metadata alone can succeed for truncated/corrupt files. Decode every frame and sample.
  run(encoder, ['-v', 'error', '-xerror', '-i', file, '-map', '0:v:0', ...(withAudio ? ['-map', '0:a:0'] : []), '-f', 'null', '-'])
  return metadata
}

// Inspect a decoded frame, not merely its metadata. The fixture has solid RGB colors.
function verifyColor(file, encoder, seconds, channel) {
  const pixels = execFileSync(encoder, ['-v', 'error', '-ss', String(seconds), '-i', file,
    '-frames:v', '1', '-vf', 'scale=2:2,format=rgb24', '-f', 'rawvideo', '-'], {
    timeout: 20000, windowsHide: true
  })
  assert.equal(pixels.length, 12, 'Expected a decoded RGB frame')
  const index = { red: 0, green: 1, blue: 2 }[channel]
  for (let i = 0; i < pixels.length; i += 3) {
    const rgb = [...pixels.subarray(i, i + 3)]
    assert.ok(rgb[index] >= 80 && rgb.every((value, component) => component === index || value < rgb[index] - 50),
      'Expected ' + channel + ' frame, got RGB ' + rgb)
  }
}

module.exports = { createFixtures, verifyVideo, verifyColor }
