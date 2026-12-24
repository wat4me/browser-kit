import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createSession } from '../index.js'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('record binding, frames, diffs and handoff', async t => {
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  const { send } = createSession(page, { headed: true, recordKeys: ['data-order-id'] })
  await page.setContent(`<div data-row-key="41"><span>Pending</span>
    <button onclick="window.writes++">Edit</button></div>
    <iframe name="child" srcdoc="<button>Nested</button>"></iframe>
    <div data-order-id="A"><button>Pay</button></div>
    <input type="password" aria-label="PIN"><script>window.writes=0</script>`)
  const first = await send({ cmd: 'snap' })
  const ref = label => first.controls.find(c => c.label === label).ref
  const old = { cmd: 'click', ref: ref('Edit') }
  await page.locator('div').first().evaluate(el => el.dataset.rowKey = '42')
  await assert.rejects(send(old), /STALE_REF/)
  assert.equal(await page.evaluate(() => window.writes), 0)
  const diff = await send({ cmd: 'snap', diff: true })
  assert.deepEqual(diff.removed, [old.ref])
  assert.equal(diff.added.length, 1)
  await page.locator('span').evaluate(el => el.innerText = 'Ready')
  const current = { cmd: 'click', ref: diff.added[0].ref }
  assert.equal((await send(current)).executed, true)
  assert.equal(await page.evaluate(() => window.writes), 1)
  await page.locator('[data-order-id]').evaluate(el => el.dataset.orderId = 'B')
  await assert.rejects(send({ cmd: 'click', ref: ref('Pay') }), /STALE_REF/)
  await send({ cmd: 'click', ref: ref('Nested') })
  await send({ cmd: 'fill', ref: ref('PIN'), value: 'SENSITIVE' })
  assert.doesNotMatch(JSON.stringify(await send({ cmd: 'snap' })), /SENSITIVE/)
  await send({ cmd: 'pause' })
  await assert.rejects(send(current), /PAUSED/)
  await page.locator('button').first().click()
  const resumed = await send({ cmd: 'resume', note: 'done' })
  assert.equal(resumed.handoff.note, 'done')
  await send({ cmd: 'snap' })
  for (const result of await Promise.allSettled([send(current), send(current)])) {
    assert.match(result.reason.message, /STALE_REF/)
  }
  assert.equal(await page.evaluate(() => window.writes), 2)
  await page.locator('button').first().evaluate(el => el.disabled = true)
  assert.equal((await send({ cmd: 'snap', diff: true })).changed[0].disabled, true)
})

test('CLI runs from a separate directory and persists only event metadata', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'browser-kit-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
  const input = [{ cmd:'open',url:'data:text/html,<input type=password>' },
    { cmd:'fill',ref:'e1',value:'secret123' }, { cmd:'close' }]
  const result = spawnSync(process.execPath,[cli,'--run=demo'],{
    cwd, input: input.map(c => JSON.stringify(c)).join('\n'), encoding:'utf8', timeout: 30000
  })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(JSON.parse(result.stdout.split('\n')[1]).executed, true)
  const dir = join(cwd,'.browser-kit','demo')
  const log = readFileSync(join(dir,readdirSync(dir)[0]),'utf8')
  assert.equal(log.trim().split('\n').length, 3)
  assert.doesNotMatch(log + result.stdout + result.stderr, /secret123|data:text/)
  const second = spawnSync(process.execPath,[cli,'--run=demo'],{
    cwd, input: '{"cmd":"close"}\n', encoding:'utf8', timeout: 15000
  })
  assert.equal(second.status, 0)
  const report = spawnSync(process.execPath,[cli,'--run=demo','--report'],{ cwd, encoding:'utf8' })
  const summary = JSON.parse(report.stdout)
  assert.equal(summary.sessions, 2)
  assert.equal(summary.events.length, 4)
})
