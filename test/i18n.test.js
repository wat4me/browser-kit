import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { named } from '../lib/client.js'

test('center-i18n dictionary parity and label helpers', async () => {
  const source = await readFile(new URL('../studio/center-i18n.mjs', import.meta.url), 'utf8')
  const zhBlock = source.match(/zh:\s*\{([\s\S]*?)\n  \},\n  en:/)?.[1]
  const enBlock = source.match(/en:\s*\{([\s\S]*?)\n  \}\n\}/)?.[1]
  assert.ok(zhBlock && enBlock)
  const keysOf = block => [...block.matchAll(/^\s*'([^']+)':/gm)].map(m => m[1])
  const zhKeys = new Set(keysOf(zhBlock))
  const enKeys = new Set(keysOf(enBlock))
  assert.deepEqual([...zhKeys].filter(k => !enKeys.has(k)), [], 'missing en keys')
  assert.deepEqual([...enKeys].filter(k => !zhKeys.has(k)), [], 'missing zh keys')

  const mod = await import('../studio/center-i18n.mjs')
  const store = new Map()
  const prevDoc = globalThis.document
  const prevLS = globalThis.localStorage
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const setNav = (language, languages) => Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { language, languages }
  })
  globalThis.document = { cookie: '', documentElement: { lang: '' } }
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  try {
    setNav('en-US', ['en-US'])
    assert.equal(mod.getLang(), 'en')
    setNav('ja-JP', ['ja-JP'])
    assert.equal(mod.getLang(), 'en')
    setNav('en-US', ['en-US', 'zh-CN'])
    assert.equal(mod.getLang(), 'en')
    setNav('zh-TW', ['zh-TW'])
    assert.equal(mod.getLang(), 'zh')
    setNav('zh-CN', ['zh-CN', 'en-US'])
    assert.equal(mod.getLang(), 'zh')

    // Explicit preference overrides browser locale
    setNav('en-US', ['en-US'])
    mod.setLang('zh')
    assert.equal(mod.getLang(), 'zh')
    assert.equal(mod.actionLabel('click'), '点击')
    assert.equal(mod.sourceLabel('cli'), '命令行')
    assert.equal(mod.warningLabel('positional-locator'), '位置选择器')
    assert.equal(mod.storageErrorLabel('SCREENSHOT_FAILED'), '截图保存失败')
    assert.equal(mod.errorLabel('STALE_REF'), '元素引用已失效 (STALE_REF)')
    assert.equal(mod.statusLabel('running'), '运行中')
    assert.equal(mod.t('studio.controlsCount', { n: 5 }), '5 个控件')

    mod.setLang('en')
    assert.equal(mod.getLang(), 'en')
    assert.equal(globalThis.document.documentElement.lang, 'en')
    assert.equal(mod.actionLabel('click'), 'Click')
    assert.equal(mod.sourceLabel('cli'), 'CLI')
    assert.equal(mod.warningLabel('positional-locator'), 'Positional locator')
    assert.equal(mod.storageErrorLabel('SCREENSHOT_FAILED'), 'Screenshot save failed')
    assert.equal(mod.errorLabel('STALE_REF'), 'Stale reference (STALE_REF)')
    assert.equal(mod.statusLabel('running'), 'Running')
    assert.equal(mod.t('studio.controlsCount', { n: 5 }), '5 controls')
    assert.equal(mod.warningLabel('custom-warning'), 'custom-warning')
  } finally {
    globalThis.document = prevDoc
    globalThis.localStorage = prevLS
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc)
    else delete globalThis.navigator
  }
})

test('Studio and Execution Center switch cleanly between zh and en with persistence', { timeout: 60000 }, async t => {
  const cwd = process.cwd(), dir = await mkdtemp(join(tmpdir(), 'kit-i18n-'))
  const browser = await chromium.launch({ channel: 'chrome' })
  process.chdir(dir)
  const { center } = await import('../lib/center.js')
  const app = await center()
  t.after(async () => {
    await browser.close()
    await named('i18n', { cmd: 'close', force: true }).catch(() => {})
    await app.close()
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 })
  })
  const url = 'data:text/html,' + encodeURIComponent('<button id="go">Go</button>')
  await named('i18n', { cmd: 'open', url }, { run: 'i18n-run' })
  await named('i18n', { cmd: 'click', ref: 'e1' })

  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(10000)

  // Studio default Chinese with localized timeline labels
  await page.goto((await named('i18n', { cmd: 'show' })).studio)
  await page.waitForSelector('#events article')
  assert.equal(await page.innerText('#toggle'), '接管页面')
  assert.match(await page.innerText('#events'), /点击/)
  assert.match(await page.innerText('#events'), /命令行/)

  // Switch Studio to English and verify cookie persistence across reload
  await page.click('#langToggle')
  assert.equal(await page.innerText('#toggle'), 'Take over')
  assert.equal(await page.innerText('#langToggle'), '中文')
  assert.match(await page.innerText('#events'), /Click/)
  assert.match(await page.innerText('#events'), /CLI/)
  await page.reload()
  await page.waitForSelector('#events article')
  assert.equal(await page.innerText('#toggle'), 'Take over')
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
  await page.click('#langToggle')
  assert.equal(await page.innerText('#toggle'), '接管页面')

  // Execution Center list & live sessions toggle
  await page.goto(app.url)
  await page.waitForSelector('#langToggle')
  assert.match(await page.innerText('.product-nav'), /执行中心/)
  await page.click('#langToggle')
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('.product-nav')
  assert.match(await page.innerText('.product-nav'), /Execution Center/)
  assert.match(await page.innerText('.product-nav'), /Live Sessions/)
  await page.getByRole('link', { name: 'Live Sessions' }).click()
  await page.waitForSelector('#refresh-live')
  assert.match(await page.innerText('h1'), /Live Sessions/)
  await page.click('#langToggle')
  await page.waitForSelector('#refresh-live')
  assert.match(await page.innerText('h1'), /实时会话/)

  // Fresh English browser context defaults to English without toggling
  const enCtx = await browser.newContext({ locale: 'en-US' })
  try {
    const enPage = await enCtx.newPage()
    enPage.on('pageerror', e => errors.push(e.message))
    enPage.setDefaultTimeout(10000)
    await enPage.goto((await named('i18n', { cmd: 'show' })).studio)
    await enPage.waitForSelector('#events article')
    assert.equal(await enPage.innerText('#toggle'), 'Take over')
    assert.equal(await enPage.evaluate(() => document.documentElement.lang), 'en')
    await enPage.goto(app.url)
    await enPage.waitForSelector('.product-nav')
    assert.match(await enPage.innerText('.product-nav'), /Execution Center/)
    assert.match(await enPage.innerText('.product-nav'), /Live Sessions/)
  } finally {
    await enCtx.close()
  }

  assert.deepEqual(errors, [])
})
