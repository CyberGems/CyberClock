import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * CyberClock capture script (SUITE-CAPTURES "Per-app capture tooling").
 *
 * CyberClock is a Tauri app, so there is no Playwright electron driver: the
 * script drives the debug build over CDP (the pattern of check-tray-rows.mjs)
 * with a portable-mode throwaway profile, seeds the settings file before each
 * launch, asserts the promised content in the running app before every
 * screenshot and publishes lossless WebP with --webp <dir> at the logged
 * dimensions (main and settings 1480x860, mini 980x560, tray-menu 1060x680).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'cyberclock.exe')
const exeDir = path.dirname(exePath)
const portableFlag = path.join(exeDir, 'portable.flag')
const dataDir = path.join(exeDir, 'data')
const settingsPath = path.join(dataDir, 'cyberclock-settings.json')
const PORT = 9222
const LANGS = ['en', 'es']
/** Published gallery dimensions; the mini pair composites three real bars. */
export const PUBLISH = {
  main: { width: 1480, height: 860 },
  settings: { width: 1480, height: 860 },
  mini: { width: 980, height: 560 },
  'tray-menu': { width: 1060, height: 680 },
}
/** Title block of the tray-menu gallery composite, per capture language. */
const TRAY_TEXTS = {
  en: {
    title: 'CyberClock System Tray Menu',
    subtitle: 'Switch between Full and Mini Mode, toggle Relax audio, control click-through, and launch floating widgets',
  },
  es: {
    title: 'Menú en la bandeja del sistema de CyberClock',
    subtitle: 'Cambio directo entre Modo completo y Modo Mini, pausa de Relax, clic transparente y widgets flotantes',
  },
}
const MINI_SCALE = 1.25
const MINI_CANVAS = {
  width: Math.round(PUBLISH.mini.width * MINI_SCALE),
  height: Math.round(PUBLISH.mini.height * MINI_SCALE),
}
/** Transparent bars composite over the suite canvas token. */
const CANVAS_COLOR = '#070b13'
const MINI_DESIGNS = [
  { design: 1, layout: 'stacked' },
  { design: 12, layout: 'inline' },
  { design: 18, layout: 'inline' },
]

function parseArgs(argv) {
  const opts = { out: 'test-results/shots', langs: LANGS, webp: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--out' && argv[i + 1]) opts.out = argv[++i]
    else if (arg === '--langs' && argv[i + 1]) {
      opts.langs = argv[++i].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    } else if (arg === '--webp' && argv[i + 1]) opts.webp = argv[++i]
  }
  return opts
}

/** One CDP session over the page websocket (mirrors check-tray-rows.mjs). */
class Session {
  constructor(socket) {
    this.socket = socket
    this.nextId = 1
    this.pending = new Map()
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error) pending.reject(new Error(message.error.message))
      else pending.resolve(message.result)
    })
  }

  send(method, params = {}) {
    const id = this.nextId++
    this.socket.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        reject(new Error(`${method} timed out`))
      }, 15000)
      timer.unref?.()
      this.pending.set(id, { resolve, reject, timer })
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed')
    }
    return result.result.value
  }
}

async function endpoint(route, method = 'GET') {
  const response = await fetch(`http://127.0.0.1:${PORT}${route}`, { method })
  if (!response.ok) throw new Error(`CDP ${route} -> ${response.status}`)
  return response.json()
}

async function connect(url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', () => reject(new Error(`cannot open ${url}`)), { once: true })
  })
  return new Session(socket)
}

async function waitVersion(timeoutMs = 900000) {
  const started = Date.now()
  for (;;) {
    try {
      return await endpoint('/json/version')
    } catch {
      if (Date.now() - started > timeoutMs) throw new Error('CDP port never came up')
      await new Promise((r) => setTimeout(r, 250))
    }
  }
}

async function attach(urlPart) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const targets = await endpoint('/json/list').catch(() => [])
    const target = targets.find((item) => item.type === 'page' && String(item.url).includes(urlPart))
    if (target) {
      const session = await connect(target.webSocketDebuggerUrl)
      await session.send('Page.enable')
      await session.send('Runtime.enable')
      return session
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`No CDP target matching ${urlPart}`)
}

