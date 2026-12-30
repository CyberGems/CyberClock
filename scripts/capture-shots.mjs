import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * CyberClock capture script (SUITE-CAPTURES "Per-app capture tooling").
 *
 * Drives the real Tauri app over WebView2 CDP (port 9222) with a portable-mode
 * throwaway profile beside cyberclock.exe, seeds realistic localized CyberGems
 * data (zero Project Orion text), asserts promised UI content and absence of
 * artificial titlebar hover before every screenshot, and captures transparent
 * floating layers (mini bars, 5 floating widgets, tray menu) with zero baked
 * poster titles or synthetic grid glow.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'cyberclock.exe')
const exeDir = path.dirname(exePath)
const portableFlag = path.join(exeDir, 'portable.flag')
const dataDir = path.join(exeDir, 'data')
const settingsPath = path.join(dataDir, 'cyberclock-settings.json')
const PORT = 9222
const LANGS = ['en', 'es']

/** Published gallery dimensions on _Website (all desktop-framed 1600x900). */
export const PUBLISH = {
  main: { width: 1600, height: 900 },
  alarms: { width: 1600, height: 900 },
  timer: { width: 1600, height: 900 },
  stopwatch: { width: 1600, height: 900 },
  relax: { width: 1600, height: 900 },
  'expanded-digital': { width: 1600, height: 900 },
  'expanded-analog': { width: 1600, height: 900 },
  'expanded-calendar': { width: 1600, height: 900 },
  mini: { width: 1600, height: 900 },
  'mini-menu': { width: 1600, height: 900 },
  widgets: { width: 1600, height: 900 },
  'tray-menu': { width: 1600, height: 900 },
  settings: { width: 1600, height: 900 },
}

/** Raw capture size for Full Mode windows (framed cleanly inside 1600x900). */
const FULL_MODE_RAW = { width: 1320, height: 760 }

/** Raw capture size for maximized/expanded Full Mode views (above 48px taskbar). */
const FULL_MODE_MAX = { width: 1600, height: 852 }

/** Solid native fallback backdrop for Full Mode PNG flattening. */
const CANVAS_COLOR = '#070b13'

function localizedSeed(lang) {
  if (lang === 'es') {
    return {
      notes: [
        'Revisar esfera Segmentos',
        'Plan de la semana',
        'Ajustar mezcla Relax',
        'Notas del lanzamiento',
      ],
      alarms: [
        {
          id: 'cc-alarm-1',
          label: 'Despertar diario',
          message: 'Hora de empezar el día con calma',
          enabled: true,
          icon: 'sun',
          hour: 7,
          minute: 30,
          daysMask: 62,
          repeatMode: 'weekdays',
          date: '',
          sound: 'chime',
          customPath: null,
          snoozeMinutes: 10,
          soundRepeatCount: 2,
          soundUntilDismiss: false,
          soundPauseSecs: 3,
          voiceRead: 'default',
          deleteAfter: false,
        },
        {
          id: 'cc-alarm-2',
          label: 'Bloque de enfoque',
          message: 'Revisión de diseño CyberGems',
          enabled: true,
          icon: 'bell',
          hour: 10,
          minute: 0,
          daysMask: 127,
          repeatMode: 'daily',
          date: '',
          sound: 'bell',
          customPath: null,
          snoozeMinutes: 5,
          soundRepeatCount: 1,
          soundUntilDismiss: false,
          soundPauseSecs: 2,
          voiceRead: 'default',
          deleteAfter: false,
        },
        {
          id: 'cc-alarm-3',
          label: 'Pausa de café',
          message: 'Estirar la espalda y descansar la vista',
          enabled: true,
          icon: 'coffee',
          hour: 16,
          minute: 15,
          daysMask: 65,
          repeatMode: 'weekends',
          date: '',
          sound: 'soft',
          customPath: null,
          snoozeMinutes: 10,
          soundRepeatCount: 1,
          soundUntilDismiss: false,
          soundPauseSecs: 2,
          voiceRead: 'default',
          deleteAfter: false,
        },
        {
          id: 'cc-alarm-4',
          label: 'Lectura nocturna',
          message: 'Cerrar pantallas antes de dormir',
          enabled: false,
          icon: 'moon',
          hour: 22,
          minute: 30,
          daysMask: 0,
          repeatMode: 'once',
          date: localDayKey(1),
          sound: 'harp',
          customPath: null,
          snoozeMinutes: 15,
          soundRepeatCount: 1,
          soundUntilDismiss: false,
          soundPauseSecs: 3,
          voiceRead: 'default',
          deleteAfter: false,
        },
      ],
      mixPrimary: 'Enfoque nocturno',
      mixSecondary: 'Estudio tranquilo',
      floatTimerName: 'Enfoque CyberGems',
      floatSwName: 'Crono Sprint',
    }
  }
  return {
    notes: [
      'Review Segments dial',
      'Weekly planning check',
      'Tune Relax night mix',
      'Release notes polish',
    ],
    alarms: [
      {
        id: 'cc-alarm-1',
        label: 'Morning wake-up',
        message: 'Start the day at an unhurried pace',
        enabled: true,
        icon: 'sun',
        hour: 7,
        minute: 30,
        daysMask: 62,
        repeatMode: 'weekdays',
        date: '',
        sound: 'chime',
        customPath: null,
        snoozeMinutes: 10,
        soundRepeatCount: 2,
        soundUntilDismiss: false,
        soundPauseSecs: 3,
        voiceRead: 'default',
        deleteAfter: false,
      },
      {
        id: 'cc-alarm-2',
        label: 'Focus block',
        message: 'CyberGems design review session',
        enabled: true,
        icon: 'bell',
        hour: 10,
        minute: 0,
        daysMask: 127,
        repeatMode: 'daily',
        date: '',
        sound: 'bell',
        customPath: null,
        snoozeMinutes: 5,
        soundRepeatCount: 1,
        soundUntilDismiss: false,
        soundPauseSecs: 2,
        voiceRead: 'default',
        deleteAfter: false,
      },
      {
        id: 'cc-alarm-3',
        label: 'Coffee break',
        message: 'Stretch and rest your eyes briefly',
        enabled: true,
        icon: 'coffee',
        hour: 16,
        minute: 15,
        daysMask: 65,
        repeatMode: 'weekends',
        date: '',
        sound: 'soft',
        customPath: null,
        snoozeMinutes: 10,
        soundRepeatCount: 1,
        soundUntilDismiss: false,
        soundPauseSecs: 2,
        voiceRead: 'default',
        deleteAfter: false,
      },
      {
        id: 'cc-alarm-4',
        label: 'Evening reading',
        message: 'Step away from screens before sleep',
        enabled: false,
        icon: 'moon',
        hour: 22,
        minute: 30,
        daysMask: 0,
        repeatMode: 'once',
        date: localDayKey(1),
        sound: 'harp',
        customPath: null,
        snoozeMinutes: 15,
        soundRepeatCount: 1,
        soundUntilDismiss: false,
        soundPauseSecs: 3,
        voiceRead: 'default',
        deleteAfter: false,
      },
    ],
    mixPrimary: 'Night Focus',
    mixSecondary: 'Calm Study',
    floatTimerName: 'CyberGems Focus',
    floatSwName: 'Sprint Lap',
  }
}

