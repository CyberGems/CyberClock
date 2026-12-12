import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { PUBLISH as P } from './capture-shots.mjs'

/**
 * Publish-dims gate: the app's capture script constants, the screenshots log
 * in _Website and (optionally) freshly generated WebP must agree on the
 * published dimensions. Weights are intentionally not gated: live metrics
 * make them drift on every capture, and verify-docs.mjs already checks the
 * published files against the logged weights.
 */

const SLUG = 'cyberclock'
const DIMS = P
const LOG_URL = 'https://raw.githubusercontent.com/CyberGems/CyberGems.github.io/main/docs/screenshots-log.md'

function parseArgs(argv) {
  const opts = { generated: null }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--generated' && argv[i + 1]) opts.generated = argv[++i]
  }
  return opts
}

async function logRows() {
  const response = await fetch(LOG_URL)
  if (!response.ok) throw new Error(`cannot fetch the screenshots log: ${response.status}`)
  const text = await response.text()
  return text
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .filter((line) => line.includes(`public/screenshots/${SLUG}/`))
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const errors = []
  let checked = 0
  for (const line of await logRows()) {
    const match = line.match(new RegExp(`public/screenshots/${SLUG}/([a-z-]+)-(en|es)\\.webp`))
    if (!match) continue
    const [, view, lang] = match
    const dims = line.match(/\((\d+)x(\d+)\)/)
    if (!dims) {
      errors.push(`${SLUG} ${view} (${lang}): the log row has no (WxH) size`)
      continue
    }
    const logWidth = Number(dims[1])
    const logHeight = Number(dims[2])
    const constant = DIMS[view]
    if (constant && (constant.width !== logWidth || constant.height !== logHeight)) {
      errors.push(`${SLUG} ${view} (${lang}): the capture script publishes ${constant.width}x${constant.height} but the log records ${logWidth}x${logHeight}`)
    }
    if (opts.generated) {
      const file = path.join(opts.generated, `${view}-${lang}.webp`)
      if (fs.existsSync(file)) {
        const meta = await sharp(file).metadata()
        if (meta.width !== logWidth || meta.height !== logHeight) {
          errors.push(`${SLUG} ${view} (${lang}): the generated WebP is ${meta.width}x${meta.height} but the log records ${logWidth}x${logHeight}`)
        }
        checked += 1
      }
    } else if (constant) {
      checked += 1
    }
  }
  if (errors.length) {
    for (const error of errors) console.error(error)
    process.exitCode = 1
    return
  }
  console.log(`Shots publish dims gate ok for ${SLUG} (${checked} checks)`)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
