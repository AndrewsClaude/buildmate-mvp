// Ассеты презентации: макет чата бота (скриншот HTML) и QR-код на бота.
import { chromium } from 'playwright-core';
import QRCode from 'qrcode';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await page.goto('file:///' + path.join(DIR, 'bot-mock.html').replace(/\\/g, '/'));
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(DIR, 'screens', 'bot-chat.png') });
await browser.close();

await QRCode.toFile(path.join(DIR, 'screens', 'bot-qr.png'), 'https://t.me/BuildMateMVP_Bot', {
  width: 600, margin: 1, color: { dark: '#12100E', light: '#FFFFFF' },
});
console.log('assets ok');