function parseArgs(argv) {
  const opts = { out: 'test-results/shots', langs: LANGS, webp: null, only: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--out' && argv[i + 1]) opts.out = argv[++i]
    else if (arg === '--langs' && argv[i + 1]) {
      opts.langs = argv[++i].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    } else if (arg === '--webp' && argv[i + 1]) opts.webp = argv[++i]
    else if (arg === '--only' && argv[i + 1]) {
      opts.only = new Set(argv[++i].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
    }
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

  async evaluate(expression, userGesture = false) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture,
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed')
    }
    return result.result.value
  }

  close() {
    try {
      this.socket.close()
    } catch {
      /* ignore */
    }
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

async function attach(urlPart, excludeIds = new Set()) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const targets = await endpoint('/json/list').catch(() => [])
    const target = targets.find(
      (item) => item.type === 'page' && String(item.url).includes(urlPart) && !excludeIds.has(item.id),
    )
    if (target) {
      const session = await connect(target.webSocketDebuggerUrl)
      await session.send('Page.enable')
      await session.send('Runtime.enable')
      return { session, targetId: target.id }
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
      execFileSync('taskkill', ['/PID', String(devChild.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    } catch {
      /* already gone */
    }
    devChild = null
  }
}

function launch() {
  const env = {
    ...process.env,
    // --mute-audio keeps the real Web Audio analyser graph live for Relax
    // spectrum captures without playing sound on the host speakers.
    CYBERCLOCK_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${PORT} --mute-audio`,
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

async function assertScene(session, check, what, args = []) {
  const result = await session.evaluate(`(${check.toString()})(${args.map((a) => JSON.stringify(a)).join(', ')})`)
  if (!result?.ok) throw new Error(`Capture assertion failed: ${result?.why || what}.`)
}

async function assertNoOrion(session, what) {
  await assertScene(session, () => {
    const text = document.body?.innerText || ''
    const match = text.match(/orion|ori[oó]n/i)
    if (match) return { ok: false, why: `retired Orion text leaked: "${match[0]}"` }
    return { ok: true }
  }, `no Orion in ${what}`)
}

/**
 * Parks the pointer outside interactive titlebar controls so #tbar-brand is
 * never artificially highlighted (SUITE-CAPTURES NO_TITLEBAR_BRAND_HOVER).
 */
async function clearHoverAndFocus(session, what) {
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -10, y: -10 }).catch(() => {})
  await session.evaluate(`(() => {
    const el = document.activeElement;
    if (el && typeof el.blur === 'function') el.blur();
  })()`)
  await new Promise((r) => setTimeout(r, 250))
  await assertScene(session, () => {
    if (document.querySelector('#tbar-brand:hover')) {
      return { ok: false, why: '#tbar-brand is still hovered' }
    }
    return { ok: true }
  }, `no brand hover in ${what}`)
}

async function waitForDocument(session, expression, what, timeoutMs = 15000) {
  const started = Date.now()
  for (;;) {
    const ok = await session.evaluate(expression).catch(() => false)
    if (ok) return
    if (Date.now() - started > timeoutMs) throw new Error(`Capture assertion failed: ${what} never appeared.`)
    await new Promise((r) => setTimeout(r, 250))
  }
}

async function captureWindow(session, file, omitBackground = false) {
  const { data } = await session.send('Page.captureScreenshot', { format: 'png', omitBackground })
  const buffer = Buffer.from(data, 'base64')
  if (file) fs.writeFileSync(file, buffer)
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

async function captureFullModeViews(lang, outDir, manifest, webpOut, only = null) {
  const want = (view) => !only || only.has(view)
  const seed = localizedSeed(lang)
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
      [localDayKey(0)]: seed.notes[0],
      [localDayKey(1)]: seed.notes[1],
      [localDayKey(3)]: seed.notes[2],
      [localDayKey(5)]: seed.notes[3],
    },
    customAlarms: seed.alarms,
    relaxMixLayers: ['rain', 'night', 'fireplace'],
    relaxLayerVolumes: { rain: 0.78, night: 0.56, fireplace: 0.44 },
    relaxActiveMixName: seed.mixPrimary,
    relaxMixExpanded: true,
    relaxAutoTimer: 30,
    relaxSavedMixes: [
      {
        name: seed.mixPrimary,
        layers: ['rain', 'night', 'fireplace'],
        layerVolumes: { rain: 0.78, night: 0.56, fireplace: 0.44 },
      },
      {
        name: seed.mixSecondary,
        layers: ['forest', 'ocean'],
        layerVolumes: { forest: 0.7, ocean: 0.5 },
      },
    ],
  })

  killClock()
  fs.writeFileSync(portableFlag, '', 'utf-8')
  launch()
  await waitVersion()
  const { session } = await attach('main/index.html')
  await waitForDocument(session, 'document.readyState === "complete" && !!window.__TAURI__', 'the main window load')
  await session.evaluate(`window.__TAURI__.core.invoke('set_window_size', { width: ${FULL_MODE_RAW.width}, height: ${FULL_MODE_RAW.height} })`)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: FULL_MODE_RAW.width,
    height: FULL_MODE_RAW.height,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await new Promise((r) => setTimeout(r, 900))

  // 1. Main Full Mode Clock view.
  if (want('main')) {
    await assertScene(session, () => {
      const canvas = document.getElementById('clock-canvas')
      const time = document.getElementById('dig-time')?.textContent?.trim() || ''
      const months = document.getElementById('cal-months')?.childElementCount || 0
      const agendaItems = document.querySelectorAll('#cal-agenda-list .agenda-item, #cal-agenda-list > div').length
      if (!canvas) return { ok: false, why: 'the analog clock canvas is missing' }
      if (!/^\d{1,2}:\d{2}/.test(time)) return { ok: false, why: 'the digital readout shows no time' }
      if (months < 1) return { ok: false, why: 'the calendar ribbon shows no months' }
      if (agendaItems < 3) return { ok: false, why: `only ${agendaItems} agenda items visible` }
      return { ok: true }
    }, 'main clock scene')
    await assertNoOrion(session, `main-${lang}`)
    await clearHoverAndFocus(session, `main-${lang}`)
    const mainPng = path.join(outDir, `main-${lang}.png`)
    const mainBuf = await captureWindow(session, mainPng)
    await flattenOverCanvas(mainBuf, mainPng)
    manifest.push({ file: `main-${lang}.png`, lang, view: 'main', bytes: fs.statSync(mainPng).size })
    console.log(`Captured main-${lang}.png (${Math.round(fs.statSync(mainPng).size / 1024)} KB)`)
    if (webpOut) await exportWebsiteWebp(fs.readFileSync(mainPng), webpOut, 'main', lang)
  }

  // 2. Alarms view.
  if (want('alarms')) {
    await session.evaluate(`document.querySelector('.nav-item[data-view="alarms"]')?.click()`)
    await waitForDocument(session, `document.getElementById('view-alarms')?.classList.contains('active')`, 'Alarms view')
    await new Promise((r) => setTimeout(r, 450))
    await assertScene(session, () => {
      const cards = document.querySelectorAll('#alarms-list .alarm-card').length
      if (cards < 4) return { ok: false, why: `expected 4 alarm cards, got ${cards}` }
      return { ok: true }
    }, 'alarms scene')
    await assertNoOrion(session, `alarms-${lang}`)
    await clearHoverAndFocus(session, `alarms-${lang}`)
    const alarmsPng = path.join(outDir, `alarms-${lang}.png`)
    const alarmsBuf = await captureWindow(session, alarmsPng)
    await flattenOverCanvas(alarmsBuf, alarmsPng)
    manifest.push({ file: `alarms-${lang}.png`, lang, view: 'alarms', bytes: fs.statSync(alarmsPng).size })
    console.log(`Captured alarms-${lang}.png (${Math.round(fs.statSync(alarmsPng).size / 1024)} KB)`)
    if (webpOut) await exportWebsiteWebp(fs.readFileSync(alarmsPng), webpOut, 'alarms', lang)
  }

  // 3. Relax view (muted via --mute-audio so live spectrum animates silently).
  if (want('relax')) {
    await session.evaluate(`document.querySelector('.nav-item[data-view="relax"]')?.click()`)
    await waitForDocument(session, `document.getElementById('view-relax')?.classList.contains('active')`, 'Relax view')
    await new Promise((r) => setTimeout(r, 400))
    await session.evaluate(`document.getElementById('r-play')?.click()`, true)
    await new Promise((r) => setTimeout(r, 1400))
    await assertScene(session, () => {
      const track = document.getElementById('r-player-track')?.textContent?.trim() || ''
      const tiles = document.querySelectorAll('#view-relax .r-card, #view-relax .sound-card, #view-relax [data-track]').length
      const playing = !!window.audioEngine?.isPlaying
      const stopBtn = document.getElementById('r-stop')
      const playKey = document.getElementById('r-play-text')?.dataset.i18n || ''
      if (!track) return { ok: false, why: 'Relax track label is empty' }
      if (tiles < 6) return { ok: false, why: `expected >= 6 soundscape tiles, got ${tiles}` }
      if (!playing) return { ok: false, why: 'Relax audioEngine did not enter playing state for live spectrum' }
      if (stopBtn?.disabled) return { ok: false, why: 'Relax Stop button is still disabled while playing' }
      if (playKey !== 'relax.pause') return { ok: false, why: `Relax play button shows "${playKey}", expected "relax.pause"` }
      return { ok: true }
    }, 'relax scene')
    await assertNoOrion(session, `relax-${lang}`)
    await clearHoverAndFocus(session, `relax-${lang}`)
    const relaxPng = path.join(outDir, `relax-${lang}.png`)
    const relaxBuf = await captureWindow(session, relaxPng)
    await flattenOverCanvas(relaxBuf, relaxPng)
    manifest.push({ file: `relax-${lang}.png`, lang, view: 'relax', bytes: fs.statSync(relaxPng).size })
    console.log(`Captured relax-${lang}.png (${Math.round(fs.statSync(relaxPng).size / 1024)} KB)`)
    if (webpOut) await exportWebsiteWebp(fs.readFileSync(relaxPng), webpOut, 'relax', lang)
    await session.evaluate(`document.getElementById('r-stop')?.click()`, true)
    await new Promise((r) => setTimeout(r, 250))
  }

  // 4. Timer view (25:00 focus preset ready).
  if (want('timer')) {
    await session.evaluate(`document.querySelector('.nav-item[data-view="timer"]')?.click()`)
    await waitForDocument(session, `document.getElementById('view-timer')?.classList.contains('active')`, 'Timer view')
    await session.evaluate(`document.querySelector('#t-presets .preset-btn[data-s="1500"]')?.click()`)
    await new Promise((r) => setTimeout(r, 400))
    await assertScene(session, () => {
      const mins = document.getElementById('t-m')?.textContent?.trim()
      if (mins !== '25') return { ok: false, why: `expected timer minutes 25, got "${mins}"` }
      return { ok: true }
    }, 'timer scene')
    await assertNoOrion(session, `timer-${lang}`)
    await clearHoverAndFocus(session, `timer-${lang}`)
    const timerPng = path.join(outDir, `timer-${lang}.png`)
    const timerBuf = await captureWindow(session, timerPng)
    await flattenOverCanvas(timerBuf, timerPng)
    manifest.push({ file: `timer-${lang}.png`, lang, view: 'timer', bytes: fs.statSync(timerPng).size })
    console.log(`Captured timer-${lang}.png (${Math.round(fs.statSync(timerPng).size / 1024)} KB)`)
    if (webpOut) await exportWebsiteWebp(fs.readFileSync(timerPng), webpOut, 'timer', lang)
  }

  // 4b. Stopwatch view (4 varied laps with best/worst highlighting, paused).
  if (want('stopwatch')) {
    await session.evaluate(`document.querySelector('.nav-item[data-view="stopwatch"]')?.click()`)
    await waitForDocument(session, `document.getElementById('view-stopwatch')?.classList.contains('active')`, 'Stopwatch view')
    await new Promise((r) => setTimeout(r, 300))
    await session.evaluate(`document.getElementById('sw-start')?.click()`, true)
    for (const delay of [520, 390, 680, 460]) {
      await new Promise((r) => setTimeout(r, delay))
      await session.evaluate(`document.getElementById('sw-lap')?.click()`, true)
    }
    await new Promise((r) => setTimeout(r, 260))
    await session.evaluate(`document.getElementById('sw-start')?.click()`, true)
    await new Promise((r) => setTimeout(r, 250))
    await assertScene(session, () => {
      const rows = document.querySelectorAll('#lap-list .lap-row').length
      const hasBest = !!document.querySelector('#lap-list .lap-row.best')
      const hasWorst = !!document.querySelector('#lap-list .lap-row.worst')
      const resetDisabled = !!document.getElementById('sw-reset')?.disabled
      if (rows !== 4) return { ok: false, why: `expected 4 lap rows, got ${rows}` }
      if (!hasBest || !hasWorst) return { ok: false, why: 'best/worst lap highlighting missing' }
      if (resetDisabled) return { ok: false, why: 'Reset button should be enabled while paused' }
      return { ok: true }
    }, 'stopwatch scene')
    await assertNoOrion(session, `stopwatch-${lang}`)
    await clearHoverAndFocus(session, `stopwatch-${lang}`)
    const swPng = path.join(outDir, `stopwatch-${lang}.png`)
    const swBuf = await captureWindow(session, swPng)
    await flattenOverCanvas(swBuf, swPng)
    manifest.push({ file: `stopwatch-${lang}.png`, lang, view: 'stopwatch', bytes: fs.statSync(swPng).size })
    console.log(`Captured stopwatch-${lang}.png (${Math.round(fs.statSync(swPng).size / 1024)} KB)`)
    if (webpOut) await exportWebsiteWebp(fs.readFileSync(swPng), webpOut, 'stopwatch', lang)
  }

  // 4c. Maximized / Expanded Fullscreen Views (1600x852 above 48px taskbar).
  if (want('expanded-digital') || want('expanded-analog') || want('expanded-calendar')) {
    await session.evaluate(`document.querySelector('.nav-item[data-view="home"]')?.click()`)
    await waitForDocument(session, `document.getElementById('view-home')?.classList.contains('active')`, 'Home view for expanded modes')
    await session.evaluate(`window.__TAURI__.core.invoke('set_window_size', { width: ${FULL_MODE_MAX.width}, height: ${FULL_MODE_MAX.height} })`)
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: FULL_MODE_MAX.width,
      height: FULL_MODE_MAX.height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await session.evaluate(`window.dispatchEvent(new Event('resize'))`)
    await new Promise((r) => setTimeout(r, 600))

    if (want('expanded-digital')) {
      await session.evaluate(`document.getElementById('tbar-mid')?.click()`, true)
      await waitForDocument(
        session,
        `!document.getElementById('expanded-clock')?.hidden && document.getElementById('expanded-clock')?.classList.contains('open')`,
        'Expanded digital clock stage',
      )
      await new Promise((r) => setTimeout(r, 650))
      await assertScene(session, () => {
        const time = document.getElementById('expanded-clock-time')?.textContent?.trim() || ''
        const nextEl = document.getElementById('expanded-clock-next')
        if (!/^\d{1,2}:\d{2}:\d{2}/.test(time)) return { ok: false, why: `expanded clock time "${time}" invalid` }
        if (!nextEl || nextEl.hidden) return { ok: false, why: 'next alarm line missing in expanded clock' }
        return { ok: true }
      }, 'expanded-digital scene')
      await assertNoOrion(session, `expanded-digital-${lang}`)
      await clearHoverAndFocus(session, `expanded-digital-${lang}`)
      const expDigPng = path.join(outDir, `expanded-digital-${lang}.png`)
      const expDigBuf = await captureWindow(session, expDigPng)
      await flattenOverCanvas(expDigBuf, expDigPng)
      manifest.push({ file: `expanded-digital-${lang}.png`, lang, view: 'expanded-digital', bytes: fs.statSync(expDigPng).size })
      console.log(`Captured expanded-digital-${lang}.png (${Math.round(fs.statSync(expDigPng).size / 1024)} KB)`)
      if (webpOut) await exportWebsiteWebp(fs.readFileSync(expDigPng), webpOut, 'expanded-digital', lang)

      await session.evaluate(`document.getElementById('expanded-clock-back')?.click()`, true)
      await waitForDocument(session, `document.getElementById('expanded-clock')?.hidden === true`, 'Expanded clock close')
      await new Promise((r) => setTimeout(r, 300))
    }

    if (want('expanded-analog')) {
      await session.evaluate(`window.cc.saveSettings({ fullHideCalendar: true, fullHideClock: false })`)
      await waitForDocument(session, `document.getElementById('view-home')?.classList.contains('no-calendar') === true`, 'Solo analog clock mode')
      await session.evaluate(`window.dispatchEvent(new Event('resize'))`)
      await new Promise((r) => setTimeout(r, 750))
      await assertScene(session, () => {
        const rect = document.getElementById('clock-canvas')?.getBoundingClientRect()
        if (!rect || rect.height < 500) return { ok: false, why: `solo analog canvas height is ${Math.round(rect?.height ?? 0)}px` }
        return { ok: true }
      }, 'expanded-analog scene')
      await assertNoOrion(session, `expanded-analog-${lang}`)
      await clearHoverAndFocus(session, `expanded-analog-${lang}`)
      const expAnaPng = path.join(outDir, `expanded-analog-${lang}.png`)
      const expAnaBuf = await captureWindow(session, expAnaPng)
      await flattenOverCanvas(expAnaBuf, expAnaPng)
      manifest.push({ file: `expanded-analog-${lang}.png`, lang, view: 'expanded-analog', bytes: fs.statSync(expAnaPng).size })
      console.log(`Captured expanded-analog-${lang}.png (${Math.round(fs.statSync(expAnaPng).size / 1024)} KB)`)
      if (webpOut) await exportWebsiteWebp(fs.readFileSync(expAnaPng), webpOut, 'expanded-analog', lang)
    }

    if (want('expanded-calendar')) {
      await session.evaluate(`window.cc.saveSettings({ fullHideClock: true, fullHideCalendar: false })`)
      await waitForDocument(session, `document.getElementById('view-home')?.classList.contains('no-clock') === true`, 'Solo calendar mode')
      await session.evaluate(`window.dispatchEvent(new Event('resize'))`)
      await new Promise((r) => setTimeout(r, 750))
      await assertScene(session, () => {
        const months = document.getElementById('cal-months')?.childElementCount || 0
        const panelW = document.querySelector('.cal-panel')?.getBoundingClientRect().width || 0
        if (months < 3) return { ok: false, why: `expected 3 calendar months, got ${months}` }
        if (panelW < 1300) return { ok: false, why: `calendar panel width is only ${Math.round(panelW)}px` }
        return { ok: true }
      }, 'expanded-calendar scene')
      await assertNoOrion(session, `expanded-calendar-${lang}`)
      await clearHoverAndFocus(session, `expanded-calendar-${lang}`)
      const expCalPng = path.join(outDir, `expanded-calendar-${lang}.png`)
      const expCalBuf = await captureWindow(session, expCalPng)
      await flattenOverCanvas(expCalBuf, expCalPng)
      manifest.push({ file: `expanded-calendar-${lang}.png`, lang, view: 'expanded-calendar', bytes: fs.statSync(expCalPng).size })
      console.log(`Captured expanded-calendar-${lang}.png (${Math.round(fs.statSync(expCalPng).size / 1024)} KB)`)
      if (webpOut) await exportWebsiteWebp(fs.readFileSync(expCalPng), webpOut, 'expanded-calendar', lang)
    }

    // Restore split Home layout and window size if Settings/Shortcuts follow.
    await session.evaluate(`window.cc.saveSettings({ fullHideClock: false, fullHideCalendar: false })`)
    if (want('settings') || want('shortcuts-modal')) {
      await session.evaluate(`window.__TAURI__.core.invoke('set_window_size', { width: ${FULL_MODE_RAW.width}, height: ${FULL_MODE_RAW.height} })`)
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: FULL_MODE_RAW.width,
        height: FULL_MODE_RAW.height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await session.evaluate(`window.dispatchEvent(new Event('resize'))`)
      await new Promise((r) => setTimeout(r, 400))
    }
  }

  if (want('settings') || want('shortcuts-modal')) {
    // Return to Home before Settings & Shortcuts.
    await session.evaluate(`document.querySelector('.nav-item[data-view="home"]')?.click()`)
    await waitForDocument(session, `document.getElementById('view-home')?.classList.contains('active')`, 'Home view')
    await new Promise((r) => setTimeout(r, 350))
  }

  // 5. Settings drawer on General tab.
  if (want('settings')) {
    await session.evaluate(`document.getElementById('tbar-btn-settings')?.click()`)
    await waitForDocument(
      session,
      `document.getElementById('s-overlay')?.classList.contains('open') === true && document.getElementById('stab-general')?.classList.contains('on') === true`,
      'the Settings drawer on the General tab',
    )
    await new Promise((r) => setTimeout(r, 500))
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
        if (window.innerWidth !== width || window.innerHeight !== height) return { ok: false, why: `viewport is ${window.innerWidth}x${window.innerHeight}, expected ${width}x${height}` }
        if (!overlay?.classList.contains('open') || !modal) return { ok: false, why: 'Settings drawer is not open' }
        const rect = modal.getBoundingClientRect()
        if (rect.left < -0.5 || rect.right > width + 0.5 || rect.top < -0.5 || rect.bottom > height + 0.5) return { ok: false, why: 'Settings drawer exceeds viewport' }
        if (tab?.getAttribute('aria-selected') !== 'true' || !panel?.classList.contains('on')) return { ok: false, why: 'General tab is not active' }
        if (document.getElementById('s-settings-title')?.textContent?.trim() !== title) return { ok: false, why: 'Settings title mismatch' }
        if (heading !== general) return { ok: false, why: `General heading is "${heading}", expected "${general}"` }
        if (desc !== generalDesc) return { ok: false, why: 'General description mismatch' }
        if (!sections.includes(langTitle) || !sections.includes(tintTitle)) return { ok: false, why: 'General sections mismatch' }
        if (tabs !== 7) return { ok: false, why: `drawer shows ${tabs} tabs instead of 7` }
        if (swatches !== 10) return { ok: false, why: `tint grid shows ${swatches} swatches instead of 10` }
        if (search?.placeholder !== searchPlaceholder) return { ok: false, why: 'search placeholder mismatch' }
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
        FULL_MODE_RAW.width,
        FULL_MODE_RAW.height,
      ],
    )
    await assertNoOrion(session, `settings-${lang}`)
    await clearHoverAndFocus(session, `settings-${lang}`)
    const settingsPng = path.join(outDir, `settings-${lang}.png`)
    const settingsBuf = await captureWindow(session, settingsPng)
    await flattenOverCanvas(settingsBuf, settingsPng)
    manifest.push({ file: `settings-${lang}.png`, lang, view: 'settings', bytes: fs.statSync(settingsPng).size })
    console.log(`Captured settings-${lang}.png (${Math.round(fs.statSync(settingsPng).size / 1024)} KB)`)
    if (webpOut) await exportWebsiteWebp(fs.readFileSync(settingsPng), webpOut, 'settings', lang)

    await session.evaluate(`document.getElementById('s-close')?.click()`)
    await waitForDocument(session, `!document.getElementById('s-overlay')?.classList.contains('open')`, 'Settings close')
    await new Promise((r) => setTimeout(r, 300))
  }

  // 6. Keyboard shortcuts sheet (wiki illustration).
  if (want('shortcuts-modal')) {
    const shortcutsCopy = JSON.parse(
      fs.readFileSync(path.join(root, 'src', 'shared', 'locales', `${lang}.json`), 'utf8'),
    )
    await session.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true }))`)
    await waitForDocument(session, `document.getElementById('shortcuts-overlay')?.classList.contains('open') === true`, 'shortcuts sheet')
    await assertScene(
      session,
      (title, placeholder) => {
        const overlay = document.getElementById('shortcuts-overlay')
        const modal = document.getElementById('shortcuts-modal')
        const heading = document.getElementById('shortcuts-title')?.textContent?.trim()
        const input = document.getElementById('shortcuts-search-input')
        const groups = overlay ? overlay.querySelectorAll('.shortcuts-group').length : 0
        if (!overlay?.classList.contains('open') || !modal) return { ok: false, why: 'shortcuts modal not open' }
        if (heading !== title) return { ok: false, why: `shortcuts title is "${heading}", expected "${title}"` }
        if (input?.placeholder !== placeholder) return { ok: false, why: 'search placeholder mismatch' }
        if (groups < 3) return { ok: false, why: `only ${groups} shortcut groups` }
        return { ok: true }
      },
      'shortcuts sheet scene',
      [shortcutsCopy['shortcuts.title'], shortcutsCopy['shortcuts.searchPlaceholder']],
    )
    const modalPng = path.join(outDir, `shortcuts-modal-${lang}.png`)
    const modalBuf = await captureWindow(session, modalPng)
    await flattenOverCanvas(modalBuf, modalPng)
    manifest.push({ file: `shortcuts-modal-${lang}.png`, lang, view: 'shortcuts-modal', bytes: fs.statSync(modalPng).size })
    console.log(`Captured shortcuts-modal-${lang}.png (${Math.round(fs.statSync(modalPng).size / 1024)} KB)`)
  }

  session.close()
  killClock()
}

async function captureMiniBars(lang, outDir, manifest, webpOut) {
  const sharp = (await import('sharp')).default
  const inlineLayers = []
  const stackedLayers = []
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
    miniDesign: 1,
    miniLayout: 'inline',
    miniCollapseDate: false,
    miniDayProgress: true,
    miniZoom: 100,
  })
  killClock()
  fs.writeFileSync(portableFlag, '', 'utf-8')
  launch()
  await waitVersion()
  const { session } = await attach('mini/index.html')
  await waitForDocument(session, 'document.readyState === "complete" && !!window.__TAURI__', 'mini load')
  await waitForDocument(session, "!!document.getElementById('shell') && !document.getElementById('day-progress')?.hidden", 'mini initialized')
  await new Promise((r) => setTimeout(r, 800))

  // Capture ALL 20 skins in one session: #1-10 inline (1-row), #11-20 stacked (2-row).
  for (let design = 1; design <= 20; design++) {
    const layout = design <= 10 ? 'inline' : 'stacked'
    await session.evaluate(`window.cc.saveSettings({ miniDesign: ${design}, miniLayout: '${layout}', miniCollapseDate: false, miniDayProgress: true })`)
    await waitForDocument(
      session,
      `document.getElementById('shell')?.dataset.design === '${design}' && document.getElementById('shell')?.dataset.layout === '${layout}'`,
      `mini skin ${design} (${layout})`,
    )
    await new Promise((r) => setTimeout(r, 550))
    await assertScene(session, (expectedDesign, expectedLayout) => {
      const shell = document.getElementById('shell')
      const time = document.getElementById('mini-time')?.textContent?.trim() || ''
      const progress = document.getElementById('day-progress')
      if (!shell) return { ok: false, why: 'mini shell missing' }
      if (shell.dataset.design !== String(expectedDesign)) return { ok: false, why: `design is ${shell.dataset.design}, expected ${expectedDesign}` }
      if (shell.dataset.layout !== expectedLayout) return { ok: false, why: `layout is ${shell.dataset.layout}, expected ${expectedLayout}` }
      if (!/^\d{1,2}:\d{2}/.test(time)) return { ok: false, why: 'mini bar shows no time' }
      if (progress && progress.hidden) return { ok: false, why: 'day progress hidden' }
      return { ok: true }
    }, `mini bar skin ${design}`, [design, layout])
    const buf = await captureWindow(session, null, true)
    const trimmed = await sharp(buf).trim().png().toBuffer({ resolveWithObject: true })
    const entry = { data: trimmed.data, width: trimmed.info.width, height: trimmed.info.height }
    if (design <= 10) inlineLayers.push(entry)
    else stackedLayers.push(entry)
  }
  session.close()
  killClock()

  // Composite left group (#1-10 inline, 2 cols x 5 rows) and right group
  // (#11-20 stacked, 2 cols x 5 rows) with flush top-to-bottom alignment.
  const colGap = 22
  const baseRowGap = 22
  const groupGap = 44
  const measureGrid = (items, gapY) => {
    const col1 = items.slice(0, 5)
    const col2 = items.slice(5, 10)
    const col1W = Math.max(...col1.map((i) => i.width))
    const col2W = Math.max(...col2.map((i) => i.width))
    const rowHs = [0, 1, 2, 3, 4].map((r) => Math.max(col1[r].height, col2[r].height))
    const totalH = rowHs.reduce((s, h) => s + h, 0) + gapY * 4
    return { col1, col2, col1W, col2W, rowHs, totalH, totalW: col1W + colGap + col2W }
  }
  const leftBase = measureGrid(inlineLayers, baseRowGap)
  const rightBase = measureGrid(stackedLayers, baseRowGap)
  const targetH = Math.max(leftBase.totalH, rightBase.totalH)
  const leftGapY = Math.round((targetH - leftBase.rowHs.reduce((s, h) => s + h, 0)) / 4)
  const rightGapY = Math.round((targetH - rightBase.rowHs.reduce((s, h) => s + h, 0)) / 4)
  const left = measureGrid(inlineLayers, leftGapY)
  const right = measureGrid(stackedLayers, rightGapY)
  const canvasW = left.totalW + groupGap + right.totalW
  const canvasH = Math.max(left.totalH, right.totalH)

  const composites = []
  const placeGrid = (grid, gapY, startX) => {
    let y = 0
    for (let r = 0; r < 5; r++) {
      const rh = grid.rowHs[r]
      const a = grid.col1[r]
      const b = grid.col2[r]
      composites.push({
        input: a.data,
        left: startX + Math.round((grid.col1W - a.width) / 2),
        top: y + Math.round((rh - a.height) / 2),
      })
      composites.push({
        input: b.data,
        left: startX + grid.col1W + colGap + Math.round((grid.col2W - b.width) / 2),
        top: y + Math.round((rh - b.height) / 2),
      })
      y += rh + gapY
    }
  }
  placeGrid(left, leftGapY, 0)
  placeGrid(right, rightGapY, left.totalW + groupGap)

  const outPath = path.join(outDir, `mini-${lang}.png`)
  await sharp({
    create: { width: canvasW, height: canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composites)
    .png()
    .toFile(outPath)
  manifest.push({ file: `mini-${lang}.png`, lang, view: 'mini', bytes: fs.statSync(outPath).size })
  console.log(`Captured mini-${lang}.png (${canvasW}x${canvasH}, ${Math.round(fs.statSync(outPath).size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(outPath), webpOut, 'mini', lang)
}

async function captureMiniMenu(lang, outDir, manifest, webpOut) {
  const sharp = (await import('sharp')).default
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
    miniDesign: 1,
    miniLayout: 'stacked',
    miniCollapseDate: false,
    miniDayProgress: true,
    miniZoom: 100,
  })
  killClock()
  fs.writeFileSync(portableFlag, '', 'utf-8')
  launch()
  await waitVersion()
  const { session: mini } = await attach('mini/index.html')
  await waitForDocument(mini, 'document.readyState === "complete" && !!window.__TAURI__', 'mini load')
  await waitForDocument(mini, "!!document.getElementById('shell') && !document.getElementById('day-progress')?.hidden", 'mini initialized')
  await new Promise((r) => setTimeout(r, 700))

  await mini.evaluate(`document.getElementById('btn-more')?.click()`, true)
  const { session: menu } = await attach('mini/menu.html')
  await waitForDocument(menu, 'document.readyState === "complete"', 'mini context menu load')
  await waitForDocument(
    menu,
    `(document.getElementById('ctx-menu')?.offsetHeight || 0) > 200 && document.getElementById('tab-panel-actions')?.classList.contains('on') === true`,
    'mini context menu rendered',
  )
  await new Promise((r) => setTimeout(r, 450))
  await assertScene(menu, () => {
    const widget = document.getElementById('ctx-brand-widget')?.textContent?.trim() || ''
    const panel = document.getElementById('tab-panel-actions')
    if (!widget) return { ok: false, why: 'context menu widget label missing' }
    if (!panel?.classList.contains('on')) return { ok: false, why: 'Actions tab panel not active' }
    return { ok: true }
  }, 'mini context menu scene')
  await assertNoOrion(mini, `mini-menu-bar-${lang}`)
  await assertNoOrion(menu, `mini-menu-card-${lang}`)
  await menu.evaluate(`(() => { const el = document.activeElement; if (el && el.blur) el.blur(); })()`)
  await new Promise((r) => setTimeout(r, 150))

  const miniRaw = await captureWindow(mini, null, true)
  const menuRaw = await captureWindow(menu, null, true)
  const miniTrim = await sharp(miniRaw).trim().png().toBuffer({ resolveWithObject: true })
  const menuTrim = await sharp(menuRaw).trim().png().toBuffer({ resolveWithObject: true })

  menu.close()
  mini.close()
  killClock()

  // Composite Mini bar on the left and its open context menu beside it on the right.
  const gapX = 16
  const miniTop = 12
  const canvasW = miniTrim.info.width + gapX + menuTrim.info.width
  const canvasH = Math.max(miniTop + miniTrim.info.height, menuTrim.info.height)
  const outPath = path.join(outDir, `mini-menu-${lang}.png`)
  await sharp({
    create: { width: canvasW, height: canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: miniTrim.data, left: 0, top: miniTop },
      { input: menuTrim.data, left: miniTrim.info.width + gapX, top: 0 },
    ])
    .png()
    .toFile(outPath)
  manifest.push({ file: `mini-menu-${lang}.png`, lang, view: 'mini-menu', bytes: fs.statSync(outPath).size })
  console.log(`Captured mini-menu-${lang}.png (${canvasW}x${canvasH}, ${Math.round(fs.statSync(outPath).size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(outPath), webpOut, 'mini-menu', lang)
}

async function captureFloatingWidgets(lang, outDir, manifest, webpOut) {
  const sharp = (await import('sharp')).default
  const seed = localizedSeed(lang)
  // Launch Full Mode as host so the Relax audio session owns playback and
  // streams real relax:playback + relax:spectrum events to the floating widget.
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
      [localDayKey(0)]: seed.notes[0],
      [localDayKey(1)]: seed.notes[1],
      [localDayKey(3)]: seed.notes[2],
    },
    relaxMixLayers: ['rain', 'night', 'fireplace'],
    relaxLayerVolumes: { rain: 0.78, night: 0.56, fireplace: 0.44 },
    relaxActiveMixName: seed.mixPrimary,
    relaxAutoTimer: 30,
    relaxSavedMixes: [
      {
        name: seed.mixPrimary,
        layers: ['rain', 'night', 'fireplace'],
        layerVolumes: { rain: 0.78, night: 0.56, fireplace: 0.44 },
      },
      {
        name: seed.mixSecondary,
        layers: ['forest', 'ocean'],
        layerVolumes: { forest: 0.7, ocean: 0.5 },
      },
    ],
  })
  killClock()
  fs.writeFileSync(portableFlag, '', 'utf-8')
  launch()
  await waitVersion()
  const { session: host } = await attach('main/index.html')
  await waitForDocument(host, 'document.readyState === "complete" && !!window.__TAURI__', 'full host load')
  await host.evaluate(`document.querySelector('.nav-item[data-view="relax"]')?.click()`)
  await waitForDocument(host, `document.getElementById('view-relax')?.classList.contains('active')`, 'host Relax view')
  await new Promise((r) => setTimeout(r, 400))
  // Start muted playback (via --mute-audio) so the floating Relax widget gets
  // live mix metadata, PLAYING status, and animated spectrum bars.
  await host.evaluate(`document.getElementById('r-play')?.click()`, true)
  await new Promise((r) => setTimeout(r, 900))

  const grabTrimmed = async (kind, urlMatch, setupExpr, assertFn = null, assertArgs = [], excludeIds = new Set()) => {
    const label = await host.evaluate(`window.__TAURI__.core.invoke('spawn_float', { kind: '${kind}' })`)
    if (!label) throw new Error(`spawn_float('${kind}') returned null`)
    const { session, targetId } = await attach(urlMatch, excludeIds)
    excludeIds.add(targetId)
    await waitForDocument(session, 'document.readyState === "complete"', `${kind} widget load`)
    await new Promise((r) => setTimeout(r, kind === 'relax' ? 1200 : 700))
    if (setupExpr) {
      await session.evaluate(setupExpr)
      await new Promise((r) => setTimeout(r, 300))
    }
    if (assertFn) await assertScene(session, assertFn, `widget-${kind}-${lang}`, assertArgs)
    await assertNoOrion(session, `widget-${kind}-${lang}`)
    const raw = await captureWindow(session, null, true)
    const trimmed = await sharp(raw).trim().png().toBuffer({ resolveWithObject: true })
    session.close()
    return { data: trimmed.data, width: trimmed.info.width, height: trimmed.info.height }
  }

  const seenFloats = new Set()
  const analog = await grabTrimmed('analog', 'float/analog.html', null, null, [], seenFloats)
  const cal = await grabTrimmed('cal', 'float/cal.html', null, null, [], seenFloats)
  const relax = await grabTrimmed(
    'relax',
    'float/relax.html',
    null,
    (expectedMix) => {
      const label = document.getElementById('track-label')?.textContent?.trim() || ''
      const trackEl = document.getElementById('track-name')
      if (label !== expectedMix) return { ok: false, why: `Relax widget track is "${label}", expected "${expectedMix}"` }
      if (trackEl?.classList.contains('is-overflowing')) return { ok: false, why: `Relax widget track "${label}" is clipped` }
      return { ok: true }
    },
    [seed.mixPrimary],
    seenFloats,
  )
  const timer = await grabTrimmed(
    'timer',
    'float/float.html',
    `(() => {
      const nameEl = document.getElementById('mini-date');
      const timeEl = document.getElementById('mini-time');
      if (nameEl) nameEl.textContent = ${JSON.stringify(seed.floatTimerName)};
      if (timeEl) timeEl.textContent = '24:50';
      const prog = document.getElementById('float-prog');
      const fill = document.getElementById('float-prog-fill');
      if (prog && fill) { prog.hidden = false; fill.style.width = '38%'; }
    })()`,
    null,
    [],
    seenFloats,
  )
  const sw = await grabTrimmed(
    'sw',
    'float/float.html',
    `(() => {
      const nameEl = document.getElementById('mini-date');
      const timeEl = document.getElementById('mini-time');
      if (nameEl) nameEl.textContent = ${JSON.stringify(seed.floatSwName)};
      if (timeEl) timeEl.textContent = '00:14.8';
    })()`,
    null,
    [],
    seenFloats,
  )

  await host.evaluate(`document.getElementById('r-stop')?.click()`, true).catch(() => {})
  host.close()
  killClock()

  // Balanced 2-row transparent composite (ZERO baked titles/subtitles/grid).
  const gapX = 36
  const gapY = 38
  const row1 = [analog, cal, relax]
  const row2 = [timer, sw]
  const row1W = row1.reduce((s, w) => s + w.width, 0) + gapX * (row1.length - 1)
  const row1H = Math.max(...row1.map((w) => w.height))
  const row2W = row2.reduce((s, w) => s + w.width, 0) + gapX * (row2.length - 1)
  const row2H = Math.max(...row2.map((w) => w.height))
  const canvasW = Math.max(row1W, row2W)
  const canvasH = row1H + gapY + row2H

  const composites = []
  let x1 = Math.round((canvasW - row1W) / 2)
  for (const w of row1) {
    composites.push({ input: w.data, left: x1, top: Math.round((row1H - w.height) / 2) })
    x1 += w.width + gapX
  }
  let x2 = Math.round((canvasW - row2W) / 2)
  const y2 = row1H + gapY
  for (const w of row2) {
    composites.push({ input: w.data, left: x2, top: y2 + Math.round((row2H - w.height) / 2) })
    x2 += w.width + gapX
  }

  const outPath = path.join(outDir, `widgets-${lang}.png`)
  await sharp({
    create: { width: canvasW, height: canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composites)
    .png()
    .toFile(outPath)
  manifest.push({ file: `widgets-${lang}.png`, lang, view: 'widgets', bytes: fs.statSync(outPath).size })
  console.log(`Captured widgets-${lang}.png (${canvasW}x${canvasH}, ${Math.round(fs.statSync(outPath).size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(fs.readFileSync(outPath), webpOut, 'widgets', lang)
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
  const { session: host } = await attach('mini/index.html')
  await waitForDocument(host, 'document.readyState === "complete"', 'mini load')
  await waitForDocument(host, '!!window.__TAURI__', 'Tauri bridge')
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

  const { session: tray } = await attach('tray/menu.html')
  await waitForDocument(tray, 'document.readyState === "complete"', 'tray menu load')
  await waitForDocument(tray, `document.querySelector('.tray-stage')?.dataset.flyoutSide === 'right'`, 'tray flyout right placement')
  await tray.evaluate(`document.querySelector('.tray-nav-item[data-flyout="new"]')?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))`)
  await waitForDocument(tray, `document.querySelector('.tray-flyout[data-flyout-panel="new"]')?.classList.contains('is-open') === true`, 'New tray flyout')
  await new Promise((r) => setTimeout(r, 450))

  // tauri dev sets state.dev=true for IPC; hide the dev badge so the capture
  // reflects the installed release menu (NO_DEV_BADGE_IN_CAPTURES).
  await tray.evaluate(`(() => {
    const dev = document.getElementById('app-dev')
    if (dev) dev.hidden = true
  })()`)
  await assertScene(tray, () => {
    const dev = document.getElementById('app-dev')
    if (dev && !dev.hidden) return { ok: false, why: 'Dev badge is still visible in tray menu' }
    return { ok: true }
  }, 'no dev badge in tray menu')

  // SUITE-CAPTURES: the flyout must sit aligned with the row that opened it.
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

  // Capture raw transparent popup with ZERO baked poster title or grid glow.
  const shot = await captureWindow(tray, null, true)
  const trimmed = await sharp(shot).trim().png().toBuffer({ resolveWithObject: true })
  const png = path.join(outDir, `tray-menu-${lang}.png`)
  fs.writeFileSync(png, trimmed.data)
  manifest.push({ file: `tray-menu-${lang}.png`, lang, view: 'tray-menu', bytes: fs.statSync(png).size })
  console.log(`Captured tray-menu-${lang}.png (${trimmed.info.width}x${trimmed.info.height}, ${Math.round(fs.statSync(png).size / 1024)} KB)`)
  if (webpOut) await exportWebsiteWebp(trimmed.data, webpOut, 'tray-menu', lang)

  tray.close()
  host.close()
  killClock()
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const outDir = path.resolve(process.cwd(), opts.out)
  fs.mkdirSync(outDir, { recursive: true })
  const webpOut = opts.webp ? path.resolve(process.cwd(), opts.webp) : null
  const manifest = []
  try {
    const fullViews = [
      'main',
      'alarms',
      'relax',
      'timer',
      'stopwatch',
      'expanded-digital',
      'expanded-analog',
      'expanded-calendar',
      'settings',
      'shortcuts-modal',
    ]
    const wantAny = (list) => !opts.only || list.some((v) => opts.only.has(v))
    for (const lang of opts.langs) {
      console.log(`Capturing ${lang}...`)
      if (wantAny(fullViews)) await captureFullModeViews(lang, outDir, manifest, webpOut, opts.only)
      if (wantAny(['mini'])) await captureMiniBars(lang, outDir, manifest, webpOut)
      if (wantAny(['mini-menu'])) await captureMiniMenu(lang, outDir, manifest, webpOut)
      if (wantAny(['widgets'])) await captureFloatingWidgets(lang, outDir, manifest, webpOut)
      if (wantAny(['tray-menu'])) await captureTray(lang, outDir, manifest, webpOut)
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

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
if (isDirectRun) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
