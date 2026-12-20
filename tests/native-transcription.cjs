// Optional real Chrome check. Only the media input is synthetic. Browser speech
// recognition, package installation, MediaRecorder, storage and exports are real.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')

async function test() {
  const [optIn, fixture] = process.argv.slice(2)
  assert.ok(optIn === '--install-de' && fixture && process.env.CHROMIUM_PATH,
    'Siehe docs/TESTS.md. CHROMIUM_PATH und --install-de mit einer synthetischen Test-WAV angeben.')
  const wav = fs.readFileSync(fixture)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-check-'))
  let context
  try {
    // Let Chrome install and load its own on-device components in this profile.
    context = await chromium.launchPersistentContext(dir, {
      executablePath: process.env.CHROMIUM_PATH, chromiumSandbox: true, ignoreDefaultArgs: true,
      args: ['--headless', '--remote-debugging-pipe', '--user-data-dir=' + dir, '--no-first-run',
        '--no-default-browser-check', '--disable-sync', '--disable-extensions',
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
    })
    const p = context.pages()[0]
    p.setDefaultTimeout(9000)
    const errors = [], requests = []
    p.on('pageerror', e => errors.push(e.message))
    await p.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href)
    await p.waitForSelector('#workspaceCard')
    await p.check('#chkSpeech')
    await p.waitForFunction(() => !document.getElementById('btnSpeechSetup').hidden || !document.getElementById('btnRecAudio').disabled)
    if (await p.isVisible('#btnSpeechSetup')) {
      assert.match(await p.innerText('#btnSpeechSetup'), /Deutsch installieren/)
      await p.click('#btnSpeechSetup')
    }
    await p.waitForFunction(() => !document.querySelector('#btnRecAudio').disabled, null, {timeout: 150000})
    assert.match(await p.innerText('#speechNotice'), /bereit/)
    console.log('Sprachpaket bereit')
    await context.setOffline(true)
    p.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()) })
    const duration = await p.evaluate(async bytes => {
      const audio = new AudioContext()
      const buffer = await audio.decodeAudioData(Uint8Array.from(atob(bytes), x => x.charCodeAt(0)).buffer)
      window.devices = []
      const stream = async screen => {
        devices.push(screen ? 'screen' : 'mic')
        await audio.resume()
        const out = audio.createMediaStreamDestination(), source = audio.createBufferSource()
        source.buffer = buffer
        source.connect(out)
        if (screen) {
          const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
          setInterval(() => ctx.fillRect(0, 0, 10, 10), 50)
          out.stream.addTrack(canvas.captureStream(10).getVideoTracks()[0])
        }
        source.start(audio.currentTime + .5)
        return out.stream
      }
      Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia: () => stream(false), getDisplayMedia: () => stream(true) }
      })
      return buffer.duration
    }, wav.toString('base64'))
    assert.ok(duration > 4 && duration < 60, 'Kurze, deutschsprachige Test-WAV erforderlich')
    const transcript = () => p.locator('[data-seg-edit]').evaluateAll(els => els.map(x => x.value).join(' '))
    const expectWords = text => assert.match(text, /deutsche Spracherkennung/i)
    const expectEnd = text => assert.match(text, /schönen Tag/i)
    const waitForResult = async () => {
      await p.waitForSelector('#btnSavedApply', {timeout: (duration + 12) * 1000})
      expectWords(await p.innerText('#savedText'))
      expectEnd(await p.innerText('#savedText'))
      await p.click('#btnSavedApply')
      await p.waitForSelector('[data-seg-edit]')
    }
    for (const mode of ['mic', 'screen', 'saved']) {
      const count = await p.locator('[data-rec]').count()
      if (mode === 'saved') await p.uncheck('#chkSpeech')
      await p.click(mode === 'screen' ? '#btnRecScreen' : '#btnRecAudio')
      await p.waitForSelector('#discard')
      await p.waitForTimeout((duration + .8) * 1000)
      if (mode !== 'saved') expectWords(await p.textContent('#liveInterim'))
      await p.click('#btnStopRec')
      await p.waitForFunction(n => document.querySelectorAll('[data-rec]').length === n + 1, count)
      if (mode === 'saved') {
        assert.equal(await transcript(), '')
        await p.click('#btnTranscribe')
        await p.click('#btnSavedStart')
        await waitForResult()
      }
      expectWords(await transcript())
      expectEnd(await transcript())
      for (const id of ['#btnExpSrt', '#btnExpVtt', '#btnExpMd']) {
        const [download] = await Promise.all([p.waitForEvent('download'), p.click(id)])
        const result = fs.readFileSync(await download.path(), 'utf8')
        expectWords(result)
        expectEnd(result)
      }
      console.log(mode, 'OK')
    }
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btnSpeechFile')])
    await chooser.setFiles(fixture)
    await p.click('#btnSavedStart')
    await waitForResult()
    const [original] = await Promise.all([p.waitForEvent('download'), p.click('#btnDlWebm')])
    assert.deepEqual(fs.readFileSync(await original.path()), wav)
    assert.deepEqual(await p.evaluate(() => devices), ['mic', 'screen', 'mic'])
    await p.reload()
    await p.waitForSelector('[data-seg-edit]')
    expectWords(await transcript())
    expectEnd(await transcript())
    assert.equal(await p.inputValue('#recTitleInput'), path.parse(fixture).name)
    assert.deepEqual(requests, [])
    assert.deepEqual(errors, [])
    console.log('Datei, Originaldownload, Neustart und Offline-Betrieb OK')
  } finally {
    if (context) await context.close()
    fs.rmSync(dir, {recursive: true, force: true})
  }
}
test().catch(error => { console.error(error); process.exitCode = 1 })
