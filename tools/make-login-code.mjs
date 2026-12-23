import crypto from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const code = process.argv[2];
if (!/^\d{6}$/.test(code || '')) { console.log('Укажи 6 цифр: node tools/make-login-code.mjs 123456'); process.exit(1); }
const telegramId = Number(process.argv[3] || '9101');
const codeHash = crypto.createHash('sha256').update(code).digest('hex');
const expires = Math.floor(Date.now() / 1000) + 30 * 60;
const sql = `INSERT OR REPLACE INTO login_codes (code_hash, telegram_id, expires_at) VALUES ('${codeHash}', ${telegramId}, ${expires});`;
writeFileSync('tools/_login.sql', sql);
try {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'buildmate-db', '--local', '--file=tools/_login.sql'], { encoding: 'utf8', shell: true });
  console.log(out.split('\n').filter((l) => l.includes('written') || l.includes('error') || l.includes('Error')).join('\n') || out.slice(0, 500));
} catch (e) {
  console.log('Ошибка:', e?.message || String(e));
  process.exit(1);
}
console.log(`Код ${code} для telegram_id ${telegramId} готов. Он живёт 30 минут и работает один раз.`);
