import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'

function freePort(): Promise<number> { return new Promise((res) => { const s = createServer(); s.listen(0,'127.0.0.1',()=>{const a=s.address(); const p=typeof a==='object'&&a?a.port:0; s.close(()=>res(p))}) }) }
const port = await freePort(); const base=`http://127.0.0.1:${port}`
const home = join(tmpdir(), `probe-${Date.now()}`); mkdirSync(home,{recursive:true})
const token='probe-token'
const server = spawn(join(process.cwd(),'node_modules/.bin/tsx'),['server.ts'],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'production',PORT:String(port),AGENT_ENV_HOME:home,AGENT_ENV_UI_TOKEN:token,AGENT_ENV_DEMO:'1'},stdio:'ignore'})
for (let i=0;i<120;i++){ try{ const r=await fetch(`${base}/api/auth/status`); if(r.ok) break }catch{} await new Promise(r=>setTimeout(r,500)) }
const browser = await chromium.launch({executablePath: process.env.AGENT_ENV_BROWSER!, args:['--no-sandbox']})
const page = await (await browser.newContext({viewport:{width:1440,height:900}})).newPage()
await page.goto(`${base}/?lang=en`,{waitUntil:'domcontentloaded'})
await page.locator('#auth-credential').fill(token); await page.locator('#auth-credential').press('Enter')
await page.locator('[data-nav-id]').first().waitFor({state:'visible',timeout:20000})
await page.waitForTimeout(800)
const out = await page.evaluate(`(() => {
  const nav = document.querySelector('[data-nav-id="product"] span span')
  const chain = []
  let n = nav
  while (n && chain.length < 6) { const cs = getComputedStyle(n); chain.push(n.tagName + ' ' + cs.backgroundColor); n = n.parentElement }
  const el = document.querySelector('[data-nav-id="product"] span span')
  const cs = el ? getComputedStyle(el) : null
  return { color: cs && cs.color, bg: cs && cs.backgroundColor, font: cs && cs.fontSize, chain,
    body: getComputedStyle(document.body).backgroundColor,
    html: getComputedStyle(document.documentElement).backgroundColor,
    theme: document.documentElement.dataset.theme }
})()`)
console.log(JSON.stringify(out,null,1))
await browser.close(); server.kill('SIGTERM'); process.exit(0)