let devChild = null

function killClock() {
  try {
    execFileSync('taskkill', ['/IM', 'cyberclock.exe', '/F'], { stdio: 'ignore', windowsHide: true })
  } catch {
    /* nothing was running */
  }
  if (devChild) {
    try {
      // The dev wrapper owns the whole tree (cmd -> npm -> tauri -> app).
      execFileSync('taskkill', ['/PID', String(devChild.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    } catch {
      /* already gone */
    }
    devChild = null
  }
}

function launch() {
  // The packaged debug exe rejects Tauri IPC from an attached page ("Origin
  // header is not a valid URL"); the dev server path is what the repo's own
  // tray check drives, so captures launch through it and size windows over
  // the bridge like the app does.
  //
  // CYBERCLOCK_TEST_WEBVIEW2_ARGS exists because a hosted runner starts
  // WebView2 without the port even when WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
  // reaches the process; the builder hook does work there. The wait below
  // covers a cold `tauri dev` build on CI, where the port only appears after
  // cargo compiles the app.
  const env = {
    ...process.env,
    CYBERCLOCK_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${PORT}`,
  }
  delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
  devChild = spawn('cmd.exe', ['/c', 'npm run dev'], { cwd: root, detached: true, stdio: 'ignore', env })
  devChild.unref()
  return devChild
}

function seedSettings(patch) {
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(settingsPath, JSON.stringify(patch, null, 2), 'utf-8')
}

function localDayKey(offsetDays) {
  const date = new Date(Date.now() + offsetDays * 86_400_000)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** Refuses to publish pixels whose content does not match the running app. */
async function assertScene(session, check, what, args = []) {
  const result = await session.evaluate(`(${check.toString()})(${args.map((a) => JSON.stringify(a)).join(', ')})`)
  if (!result?.ok) throw new Error(`Capture assertion failed: ${result?.why || what}.`)
}

/** Polls a document-side expression instead of racing the load event. */
async function waitForDocument(session, expression, what, timeoutMs = 15000) {
  const started = Date.now()
  for (;;) {
    const ok = await session.evaluate(expression).catch(() => false)
    if (ok) return
    if (Date.now() - started > timeoutMs) throw new Error(`Capture assertion failed: ${what} never appeared.`)
    await new Promise((r) => setTimeout(r, 250))
  }
}

async function captureWindow(session, file) {
  const { data } = await session.send('Page.captureScreenshot', { format: 'png' })
  const buffer = Buffer.from(data, 'base64')
  fs.writeFileSync(file, buffer)
  return buffer
}

async function flattenOverCanvas(buffer, file) {
  const sharp = (await import('sharp')).default
  await sharp(buffer).flatten({ background: CANVAS_COLOR }).png().toFile(file)
}

async function exportWebsiteWebp(sourceBuffer, webpOut, view, lang) {
  const sharp = (await import('sharp')).default
  fs.mkdirSync(webpOut, { recursive: true })
  const target = PUBLISH[view]
  let image = sharp(sourceBuffer)
  const meta = await image.metadata()
  if (meta.width !== target.width || meta.height !== target.height) {
    image = image.resize(target.width, target.height, { kernel: 'lanczos3' })
  }
  const outPath = path.join(webpOut, `${view}-${lang}.webp`)
  await image.webp({ lossless: true, effort: 6 }).toFile(outPath)
  const stat = fs.statSync(outPath)
  console.log(`WebP ${path.basename(outPath)} (${target.width}x${target.height}, ${Math.round(stat.size / 1024)} KB)`)
}

async function captureMain(lang, outDir, manifest, webpOut) {
  const note = lang === 'es' ? 'Revisar la skin de dial Segments' : 'Review the Segments dial skin'
  seedSettings({
    onboardingDone: true,
    language: lang,
    theme: 'cyan',
    clockDesign: 1,
    windowMode: 'full',
    startInMiniMode: false,
    startWithWindows: false,
    hasSeenTrayPinTip: true,
    restoreFloatWidgets: false,
    openFloatWidgets: [],
    calendarNotes: {
      [localDayKey(0)]: note,
      [localDayKey(1)]: lang === 'es' ? 'Plan de la semana' : 'Week plan',
    },
  })
  killClock()
  fs.writeFileSync(portableFlag, '', 'utf-8')
  launch()
  await waitVersion()
  const session = await attach('main/index.html')
  await waitForDocument(session, 'document.readyState === "complete" && !!window.__TAURI__', 'the main window load')
  // The published pair is a fixed size, so force it instead of trusting the
  // work-area placement of each capture machine.
  await session.evaluate(`window.__TAURI__.core.invoke('set_window_size', { width: ${PUBLISH.main.width}, height: ${PUBLISH.main.height} })`)
  await new Promise((r) => setTimeout(r, 900))
  await assertScene(session, () => {
    const canvas = document.getElementById('clock-canvas')
    const time = document.getElementById('dig-time')?.textContent?.trim() || ''
    const months = document.getElementById('cal-months')?.childElementCount || 0
    const agenda = document.getElementById('cal-agenda-list')?.textContent || ''
    if (!canvas) return { ok: false, why: 'the analog clock canvas is missing' }
    if (!/^\d{1,2}:\d{2}/.test(time)) return { ok: false, why: 'the digital readout shows no time' }
    if (months < 1) return { ok: false, why: 'the calendar ribbon shows no months' }
    if (!agenda.includes('Segments')) return { ok: false, why: 'the seeded calendar note is missing' }
    return { ok: true }
  }, 'main clock scene')
  const png = path.join(outDir, `main-${lang}.png`)
  const buffer = await captureWindow(session, png)
  await flattenOverCanvas(buffer, png)
  const stat = fs.statSync(png)
  manifest.push({ file: `main-${lang}.png`, lang, view: 'main', bytes: stat.size })
  console.log(`Captured main-${lang}.png (${Math.round(stat.size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(png), webpOut, 'main', lang)

  // Settings drawer on its General tab, right-docked over the Full Mode clock.
  await session.evaluate(`document.getElementById('tbar-btn-settings')?.click()`)
  await waitForDocument(
    session,
    `document.getElementById('s-overlay')?.classList.contains('open') === true && document.getElementById('stab-general')?.classList.contains('on') === true`,
    'the Settings drawer on the General tab',
  )
  // The app keeps Full Mode locked to the monitor work area, so pin the
  // published viewport instead of trusting the machine's work-area size.
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: PUBLISH.settings.width,
    height: PUBLISH.settings.height,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await new Promise((r) => setTimeout(r, 600))
  const settingsCopy = JSON.parse(
    fs.readFileSync(path.join(root, 'src', 'shared', 'locales', `${lang}.json`), 'utf8'),
  )
  await assertScene(
    session,
    (general, generalDesc, langTitle, tintTitle, searchPlaceholder, title, width, height) => {
      const overlay = document.getElementById('s-overlay')
      const modal = overlay?.querySelector('.s-modal')
      const tab = document.getElementById('s-tab-general')
      const panel = document.getElementById('stab-general')
      const heading = panel?.querySelector('.s-page-t')?.textContent?.trim()
      const desc = panel?.querySelector('.s-tab-intro .s-sec-d')?.textContent?.trim()
      const sections = panel ? [...panel.querySelectorAll('.s-sec-t')].map((el) => el.textContent.trim()) : []
      const tabs = overlay ? overlay.querySelectorAll('.s-nav-btn').length : 0
      const swatches = document.querySelectorAll('#tint-grid .tint-swatch').length
      const search = document.getElementById('s-search-input')
      if (window.innerWidth !== width || window.innerHeight !== height) return { ok: false, why: `the viewport is ${window.innerWidth}x${window.innerHeight}, expected ${width}x${height}` }
      if (!overlay?.classList.contains('open') || !modal) return { ok: false, why: 'the Settings drawer is not open' }
      const rect = modal.getBoundingClientRect()
      if (rect.left < -0.5 || rect.right > width + 0.5 || rect.top < -0.5 || rect.bottom > height + 0.5) return { ok: false, why: 'the Settings drawer exceeds the viewport' }
      if (tab?.getAttribute('aria-selected') !== 'true' || !panel?.classList.contains('on')) return { ok: false, why: 'the General tab is not active' }
      if (document.getElementById('s-settings-title')?.textContent?.trim() !== title) return { ok: false, why: 'the Settings title does not match the language' }
      if (heading !== general) return { ok: false, why: `the General heading is "${heading}", expected "${general}"` }
      if (desc !== generalDesc) return { ok: false, why: 'the General description does not match the language' }
      if (!sections.includes(langTitle) || !sections.includes(tintTitle)) return { ok: false, why: 'the General sections do not match the language' }
      if (tabs !== 7) return { ok: false, why: `the drawer shows ${tabs} tabs instead of 7` }
      if (swatches !== 10) return { ok: false, why: `the tint grid shows ${swatches} swatches instead of 10` }
      if (search?.placeholder !== searchPlaceholder) return { ok: false, why: 'the search placeholder does not match the language' }
      return { ok: true }
    },
    'settings scene',
    [
      settingsCopy['settings.tab.general'],
      settingsCopy['settings.tab.generalDesc'],
      settingsCopy['settings.langTitle'],
      settingsCopy['settings.appearance.themeTitle'],
      settingsCopy['settings.search.label'],
      settingsCopy['menu.settings'],
      PUBLISH.settings.width,
      PUBLISH.settings.height,
    ],
  )
  const settingsPng = path.join(outDir, `settings-${lang}.png`)
  const settingsBuffer = await captureWindow(session, settingsPng)
  const settingsMeta = await (await import('sharp')).default(settingsBuffer).metadata()
  if (settingsMeta.width !== PUBLISH.settings.width || settingsMeta.height !== PUBLISH.settings.height) {
    throw new Error(`Capture assertion failed: settings-${lang}.png is ${settingsMeta.width}x${settingsMeta.height}, expected ${PUBLISH.settings.width}x${PUBLISH.settings.height}.`)
  }
  await flattenOverCanvas(settingsBuffer, settingsPng)
  const settingsStat = fs.statSync(settingsPng)
  manifest.push({ file: `settings-${lang}.png`, lang, view: 'settings', bytes: settingsStat.size })
  console.log(`Captured settings-${lang}.png (${Math.round(settingsStat.size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(settingsPng), webpOut, 'settings', lang)
  await session.send('Emulation.clearDeviceMetricsOverride')
  await new Promise((r) => setTimeout(r, 250))
  await session.evaluate(`document.getElementById('s-close')?.click()`)
  await waitForDocument(session, `!document.getElementById('s-overlay')?.classList.contains('open')`, 'the Settings drawer to close')
  await new Promise((r) => setTimeout(r, 350))

  // Keyboard shortcuts sheet, opened through its real Ctrl+/ handler. Verify
  // localized copy and groups before saving the wiki illustration.
  const shortcutsCopy = JSON.parse(
    fs.readFileSync(path.join(root, 'src', 'shared', 'locales', `${lang}.json`), 'utf8'),
  )
  await session.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true }))`)
  await waitForDocument(
    session,
    `document.getElementById('shortcuts-overlay')?.classList.contains('open') === true`,
    'the keyboard shortcuts sheet',
  )
  await assertScene(
    session,
    (title, placeholder) => {
      const overlay = document.getElementById('shortcuts-overlay')
      const modal = document.getElementById('shortcuts-modal')
      const heading = document.getElementById('shortcuts-title')?.textContent?.trim()
      const input = document.getElementById('shortcuts-search-input')
      const groups = overlay ? overlay.querySelectorAll('.shortcuts-group').length : 0
      if (!overlay?.classList.contains('open') || !modal) return { ok: false, why: 'the shortcuts modal is not open' }
      if (heading !== title) return { ok: false, why: `the shortcuts title is "${heading}", expected "${title}"` }
      if (input?.placeholder !== placeholder) return { ok: false, why: `the search placeholder is "${input?.placeholder}", expected "${placeholder}"` }
      if (groups < 3) return { ok: false, why: `the shortcuts sheet shows only ${groups} groups` }
      return { ok: true }
    },
    'shortcuts sheet scene',
    [shortcutsCopy['shortcuts.title'], shortcutsCopy['shortcuts.searchPlaceholder']],
  )
  const shot = path.join(outDir, `shortcuts-modal-${lang}.png`)
  const modalBuffer = await captureWindow(session, shot)
  await flattenOverCanvas(modalBuffer, shot)
  const modalStat = fs.statSync(shot)
  manifest.push({ file: `shortcuts-modal-${lang}.png`, lang, view: 'shortcuts-modal', bytes: modalStat.size })
  console.log(`Captured shortcuts-modal-${lang}.png (${Math.round(modalStat.size / 1024)} KB)`)
  killClock()
  return session
}

async function captureMiniBars(lang, outDir, manifest, webpOut) {
  const sharp = (await import('sharp')).default
  const bars = []
  for (const { design, layout } of MINI_DESIGNS) {
    seedSettings({
      onboardingDone: true,
      language: lang,
      theme: 'cyan',
      windowMode: 'mini',
      startInMiniMode: true,
      startWithWindows: false,
      hasSeenTrayPinTip: true,
      restoreFloatWidgets: false,
      openFloatWidgets: [],
      miniDesign: design,
      miniLayout: layout,
      miniDayProgress: true,
    })
    killClock()
    fs.writeFileSync(portableFlag, '', 'utf-8')
    launch()
    await waitVersion()
    const session = await attach('mini/index.html')
    await waitForDocument(session, 'document.readyState === "complete"', 'the mini window load')
    await waitForDocument(session, "!!document.getElementById('shell')", 'the mini shell')
    await new Promise((r) => setTimeout(r, 700))
    await assertScene(session, (expectedDesign, expectedLayout) => {
      const shell = document.getElementById('shell')
      const time = document.getElementById('mini-time')?.textContent?.trim() || ''
      const progress = document.getElementById('day-progress')
      if (!shell) return { ok: false, why: 'the mini shell is missing' }
      if (shell.dataset.design !== String(expectedDesign)) return { ok: false, why: `the mini shell design is ${shell.dataset.design}, expected ${expectedDesign}` }
      if (shell.dataset.layout !== expectedLayout) return { ok: false, why: `the mini shell layout is ${shell.dataset.layout}, expected ${expectedLayout}` }
      if (!/^\d{1,2}:\d{2}/.test(time)) return { ok: false, why: 'the mini bar shows no time' }
      if (progress && progress.hidden) return { ok: false, why: 'the day progress meter is hidden' }
      return { ok: true }
    }, 'mini bar scene', [design, layout])
    const raw = path.join(outDir, `.bar-${design}-${lang}.png`)
    const buffer = await captureWindow(session, raw)
    const flat = path.join(outDir, `.bar-flat-${design}-${lang}.png`)
    await flattenOverCanvas(buffer, flat)
    // The window surface carries transparent padding around the bar; trim it
    // so the composite centers and spaces the three skins by their real size.
    const trimmed = path.join(outDir, `.bar-trim-${design}-${lang}.png`)
    await sharp(flat).trim({ background: CANVAS_COLOR }).png().toFile(trimmed)
    fs.rmSync(flat, { force: true })
    bars.push({ design, file: trimmed })
    killClock()
  }

  // Composite the three real bars onto the published canvas aspect by blitting
  // raw pixel rows (deterministic geometry: each bar centered in its own
  // third), then downscale once with lanczos so the WebP keeps the logged
  // dimensions. No drawn text: the gallery card typography the old pair used
  // would be pixels no widget produced.
  const layers = []
  for (const bar of bars) {
    // Flatten every bar to RGB so row math cannot mix channel counts.
    const { data, info } = await sharp(bar.file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    layers.push({ data, width: info.width, height: info.height, channels: info.channels })
  }
  const channels = layers[0].channels
  const canvas = Buffer.alloc(MINI_CANVAS.width * MINI_CANVAS.height * channels)
  const rgb = [0x07, 0x0b, 0x13]
  for (let i = 0; i < canvas.length; i += channels) {
    canvas[i] = rgb[0]
    canvas[i + 1] = rgb[1]
    canvas[i + 2] = rgb[2]
    if (channels === 4) canvas[i + 3] = 255
  }
  const rowH = Math.floor(MINI_CANVAS.height / layers.length)
  layers.forEach((layer, index) => {
    if (layer.width > MINI_CANVAS.width || layer.height > rowH) {
      throw new Error(`Capture assertion failed: a mini bar (${layer.width}x${layer.height}) exceeds the composite canvas.`)
    }
    const top = index * rowH + Math.floor((rowH - layer.height) / 2)
    const left = Math.floor((MINI_CANVAS.width - layer.width) / 2)
    const rowBytes = layer.width * layer.channels
    for (let y = 0; y < layer.height; y++) {
      const dst = ((top + y) * MINI_CANVAS.width + left) * channels
      layer.data.copy(canvas, dst, y * rowBytes, y * rowBytes + rowBytes)
    }
  })
  const composite = path.join(outDir, `mini-${lang}.png`)
  await sharp(canvas, { raw: { width: MINI_CANVAS.width, height: MINI_CANVAS.height, channels } })
    .resize(PUBLISH.mini.width, PUBLISH.mini.height, { kernel: 'lanczos3' })
    .png()
    .toFile(composite)
  bars.forEach((bar) => fs.rmSync(bar.file, { force: true }))
  const stat = fs.statSync(composite)
  manifest.push({ file: `mini-${lang}.png`, lang, view: 'mini', bytes: stat.size })
  console.log(`Captured mini-${lang}.png (${Math.round(stat.size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(composite), webpOut, 'mini', lang)
}

async function captureTray(lang, outDir, manifest, webpOut) {
  const sharp = (await import('sharp')).default
  seedSettings({
    onboardingDone: true,
    language: lang,
    theme: 'azure',
    windowMode: 'mini',
    startInMiniMode: true,
    startWithWindows: false,
    hasSeenTrayPinTip: true,
    restoreFloatWidgets: false,
    openFloatWidgets: [],
  })
  killClock()
  fs.writeFileSync(portableFlag, '', 'utf-8')
  launch()
  await waitVersion()
  const host = await attach('mini/index.html')
  await waitForDocument(host, 'document.readyState === "complete"', 'the mini window load')
  await waitForDocument(host, '!!window.__TAURI__', 'the Tauri bridge')
  await host.evaluate(`(async () => {
    try { await window.__TAURI__.core.invoke('hide_tray_menu') } catch {}
    return true
  })()`)
  await new Promise((r) => setTimeout(r, 300))
  // Anchor left of center so the placement puts the flyout right of the card.
  const anchor = await host.evaluate(`(() => {
    const dpr = window.devicePixelRatio || 1
    return {
      x: Math.round(window.screen.availWidth * 0.25 * dpr),
      y: Math.round(window.screen.availHeight * 0.45 * dpr),
    }
  })()`)
  const opened = await host.evaluate(`(async () => {
    try {
      await window.__TAURI__.core.invoke('debug_show_tray_menu', { anchorX: ${anchor.x}, anchorY: ${anchor.y} })
      return 'ok'
    } catch (error) {
      return String(error && error.message ? error.message : error)
    }
  })()`)
  if (opened !== 'ok') throw new Error(`Capture assertion failed: debug_show_tray_menu refused (${opened}).`)
  const tray = await attach('tray/menu.html')
  await waitForDocument(tray, 'document.readyState === "complete"', 'the tray menu load')
  await waitForDocument(tray, `document.querySelector('.tray-stage')?.dataset.flyoutSide === 'right'`, 'the tray flyout right placement')
  await tray.evaluate(`document.querySelector('.tray-nav-item[data-flyout="new"]')?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))`)
  await waitForDocument(tray, `document.querySelector('.tray-flyout[data-flyout-panel="new"]')?.classList.contains('is-open') === true`, 'the New tray flyout')
  await new Promise((r) => setTimeout(r, 450))
  // SUITE-CAPTURES: the flyout must sit aligned with the row that opened it
  // (clamped inside its slot), never floating at the card edge. Measured on
  // the same basis the app positions with: its inline top and offsetHeight.
  await assertScene(tray, () => {
    const trigger = document.querySelector('.tray-nav-item[data-flyout="new"]')
    const panel = document.querySelector('.tray-flyout[data-flyout-panel="new"]')
    if (!trigger || !panel || !panel.parentElement) return { ok: false, why: 'the New flyout or its trigger is missing' }
    const slotRect = panel.parentElement.getBoundingClientRect()
    const triggerRect = trigger.getBoundingClientRect()
    const maxTop = Math.max(0, slotRect.height - panel.offsetHeight)
    const expected = Math.min(Math.max(triggerRect.top - slotRect.top, 0), maxTop)
    const actual = panel.style.top ? parseFloat(panel.style.top) : null
    if (actual === null) return { ok: false, why: 'the flyout was not positioned at its trigger row' }
    if (Math.abs(actual - expected) > 2) return { ok: false, why: `the New flyout top is ${actual}px, expected ${expected}px` }
    return { ok: true }
  }, 'tray flyout alignment')
  const { data } = await tray.send('Page.captureScreenshot', { format: 'png', omitBackground: true })
  const shot = Buffer.from(data, 'base64')
  const target = PUBLISH['tray-menu']
  const trimmed = await sharp(shot).trim().png().toBuffer({ resolveWithObject: true })
  const scale = Math.min(900 / trimmed.info.width, 545 / trimmed.info.height, 1)
  let layer = sharp(trimmed.data)
  if (scale < 1) {
    layer = layer.resize(Math.round(trimmed.info.width * scale), Math.round(trimmed.info.height * scale), { kernel: 'lanczos3' })
  }
  const layerBuffer = await layer.png().toBuffer({ resolveWithObject: true })
  const { title, subtitle } = TRAY_TEXTS[lang]
  const backdrop = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${target.width}" height="${target.height}" viewBox="0 0 ${target.width} ${target.height}">`
    + `<defs><pattern id="grid" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M26 0H0V26" fill="none" stroke="rgba(126,166,255,0.05)" stroke-width="1"/></pattern>`
    + `<radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgba(38,140,165,0.20)"/><stop offset="100%" stop-color="rgba(38,140,165,0)"/></radialGradient></defs>`
    + `<rect width="${target.width}" height="${target.height}" fill="#070b13"/>`
    + `<rect width="${target.width}" height="${target.height}" fill="url(#grid)"/>`
    + `<ellipse cx="${target.width * 0.68}" cy="${target.height * 0.44}" rx="340" ry="240" fill="url(#glow)"/>`
    + `<text x="${target.width / 2}" y="60" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="29" font-weight="700" fill="#eef3fa">${title}</text>`
    + `<text x="${target.width / 2}" y="88" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#8fa0b3">${subtitle}</text>`
    + `</svg>`,
    'utf-8',
  )
  const png = path.join(outDir, `tray-menu-${lang}.png`)
  await sharp(backdrop)
    .composite([{ input: layerBuffer.data, left: Math.round((target.width - layerBuffer.info.width) / 2), top: 108 }])
    .png()
    .toFile(png)
  const stat = fs.statSync(png)
  manifest.push({ file: `tray-menu-${lang}.png`, lang, view: 'tray-menu', bytes: stat.size })
  console.log(`Captured tray-menu-${lang}.png (${Math.round(stat.size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(png), webpOut, 'tray-menu', lang)
  killClock()
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const outDir = path.resolve(process.cwd(), opts.out)
  fs.mkdirSync(outDir, { recursive: true })
  const webpOut = opts.webp ? path.resolve(process.cwd(), opts.webp) : null
  const manifest = []
  try {
    for (const lang of opts.langs) {
      console.log(`Capturing ${lang}...`)
      await captureMain(lang, outDir, manifest, webpOut)
      await captureMiniBars(lang, outDir, manifest, webpOut)
      await captureTray(lang, outDir, manifest, webpOut)
    }
  } finally {
    killClock()
    fs.rmSync(portableFlag, { force: true })
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify({ app: 'CyberClock', generatedAt: new Date().toISOString(), shots: manifest }, null, 2),
  )
  console.log(`Done: ${manifest.length} screenshots written to ${outDir}`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
