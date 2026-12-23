import crypto from 'node:crypto';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:8787';
const TOKEN = fs.readFileSync('.dev.vars', 'utf8').split(/\r?\n/).find((l) => l.startsWith('BOT_TOKEN='))?.slice(10)?.trim() || '123456:fake-test-token';

function hmac(key, data) { return crypto.createHmac('sha256', key).update(data).digest('hex'); }
function initData(user) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = hmac('WebAppData', TOKEN);
  fields.hash = hmac(secret, check);
  return new URLSearchParams(fields).toString();
}
async function call(path, user, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(user), ...(options.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const seedUser = async (id, username, firstName, skills, about) => {
  await call('/api/me', { id, username, first_name: firstName }, { method: 'PUT', body: JSON.stringify({ name: firstName, about: about || 'Тестовый участник', skills }) });
  const me = await call('/api/me', { id, username, first_name: firstName });
  return me;
};

const meA = await seedUser(9101, 'browser_a', 'Тест А', ['React', 'Figma'], 'Тестовый участник А');
const meB = await seedUser(9102, 'browser_b', 'Тест Б', ['Python', 'React'], 'Тестовый участник Б');
console.log('A db id', meA.id, 'B db id', meB.id);

// Общий проект: А владелец, Б участник по заявке/подтверждению.
const project = await call('/api/projects', { id: 9101, username: 'browser_a', first_name: 'Тест А' }, { method: 'POST', body: JSON.stringify({ title: 'Тестовый проект', description: 'Проект для проверки ленты чатов и следов', positions: [{ title: 'Разработчик', description: 'Писать код', skills: ['React'] }] }) });
console.log('project', project.id, 'position', project.positions[0].id);
await call(`/api/projects/${project.id}/apply`, { id: 9102, username: 'browser_b', first_name: 'Тест Б' }, { method: 'POST', body: JSON.stringify({ positionId: project.positions[0].id }) });
const actA = await call('/api/activity', { id: 9101, username: 'browser_a', first_name: 'Тест А' });
const app = actA.applications.find((a) => a.project_id === project.id);
await call(`/api/applications/${app.id}/decision`, { id: 9101, username: 'browser_a', first_name: 'Тест А' }, { method: 'POST', body: JSON.stringify({ accept: true }) });
await call(`/api/applications/${app.id}/confirm`, { id: 9102, username: 'browser_b', first_name: 'Тест Б' }, { method: 'POST', body: JSON.stringify({ accept: true }) });

// Запись помощи от А.
const post = await call('/api/help', { id: 9101, username: 'browser_a', first_name: 'Тест А' }, { method: 'POST', body: JSON.stringify({ type: 'need', title: 'Ручной тест: нужна помощь', description: 'Проверяем ленту помощи', link: '', skills: ['React'] }) });
console.log('help post', post.id);

// Отклик Б с чатом.
const resp = await call(`/api/help/${post.id}/respond`, { id: 9102, username: 'browser_b', first_name: 'Тест Б' }, { method: 'POST', body: JSON.stringify({ text: 'Помогу с интерфейсом' }) });
console.log('help response', resp.id, 'thread', resp.threadId);
await call(`/api/relay/${resp.threadId}/messages`, { id: 9102, username: 'browser_b', first_name: 'Тест Б' }, { method: 'POST', body: JSON.stringify({ text: 'Привет, А! Начинаю.' }) });

// Для входа в браузере: создаём код для Telegram id 9101 ( Тест А).
const code = '910101';
const codeHash = crypto.createHash('sha256').update(code).digest('hex');
const expires = Math.floor(Date.now() / 1000) + 30 * 60;
// В локальной базе login_codes telegram_id должен совпасть с initData.id: вставляем через API нет; поэтому делаем прямую запись через wrangler d1.
const { execFileSync } = await import('node:child_process');
const sql = `INSERT OR REPLACE INTO login_codes (code_hash, telegram_id, expires_at) VALUES ('${codeHash}', 9101, ${expires});`;
try {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'buildmate-db', '--local', '--command', sql], { stdio: 'pipe', shell: true });
} catch (e) { console.log('login code insert failed', e.message || e); }
console.log('login code for browser: 910101 (user 9101)');

// След А о Б.
const review = await call('/api/reviews', { id: 9101, username: 'browser_a', first_name: 'Тест А' }, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: meB.id, text: 'Быстро собрал прототип' }) });
console.log('review', review.id);
console.log('seed done');
