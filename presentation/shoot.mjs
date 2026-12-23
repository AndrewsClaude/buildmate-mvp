// Съёмка настоящих экранов BuildMate для презентации (Playwright + системный Chrome).
// Запуск: node presentation/shoot.mjs (wrangler dev поднят, данные загружены, код 424242 действует).
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://127.0.0.1:8787/';
const CODE = '424242';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screens');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu'] });

async function login(page, code) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const input = page.locator('input[aria-label="Код входа из бота"]');
  await input.fill(code);
  await page.getByRole('button', { name: 'Войти' }).click();
  await input.waitFor({ state: 'detached', timeout: 15000 });
  await page.waitForTimeout(800);
}

async function shot(page, name) {
  await page.mouse.move(-50, -50);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  console.log('shot', name);
}

// --- Десктоп 1440 ---
let ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
let page = await ctx.newPage();
await login(page, CODE);
await shot(page, 'desk-catalog.png');
await page.getByRole('button', { name: /Открыть проект: Сайт-портфолио/ }).first().click();
await page.waitForTimeout(900);
await shot(page, 'desk-project.png');
await page.goBack().catch(() => {});
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Профиль' }).click();
await page.waitForTimeout(900);
await shot(page, 'desk-profile.png');
await page.getByRole('button', { name: 'Участники' }).click();
await page.waitForTimeout(900);
await shot(page, 'desk-people.png');
await page.getByRole('button', { name: 'Помощь' }).click();
await page.waitForTimeout(900);
await shot(page, 'desk-help.png');
await page.getByRole('button', { name: 'Активность' }).click();
await page.waitForTimeout(900);
await shot(page, 'desk-activity.png');
await ctx.close();

// --- Телефон 390 ---
ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
page = await ctx.newPage();
await login(page, process.env.MOB_CODE || '555555');
await shot(page, 'mob-catalog.png');
await page.getByRole('button', { name: /Открыть проект: Сайт-портфолио/ }).first().click();
await page.waitForTimeout(900);
await shot(page, 'mob-project.png');
await page.goBack().catch(() => {});
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Помощь' }).click();
await page.waitForTimeout(900);
await shot(page, 'mob-help.png');
// Чат Relay: Активность -> список чатов -> первый чат.
await page.getByRole('button', { name: 'Активность' }).click();
await page.waitForTimeout(900);
await page.locator('[aria-label^="Открыть чат с"]').first().click();
await page.waitForTimeout(1100);
await shot(page, 'mob-chat.png');
await ctx.close();

await browser.close();
console.log('done');
