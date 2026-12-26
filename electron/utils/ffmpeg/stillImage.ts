import fs from 'node:fs'

/** A small, generated black still, without depending on lavfi detection. */
export function writeBlackStill(outputPath: string): void {
  fs.writeFileSync(outputPath, Buffer.concat([Buffer.from('P6\n2 2\n255\n'), Buffer.alloc(12)]))
}
