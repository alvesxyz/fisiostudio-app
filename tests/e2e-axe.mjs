// Percorre os ecrãs principais com cada perfil e corre o axe-core (WCAG 2.0/2.1/2.2 A e AA).
// Uso: APP_URL=http://localhost:8000/ FS_PHYSIO_EMAIL=… FS_PHYSIO_PASSWORD=… FS_PATIENT_EMAIL=… FS_PATIENT_PASSWORD=… node tests/e2e-axe.mjs
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axeSrc = readFileSync(process.env.AXE_PATH || require.resolve('axe-core/axe.min.js'), 'utf8');

const URL = process.env.APP_URL || 'http://localhost:8000/';
const OUT = process.env.SHOTS || 'tests/screens';
mkdirSync(OUT, { recursive: true });
const env = (k) => { if (!process.env[k]) { console.error('Falta a variável ' + k); process.exit(2); } return process.env[k]; };
let failures = 0;
const results = [];
const slug = (s) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join('-');

async function audit(page, name) {
  await page.waitForTimeout(600);
  await page.evaluate(axeSrc);
  const r = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  const v = r.violations.filter((x) => x.impact !== 'minor');
  results.push({ name, violations: v.length });
  console.log(`${v.length ? '✗' : '✓'} ${name}: ${v.length} problemas`);
  for (const x of v) {
    failures++;
    console.log(`   [${x.impact}] ${x.id}: ${x.help}`);
    x.nodes.slice(0, 3).forEach((n) => console.log('      ' + n.target.join(' '), n.failureSummary?.split('\n')[1] ?? ''));
  }
  await page.screenshot({ path: `${OUT}/${slug(name)}.png`, fullPage: true });
}

async function login(page, email, password) {
  await page.goto(URL + '#/entrar');
  await page.waitForSelector('#f-login');
  await page.fill('#f-login input[type=email]', email);
  await page.fill('#f-login input[type=password]', password);
  await page.click('#f-login button[type=submit]');
  await page.waitForFunction(() => !location.hash.startsWith('#/entrar'), null, { timeout: 15000 });
  await page.waitForTimeout(1500);
}
// A app marca body[data-view] quando o ecrã acabou de desenhar.
const go = async (page, hash) => {
  await page.goto(URL + hash);
  await page.waitForFunction((h) => document.body.dataset.view === h, hash, { timeout: 15000 });
};

const browser = await chromium.launch();
const mk = () => browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-PT', timezoneId: 'Europe/Lisbon' });
const watch = (page) => page.on('pageerror', (e) => { failures++; console.log('   erro JS:', e.message); });

{ // Público
  const page = await (await mk()).newPage(); watch(page);
  await go(page, '#/entrar'); await audit(page, 'publico entrar');
  await go(page, '#/privacidade'); await audit(page, 'publico privacidade');
}
{ // Utente
  const ctx = await mk(); const page = await ctx.newPage(); watch(page);
  await login(page, env('FS_PATIENT_EMAIL'), env('FS_PATIENT_PASSWORD'));
  if (await page.$('#f-w')) {
    await audit(page, 'utente boas vindas');
    for (const c of await page.$$('#f-w input[type=checkbox]')) await c.check();
    await page.click('#f-w button[type=submit]');
    await page.waitForTimeout(1500);
  }
  for (const [h, n] of [['#/hoje', 'utente hoje'], ['#/semana', 'utente semana'], ['#/consultas', 'utente consultas'], ['#/mensagens', 'utente mensagens'], ['#/conta', 'utente conta']]) { await go(page, h); await audit(page, n); }
  await go(page, '#/hoje');
  const ex = await page.$('.ex h2 a');
  if (ex) { await ex.click(); await page.waitForSelector('#done'); await audit(page, 'utente exercicio'); } else { failures++; console.log('✗ não há exercícios hoje para abrir'); }
  // Offline: o ecrã Hoje continua a abrir a partir da cópia local
  await go(page, '#/hoje'); await page.waitForTimeout(1500);
  await ctx.setOffline(true); await page.reload(); await page.waitForFunction(() => document.body.dataset.view === '#/hoje', null, { timeout: 15000 });
  const offline = await page.isVisible('#offline') && await page.isVisible('.panel-dark');
  console.log(`${offline ? '✓' : '✗'} offline: Hoje abre sem rede`); if (!offline) failures++;
  await audit(page, 'utente hoje offline');
  await ctx.setOffline(false);
}
{ // Fisioterapeuta
  const page = await (await mk()).newPage(); watch(page);
  await login(page, env('FS_PHYSIO_EMAIL'), env('FS_PHYSIO_PASSWORD'));
  for (const [h, n] of [['#/utentes', 'fisio utentes'], ['#/utentes/novo', 'fisio novo utente'], ['#/exercicios', 'fisio exercicios'], ['#/marcacoes', 'fisio marcacoes'], ['#/mensagens', 'fisio mensagens']]) { await go(page, h); await audit(page, n); }
  await go(page, '#/utentes'); await page.click('table a'); await page.waitForSelector('#h-prog'); await audit(page, 'fisio ficha utente');
  await page.setViewportSize({ width: 1280, height: 900 }); await go(page, '#/utentes'); await audit(page, 'fisio utentes desktop');
}
await browser.close();
console.log(`\n${failures ? '✗' : '✓'} ${results.length} ecrãs auditados, ${failures} problemas.`);
process.exit(failures ? 1 : 0);
