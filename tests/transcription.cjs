// Real browser actions and MediaRecorder. The language pack and recognition events
// are deterministic doubles here. See docs/TESTS.md for the separate native test.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const pw = require('playwright')
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href

function installDoubles() {
  // Model a complete browser with the local speech service, including on Headless Shell.
  if (!window.chrome && /HeadlessChrome\//.test(navigator.userAgent)) window.chrome = {}
  const qa = window.qa = {
    pack: 'downloadable', checks: [], installs: [], tracks: [], speakers: [], devices: [],
    displayAudio: true, endMode: 'final', last: 'Mein letzter Satz', installOK: true
  }
  const tone = () => {
    const a = new AudioContext(), oscillator = a.createOscillator(), output = a.createMediaStreamDestination()
    const level = qa.level = a.createGain()
    oscillator.connect(level).connect(output)
    oscillator.start()
    const track = output.stream.getAudioTracks()[0]
    qa.tracks.push(track)
    return track
  }
  Object.defineProperty(navigator, 'mediaDevices', {configurable: true, value: {
    async getUserMedia() {
      qa.devices.push('microphone')
      return new MediaStream([tone()])
    },
    async getDisplayMedia() {
      qa.devices.push('screen')
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
      setInterval(() => ctx.fillRect(0, 0, 4, 4), 60)
      const stream = canvas.captureStream(10)
      qa.tracks.push(...stream.getTracks())
      if (qa.displayAudio) stream.addTrack(tone())
      return stream
    }
  }})
  class LocalSpeech {
    static async available(opts) {
      qa.checks.push(opts)
      if (qa.pack === 'throws') throw new DOMException('Denied', 'NotAllowedError')
      if (qa.pack === 'slow') return new Promise(resolve => { qa.resolve = resolve })
      return qa.pack
    }
    static async install(opts) {
      qa.installs.push(opts)
      if (!qa.installOK) return false
      qa.pack = 'available'
      return true
    }
    set processLocally(value) { this.local = value }
    get processLocally() { return this.local }
    start(track) {
      qa.speakers.push(this)
      this.track = track
      this.onstart?.()
      this.onaudiostart?.()
    }
    emit(...items) {
      this.onresult?.({resultIndex: 0, results: items.map(([transcript, isFinal, speechStartTime, speechEndTime]) =>
        ({0: {transcript}, isFinal, speechStartTime, speechEndTime}))})
    }
    stop() {
      this.stopped = true
      if (qa.endMode === 'timeout') return
      const {last, endMode} = qa
      setTimeout(() => {
        if (endMode === 'final') this.emit([last, true])
        this.onend?.()
      }, 160)
    }
    abort() { this.aborted = true; this.onend?.() }
  }
  Object.defineProperty(window, 'SpeechRecognition', {configurable: true, value: LocalSpeech})
  Object.defineProperty(window, 'webkitSpeechRecognition', {configurable: true, value: undefined})
}
async function check(engine) {
  const browser = await pw[engine].launch(engine === 'chromium' ? {executablePath: process.env.CHROMIUM_PATH} : {})
  try {
    const context = await browser.newContext({viewport: {width: 390, height: 844}, hasTouch: true})
    const p = await context.newPage()
    const errors = [], requests = []
    p.setDefaultTimeout(5800)
    p.on('pageerror', e => errors.push(e.message))
    p.on('dialog', d => d.accept())
    p.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()) })
    await p.addInitScript(installDoubles)
    await p.goto(url)
    const click = selector => p.locator(selector).click()
    const values = () => p.locator('[data-seg-edit]').evaluateAll(inputs => inputs.map(i => i.value))
    const status = pattern => p.waitForFunction(source => new RegExp(source, 'i').test(document.querySelector('#speechNotice').textContent), pattern.source)
    const count = () => p.locator('[data-rec]').count()
    const start = async (id = '#btnRecAudio') => {
      await click(id)
      await p.waitForSelector('#discard')
      await p.waitForTimeout(380)
    }
    const finish = async () => {
      const n = await count()
      await click('#btnStopRec')
      await p.waitForFunction(n => document.querySelectorAll('[data-rec]').length === n + 1, n)
      assert.ok(await p.evaluate(() => qa.tracks.every(t => t.readyState === 'ended')))
    }
    await p.waitForSelector('#workspaceCard')
    await p.check('#chkSpeech')
    await status(/Sprachpaket/)
    assert.equal(await p.isVisible('#btnSpeechSetup'), true)
    assert.equal(await p.isDisabled('#btnRecAudio'), true)
    assert.deepEqual(await p.evaluate(() => [qa.devices, qa.installs]), [[], []])
    await p.evaluate(() => qa.installOK = false)
    await click('#btnSpeechSetup')
    await status(/nicht installiert|fehlgeschlagen/)
    await p.evaluate(() => qa.installOK = true)
    await click('#btnSpeechSetup')
    await status(/bereit/)
    assert.deepEqual(await p.evaluate(() => qa.devices), [])
    assert.ok(await p.evaluate(() => [...qa.installs,...qa.checks].every(o => o.processLocally === true && o.langs.join() === 'de-DE')))
    await start()
    assert.ok(await p.evaluate(() => {
      const s = qa.speakers[0]
      return s.track === qa.tracks[0] && s.lang === 'de-DE' && s.processLocally && s.continuous && s.interimResults
    }))
    await p.evaluate(() => {
      qa.speakers[0].emit(['Mein letzter', false])
      document.addEventListener('click', e => {
        if (e.target.id === 'btnStopRec') {
          qa.locked = ['btnPrint','btnExpSrt','btnExpVtt','btnExpMd'].every(id => document.getElementById(id).disabled)
            && document.getElementById('workspaceCard').inert
        }
      })
    })
    assert.match(await p.innerText('#liveInterim'), /Mein letzter/)
    await finish()
    assert.ok(await p.evaluate(() => qa.locked && !document.getElementById('workspaceCard').inert))
    assert.deepEqual(await values(), ['Mein letzter Satz'])
    await p.reload()
    await p.waitForSelector('[data-seg-edit]')
    assert.deepEqual(await values(), ['Mein letzter Satz'])
    for (const id of ['#btnExpSrt', '#btnExpVtt', '#btnExpMd']) {
      const [download] = await Promise.all([p.waitForEvent('download'), click(id)])
      const text = fs.readFileSync(await download.path(), 'utf8')
      assert.match(text, /Mein letzter Satz/)
      if (id !== '#btnExpMd') {
        const times = text.match(/00:00:(\d{2}[.,]\d{3}) --> 00:00:(\d{2}[.,]\d{3})/)
        const [from, to] = times.slice(1).map(s => Number(s.replace(',', '.')))
        assert.ok(from < .25 && to > from && to < 4)
      }
    }
    await p.evaluate(() => { qa.pack = 'available'; qa.last = 'Vor der Pause' })
    await p.check('#chkSpeech')
    await status(/bereit/)
    await start()
    await click('#btnPauseRec')
    await p.waitForFunction(() => !document.querySelector('#btnPauseRec').disabled)
    assert.match(await p.innerText('#liveInterim'), /Vor der Pause/)
    await click('#btnPauseRec')
    await p.waitForTimeout(360)
    await p.evaluate(() => {
      qa.speakers[0].emit(['Verspätet', true])
      const s = qa.speakers[1]
      s.emit(['Nach der Pause', true, 0, .12])
      s.emit(['Nach der Pause', true, 0, .12], ['Es geht weiter', false, .14, .23])
      qa.endMode = 'end'
      s.emit(['Nach der Pause', true, 0, .12], ['Es geht weiter', true, .14, .28])
    })
    await finish()
    assert.deepEqual(await values(), ['Vor der Pause', 'Nach der Pause', 'Es geht weiter'])
    // The chosen source is the captured stream. Never open a second microphone.
    await p.evaluate(() => { qa.displayAudio = false })
    const before = await count()
    await click('#btnRecScreen')
    await status(/Kein Ton/)
    assert.equal(await count(), before)
    assert.ok(await p.evaluate(() => qa.tracks.every(t => t.readyState === 'ended')))
    await p.evaluate(() => { qa.displayAudio = true; qa.endMode = 'final'; qa.last = 'Ton aus dem Tab' })
    await start('#btnRecScreen')
    assert.ok(await p.evaluate(() => qa.speakers.at(-1).track === qa.tracks.at(-1)))
    assert.deepEqual(await p.evaluate(() => qa.devices), ['microphone', 'screen', 'screen'])
    await finish()
    assert.deepEqual(await values(), ['Ton aus dem Tab'])
    await p.check('#includeMic')
    await start('#btnRecScreen')
    assert.ok(await p.evaluate(() => {
      const t = qa.speakers.at(-1).track
      return t.kind === 'audio' && !qa.tracks.includes(t) && qa.devices.slice(-2).join() === 'screen,microphone'
    }))
    await click('#discard')
    await p.waitForSelector('#discard', {state:'hidden'})
    assert.ok(await p.evaluate(() => qa.speakers.at(-1).aborted && qa.tracks.every(t => t.readyState === 'ended')))
    assert.equal(await count(), before + 1)

    // A native recognizer can restart both timestamps at zero after silence.
    // The next cue must follow the actual new sound, not the previous subtitle.
    if (engine === 'chromium') {
      await start()
      await p.evaluate(() => {
        qa.speakers.at(-1).emit(['Vor der Stille', true, 0, .28])
        qa.level.gain.value = 0
      })
      await p.waitForTimeout(1850)
      await p.evaluate(() => { qa.level.gain.value = 1 })
      await p.waitForTimeout(310)
      await p.evaluate(() => {
        qa.speakers.at(-1).emit(['Vor der Stille', true, 0, .28], ['Nach der Stille', true, 0, .25])
        qa.endMode = 'end'
      })
      await finish()
      const [subtitles] = await Promise.all([p.waitForEvent('download'), click('#btnExpSrt')])
      const [first, second] = fs.readFileSync(await subtitles.path(), 'utf8').trim().split('\n\n')
      assert.match(first, /Vor der Stille/)
      assert.match(second, /00:00:02,\d{3} --> 00:00:0[23],\d{3}\nNach der Stille/)
    }

    // Browser ended the session between phrases. Stale callbacks, discard
    // and a recorder that never produces an end event must be isolated.
    await start()
    const sessions = await p.evaluate(() => {
      const sr = qa.speakers.at(-1)
      sr.emit(['Erster Teil',true])
      sr.onend()
      return qa.speakers.length
    })
    await p.waitForFunction(n => qa.speakers.length === n+1, sessions)
    await p.evaluate(() => {
      qa.speakers.at(-2).emit(['Veraltet',true])
      qa.speakers.at(-1).emit(['Zweiter Teil', false])
      qa.endMode = 'timeout'
    })
    await p.waitForTimeout(140)
    await finish()
    assert.deepEqual(await values(), ['Erster Teil', 'Zweiter Teil'])
    assert.ok(await p.isVisible('#checkDraft'))
    assert.ok(await p.evaluate(() => qa.speakers.at(-1).aborted))
    await p.evaluate(() => qa.speakers.at(-1).emit(['Zu spät', true]))
    const draft = p.locator('[data-seg-edit]').last()
    await draft.fill('Bearbeitet')
    await draft.blur()
    await p.waitForSelector('#checkDraft', {state: 'hidden'})
    await p.reload()
    await p.waitForSelector('[data-seg-edit]')
    assert.deepEqual(await values(), ['Erster Teil', 'Bearbeitet'])
    await p.evaluate(() => { qa.pack = 'available' })
    await p.check('#chkSpeech')
    await status(/bereit/)
    await start()
    await p.evaluate(() => {
      qa.speakers[0].onerror({error: 'not-allowed'})
      qa.speakers[0].emit(['Nicht speichern', true])
    })
    await status(/blockiert/)
    await finish()
    assert.deepEqual(await values(), [])
    assert.ok(await p.isVisible('#btnTranscribe'))
    assert.equal(await p.evaluate(() => qa.speakers.length), 1)
    await p.uncheck('#chkSpeech')
    for (const [pack, message] of [['throws',/blockiert/], ['unavailable',/nicht verfügbar/], ['downloading',/heruntergeladen/]]) {
      await p.evaluate(value => qa.pack = value, pack)
      await p.check('#chkSpeech')
      await status(message)
      assert.ok(await p.isDisabled('#btnRecAudio'))
      await p.uncheck('#chkSpeech')
    }
    await p.evaluate(() => { qa.pack = 'slow' })
    await p.check('#chkSpeech')
    await p.waitForFunction(() => !!qa.resolve)
    await p.uncheck('#chkSpeech')
    await p.evaluate(() => qa.resolve('downloadable'))
    assert.ok(await p.isHidden('#btnSpeechSetup'))
    assert.ok(await p.isEnabled('#btnRecAudio'))

    // The two browsers differ in their native ability to stream saved media.
    if (await p.evaluate(() => typeof HTMLMediaElement.prototype.captureStream === 'function')) {
      await p.evaluate(() => { qa.pack = 'available'; qa.last = 'Aus der Aufnahme'; qa.endMode = 'final' })
      const reopen = async () => {
        await click('#btnTranscribe')
        await click('#btnSavedStart')
        await p.waitForSelector('#btnSavedApply')
        assert.match(await p.innerText('#savedText'), /Aus der Aufnahme/)
      }
      await reopen()
      await p.keyboard.press('Escape')
      await p.waitForSelector('#savedSpeechDialog', {state: 'hidden'})
      assert.deepEqual(await values(), [])
      await reopen()
      const other = await p.context().newPage()
      await other.goto(url)
      await other.waitForSelector('#btnTranscribe')
      await other.fill('#newSegText', 'Parallel notiert')
      await other.click('#btnAddSeg')
      await other.waitForSelector('[data-seg-edit]')
      await click('#btnSavedApply')
      await p.waitForFunction(() => document.getElementById('savedNotice').textContent.includes('Nicht gespeichert'))
      await click('#btnSavedClose')
      await other.close()
      await p.reload()
      await p.waitForSelector('[data-seg-edit]')
      assert.deepEqual(await values(), ['Parallel notiert'])
      await start()
      await finish()
      await p.evaluate(() => { qa.pack = 'available'; qa.last = 'Aus der Aufnahme' })
      await reopen()
      await click('#btnSavedApply')
      await p.waitForSelector('[data-seg-edit]')
      assert.deepEqual(await values(), ['Aus der Aufnahme'])
      assert.deepEqual(await p.evaluate(() => qa.devices), ['microphone'])
      assert.ok(await p.isHidden('#btnTranscribe'))
      await p.reload()
      await p.waitForSelector('[data-seg-edit]')
      assert.deepEqual(await values(), ['Aus der Aufnahme'])
    } else {
      await click('#btnTranscribe')
      assert.match(await p.innerText('#savedNotice'), /Originalaufnahme herunterladen/)
      await click('#btnSavedClose')
    }

    // A browser exposing only the potentially remote API must never be used.
    await p.evaluate(() => {
      window.cloudCalls = 0
      Object.defineProperty(window, 'SpeechRecognition', {value: undefined, configurable: true})
      Object.defineProperty(window, 'webkitSpeechRecognition', {value: class { constructor() { cloudCalls++ } }})
    })
    await p.check('#chkSpeech')
    await status(/keine lokale/)
    assert.ok(await p.isDisabled('#btnRecScreen'))
    await p.uncheck('#chkSpeech')
    await start()
    await finish()
    assert.equal(await p.evaluate(() => cloudCalls), 0)
    assert.deepEqual(await values(), [])
    assert.deepEqual(errors, [])
    assert.deepEqual(requests, [])
    console.log(engine, 'OK')
  } finally { await browser.close() }
}
;(async () => {
  for (const engine of (process.argv.length > 2 ? process.argv.slice(2) : ['chromium', 'webkit'])) await check(engine)
})().catch(err => { console.error(err); process.exitCode = 1 })
