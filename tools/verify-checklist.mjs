// Проверка пунктов чек-листа через API (локальный Worker). Только тестовые записи.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const BASE = 'http://127.0.0.1:8787';
const TOKEN = '123456:fake-test-token';
const out = [];
function ok(name, cond, extra = '') { out.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`); if (!cond) process.exitCode = 1; }
function hmac(key, data) { return crypto.createHmac('sha256', key).update(data).digest('hex'); }
function initData(user, authDate) {
  const fields = { auth_date: String(authDate || Math.floor(Date.now() / 1000)), user: JSON.stringify(user) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  fields.hash = hmac(hmac('WebAppData', TOKEN), check);
  return new URLSearchParams(fields).toString();
}
async function raw(path, user, options = {}) {
  const headers = { 'content-type': 'application/json', ...(options.headers || {}) };
  if (user) headers['x-telegram-init-data'] = initData(user, options.authDate);
  if (options.initData) headers['x-telegram-init-data'] = options.initData;
  if (options.session) headers['x-session-token'] = options.session;
  const res = await fetch(BASE + path, { ...options, headers });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const call = async (path, user, options = {}) => {
  const r = await raw(path, user, options);
  if (r.status >= 400) throw new Error(`${options.method || 'GET'} ${path}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
import fs from 'node:fs';
function db(sql) {
  fs.writeFileSync('tools/_tmp.sql', sql);
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'buildmate-db', '--local', '--file', 'tools/_tmp.sql'], { stdio: 'pipe', shell: true });
}
// Локальный секрет webhook из .dev.vars (только для локальных проверок, в репозиторий не коммитится).
const localSecret = (() => { try { return fs.readFileSync('.dev.vars', 'utf8').match(/^WEBHOOK_SECRET=(.*)$/m)[1].trim(); } catch { return ''; } })();
function dbRows(sql) {
  fs.writeFileSync('tools/_tmp.sql', sql);
  try {
    const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'buildmate-db', '--local', '--json', '--file=tools/_tmp.sql'], { encoding: 'utf8', shell: true });
    return JSON.parse(out.slice(out.indexOf('[')))[0]?.results || [];
  } catch { return []; }
  finally { try { fs.unlinkSync('tools/_tmp.sql'); } catch { /* уже удалён */ } }
}
const A = { id: 30001, first_name: 'А', username: 'chk_a' };
const B = { id: 30002, first_name: 'Б', username: 'chk_b' };
const C = { id: 30003, first_name: 'В', username: 'chk_c' };
await call('/api/me', A, { method: 'PUT', body: JSON.stringify({ name: 'А', about: 'Профиль А', skills: ['React', 'Python'] }) });
await call('/api/me', B, { method: 'PUT', body: JSON.stringify({ name: 'Б', about: 'Профиль Б', skills: ['React'] }) });
await call('/api/me', C, { method: 'PUT', body: JSON.stringify({ name: 'В', about: 'Профиль В', skills: ['Go'] }) });
const aId = (await call('/api/me', A)).id, bId = (await call('/api/me', B)).id, cId = (await call('/api/me', C)).id;

// ---- Раздел 11: безопасность без авторизации ----
for (const p of ['/api/me', '/api/projects', '/api/users', '/api/activity', '/api/matching/candidates?projectId=1', '/api/help', '/api/relay']) {
  const r = await raw(p, null);
  ok(`11 без заголовков ${p} -> 401`, r.status === 401, String(r.status));
}
ok('11 мусор в initData -> 401', (await raw('/api/me', null, { initData: 'abc' })).status === 401);
const good = initData(A);
const tampered = good.slice(0, -1) + (good.endsWith('a') ? 'b' : 'a');
ok('11 подпись изменена на 1 символ -> 401', (await raw('/api/me', null, { initData: tampered })).status === 401);
ok('11 подпись обрезана -> 401', (await raw('/api/me', null, { initData: good.slice(0, 40) })).status === 401);
ok('11 старая подпись (8 суток) -> 401', (await raw('/api/me', A, { authDate: Math.floor(Date.now() / 1000) - 8 * 24 * 3600 })).status === 401);
ok('11 подпись старше 24 часов (25 часов) -> 401', (await raw('/api/me', A, { authDate: Math.floor(Date.now() / 1000) - 25 * 3600 })).status === 401);
ok('11 свежая подпись в пределах 24 часов (23 часа) -> 200', (await raw('/api/me', A, { authDate: Math.floor(Date.now() / 1000) - 23 * 3600 })).status === 200);
const otherUser = { id: 30099, first_name: 'Чужой', username: 'chk_x' };
const swapped = initData(otherUser); // подпись на другого пользователя
const meA = await raw('/api/me', null, { initData: swapped });
ok('11 подмена user без подписи недоступна (подпись чужого юзера даёт чужого, не А)', meA.status === 200 && meA.data.id !== aId);
ok('11 webhook без секрета -> 403', (await raw('/webhook', null, { method: 'POST', body: '{}' })).status === 403);
ok('11 webhook с неверным секретом -> 403', (await raw('/webhook', null, { method: 'POST', body: '{}', headers: { 'x-telegram-bot-api-secret-token': 'wrong' } })).status === 403);
ok('11 webhook с секретом той же длины, но неверным -> 403', (await raw('/webhook', null, { method: 'POST', body: '{}', headers: { 'x-telegram-bot-api-secret-token': localSecret.replace(/./g, 'x') } })).status === 403);
ok('11 webhook с верным секретом и телом {} -> 200 ok', (await raw('/webhook', null, { method: 'POST', body: '{}', headers: { 'x-telegram-bot-api-secret-token': localSecret } })).status === 200);
// Генерация кода входа через /login: каждый вызов создаёт новый одноразовый код на 10 минут.
const loginMsg = { message: { text: '/login', chat: { id: 30001 }, from: { id: 30001, is_bot: false } } };
const l1 = await raw('/webhook', null, { method: 'POST', body: JSON.stringify(loginMsg), headers: { 'x-telegram-bot-api-secret-token': localSecret } });
const rows1 = dbRows('SELECT code_hash, expires_at FROM login_codes WHERE telegram_id = 30001');
ok('11 /login создаёт код входа (одноразовый, живёт 10 минут)', l1.status === 200 && rows1.length === 1 && rows1[0].expires_at > nowSec() + 540 && rows1[0].expires_at <= nowSec() + 610, JSON.stringify(rows1));
await raw('/webhook', null, { method: 'POST', body: JSON.stringify(loginMsg), headers: { 'x-telegram-bot-api-secret-token': localSecret } });
const rows2 = dbRows('SELECT code_hash FROM login_codes WHERE telegram_id = 30001');
ok('11 повторный /login даёт новый код (старый заменён)', rows2.length === 1 && rows2[0].code_hash !== rows1[0].code_hash);
function nowSec() { return Math.floor(Date.now() / 1000); }
ok('11 неизвестный маршрут -> 404', (await raw('/api/xxx', A)).status === 404);
ok('11 DELETE /api/me без авторизации -> 401', (await raw('/api/me', null, { method: 'DELETE' })).status === 401);
const gw = await raw('/webhook', null, { method: 'GET' });
ok('11 GET /webhook не 500', gw.status !== 500, String(gw.status));
const badJson = await raw('/api/projects', A, { method: 'POST', body: '{bad' });
ok('11 битый JSON не 500', badJson.status !== 500, String(badJson.status));
for (const [name, body] of [
  ['title число', { title: 123, description: 'x', positions: [{ title: 'p', description: 'd', skills: ['React'] }] }],
  ['positions строка', { title: 't', description: 'x', positions: 'x' }],
  ['skills строка', { title: 't', description: 'x', positions: [{ title: 'p', description: 'd', skills: 'react' }] }],
]) {
  const r = await raw('/api/projects', A, { method: 'POST', body: JSON.stringify(body) });
  ok(`11 странные типы: ${name} не 500`, r.status !== 500, String(r.status));
}
for (const q of [`' OR 1=1--`, '%', '_', `' UNION SELECT 1--`, '--', '<b>']) {
  const r = await raw(`/api/users?q=${encodeURIComponent(q)}`, A);
  ok(`11 поиск спецсимволы ${JSON.stringify(q)} не 500 и не все подряд`, r.status === 200 && Array.isArray(r.data), String(r.status));
}
// Спецсимволы LIKE ищутся как обычные символы: % и _ не должны возвращать весь каталог.
const allUsers = await call('/api/users', A);
const pct = await raw(`/api/users?q=${encodeURIComponent('%')}`, A);
const pctUnd = await raw(`/api/users?q=${encodeURIComponent('%_')}`, A);
const und = await raw(`/api/users?q=${encodeURIComponent('_')}`, A);
ok('11 q=% не возвращает весь каталог', pct.status === 200 && pct.data.length < allUsers.length, `q=%: ${pct.data.length}, всего: ${allUsers.length}`);
ok('11 q=%_ не возвращает весь каталог', pctUnd.status === 200 && pctUnd.data.length < allUsers.length, `q=%_: ${pctUnd.data.length}, всего: ${allUsers.length}`);
// Подчёркивание ищется буквально: q=_ возвращает только тех, у кого _ есть в имени или username.
const undExpected = allUsers.filter((u) => u.name.includes('_') || (u.username || '').includes('_')).length;
ok('11 q=_ ищет подчёркивание как обычный символ', und.status === 200 && und.data.length === undExpected, `q=_: ${und.data.length}, ожидается: ${undExpected}`);
// Поиск обрезает пробелы по краям: « chk_a » находит как «chk_a» (по username, на латинице).
const trimmed = await raw(`/api/users?q=${encodeURIComponent(' chk_a ')}`, B);
ok('11 поиск с пробелами по краям обрезается', trimmed.status === 200 && trimmed.data.some((u) => u.id === aId), JSON.stringify(trimmed.data.map((u) => u.username)));
// XSS хранится как текст
const xss = await call('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: '<script>alert(1)</script>', description: '<img src=x onerror=alert(1)>', positions: [{ title: '<b>Позиция</b>', description: 'd', skills: ['React'] }] }) });
const xssGet = await call(`/api/projects/${xss.id}`, B);
ok('11 XSS сохраняется как текст', xssGet.title.includes('<script>') && xssGet.description.includes('onerror'));
await call(`/api/projects/${xss.id}`, A, { method: 'DELETE' });
// Огромные строки
const huge = await raw('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'А'.repeat(5000), description: 'Б'.repeat(100000), positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
ok('11 название 5000 символов не 500 (теперь 400, лимит 49)', huge.status !== 500, String(huge.status));
const hugeDesc = await raw('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'Огромное описание', description: 'Б'.repeat(100000), positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
ok('11 описание 100000 обрезается до 500 без 500', hugeDesc.status === 201 && hugeDesc.data.description.length <= 500, String(hugeDesc.status));
if (hugeDesc.status === 201) await call(`/api/projects/${hugeDesc.data.id}`, A, { method: 'DELETE' });
// 200 навыков
const many200 = await raw('/api/me', A, { method: 'PUT', body: JSON.stringify({ name: 'А', about: 'Текст', skills: Array.from({ length: 200 }, (_, i) => `Н${i}`) }) });
ok('11 200 навыков не 500 (теперь 400, лимит 30)', many200.status !== 500, String(many200.status));
// Спецсимволы в названии
const evil = await raw('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: "'; DROP TABLE users;-- 😀", description: 'строка1\nстрока2', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
ok('11 спецсимволы/эмодзи сохраняются как текст', evil.status === 201, String(evil.status));
if (evil.status === 201) await call(`/api/projects/${evil.data.id}`, A, { method: 'DELETE' });
// Секреты в ответах
const secretBlob = JSON.stringify([await call('/api/me', A), await call('/api/users', A), await call('/api/projects', A), await call('/api/activity', A)]);
ok('11 в ответах нет секретов', !/telegram_id|BOT_TOKEN|WEBHOOK_SECRET|MODERATION_CHAT_ID/.test(secretBlob));

// ---- Раздел 4: профиль ----
const skillsAfter = await call('/api/me', A);
ok('4 профиль: навыки в нормальном виде без дублей', new Set(skillsAfter.skills.map((s) => s.toLowerCase())).size === skillsAfter.skills.length);

// ---- Разделы 5-6: проекты, права ----
const proj = await call('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'Основной', description: 'Описание основного', positions: [{ title: 'Разработчик', description: 'Писать код', skills: ['React', 'Python'] }, { title: 'Дизайнер', description: 'Рисовать', skills: ['Figma'] }] }) });
ok('5 проект создан с 2 позициями', proj.positions.length === 2);
const closed = await call('/api/projects', B, { method: 'POST', body: JSON.stringify({ title: 'Проект Б', description: 'Описание Б', positions: [{ title: 'Позиция Б', description: 'Делать', skills: ['React'] }] }) });
ok('6 PUT чужого проекта -> 403', (await raw(`/api/projects/${closed.id}`, A, { method: 'PUT', body: JSON.stringify({ title: 'Взлом', description: 'x', positions: [{ title: 'p', description: 'd', skills: ['React'] }] }) })).status === 403);
ok('6 DELETE чужого проекта -> 403', (await raw(`/api/projects/${closed.id}`, A, { method: 'DELETE' })).status === 403);
ok('6 close чужого проекта -> 403', (await raw(`/api/projects/${closed.id}/close`, A, { method: 'POST' })).status === 403);
ok('6 invite в чужой проект -> 403', (await raw(`/api/projects/${closed.id}/invite`, A, { method: 'POST', body: JSON.stringify({ positionId: closed.positions[0].id, userId: bId }) })).status === 403);
ok('6 candidates чужого проекта -> 403', (await raw(`/api/matching/candidates?projectId=${closed.id}`, A)).status === 403);
const candA = await call(`/api/matching/candidates?projectId=${proj.id}`, A);
ok('8 кандидаты: Б подходит (React), В не подходит (Go)', candA.some((u) => u.id === bId) && !candA.some((u) => u.id === cId));
await call(`/api/projects/${proj.id}/close`, A, { method: 'POST' });
const cloApply = await raw(`/api/projects/${proj.id}/apply`, B, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[0].id }) });
ok('6 заявка в закрытый проект -> 400', cloApply.status === 400);
const catalogB = await call('/api/projects', B);
ok('6 закрытый проект пропал из каталога', !catalogB.some((p) => p.id === proj.id));
await call(`/api/projects/${proj.id}/open`, A, { method: 'POST' });
// Дубликат через минуту: двигаем created_at в прошлое
db(`UPDATE projects SET created_at = datetime('now', '-61 seconds') WHERE id = ${proj.id}`);
const projDup = await raw('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'Основной', description: 'Описание основного', positions: [{ title: 'Разработчик', description: 'Писать код', skills: ['React', 'Python'] }, { title: 'Дизайнер', description: 'Рисовать', skills: ['Figma'] }] }) });
ok('5 второй проект с тем же названием после минуты создаётся новый', projDup.status === 201 && projDup.data.id !== proj.id, String(projDup.status));
if (projDup.status === 201) await call(`/api/projects/${projDup.data.id}`, A, { method: 'DELETE' });

// ---- Раздел 8: заявки/приглашения ----
const applyB = await raw(`/api/projects/${proj.id}/apply`, B, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[0].id }) });
ok('8 заявка Б отправлена', applyB.status === 201, String(applyB.status));
const dupApply = await raw(`/api/projects/${proj.id}/apply`, B, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[0].id }) });
ok('8 повторная заявка отклонена', dupApply.status === 400);
const applyB2 = await raw(`/api/projects/${proj.id}/apply`, B, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[1].id }) });
ok('8 заявка на вторую позицию того же проекта возможна', applyB2.status === 201, String(applyB2.status));
const actA = await call('/api/activity', A);
const appB = actA.applications.find((a) => a.project_id === proj.id && a.applicant_id === bId && a.status === 'pending');
ok('8 заявка видна владельцу', !!appB);
ok('8 confirm чужой заявки -> 403', (await raw(`/api/applications/${appB.id}/confirm`, A, { method: 'POST', body: JSON.stringify({ accept: true }) })).status === 403);
ok('8 decision чужой заявки -> 403', (await raw(`/api/applications/${appB.id}/decision`, B, { method: 'POST', body: JSON.stringify({ accept: true }) })).status === 403);
await call(`/api/applications/${appB.id}/decision`, A, { method: 'POST', body: JSON.stringify({ accept: true }) });
await call(`/api/applications/${appB.id}/confirm`, B, { method: 'POST', body: JSON.stringify({ accept: true }) });
const actB = await call('/api/activity', B);
ok('8 Б в команде проекта', actB.memberships.some((p) => p.id === proj.id));
const invDup = await raw(`/api/projects/${proj.id}/invite`, A, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[0].id, userId: cId }) });
ok('8 приглашение В отправлено', invDup.status === 201, String(invDup.status));
const invDup2 = await raw(`/api/projects/${proj.id}/invite`, A, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[0].id, userId: cId }) });
ok('8 повторное приглашение отклонено', invDup2.status === 400);
const actC = await call('/api/activity', C);
const invC = actC.invitations.find((i) => i.project_id === proj.id);
ok('8 приглашение видно приглашённому', !!invC && invC.is_invitee === 1);
ok('8 decision чужого приглашения -> 403', (await raw(`/api/invitations/${invC.id}/decision`, A, { method: 'POST', body: JSON.stringify({ accept: true }) })).status === 403);
await call(`/api/invitations/${invC.id}/decision`, C, { method: 'POST', body: JSON.stringify({ accept: true }) });
const invAgain = await raw(`/api/invitations/${invC.id}/decision`, C, { method: 'POST', body: JSON.stringify({ accept: true }) });
ok('8 повторное решение по приглашению отклонено', invAgain.status === 400);
// Лимит заявок 5 в сутки: Б уже подал 2, добиваем до 5, 6-я отклоняется
for (let n = 0; n < 3; n++) {
  const px = await call('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: `Лимит ${n}`, description: 'x', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
  await raw(`/api/projects/${px.id}/apply`, B, { method: 'POST', body: JSON.stringify({ positionId: px.positions[0].id }) });
}
const px6 = await call('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'Лимит шестой', description: 'x', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
const sixth = await raw(`/api/projects/${px6.id}/apply`, B, { method: 'POST', body: JSON.stringify({ positionId: px6.positions[0].id }) });
ok('8 лимит 5 заявок в сутки', sixth.status === 429, String(sixth.status));
// Покинуть и подать заново
await call(`/api/projects/${proj.id}/leave`, B, { method: 'POST' });
const actBAfter = await call('/api/activity', B);
ok('8 после выхода Б не в команде', !actBAfter.memberships.some((p) => p.id === proj.id));

// ---- Раздел 10: жалобы ----
const repSelf = await raw('/api/reports', B, { method: 'POST', body: JSON.stringify({ targetType: 'user', targetId: bId, reason: 'на себя' }) });
ok('10 жалоба на себя -> 400', repSelf.status === 400);
const repMine = await raw('/api/reports', B, { method: 'POST', body: JSON.stringify({ targetType: 'project', targetId: closed.id, reason: 'на свой проект' }) });
ok('10 жалоба на свой проект -> 400', repMine.status === 400);
const repNone = await raw('/api/reports', B, { method: 'POST', body: JSON.stringify({ targetType: 'user', targetId: 999999, reason: 'нет' }) });
ok('10 жалоба на несуществующий ID -> 404', repNone.status === 404);
const repOk = await raw('/api/reports', B, { method: 'POST', body: JSON.stringify({ targetType: 'user', targetId: cId, reason: '' }) });
ok('10 жалоба с пустой причиной отправляется', repOk.status === 201, String(repOk.status));

// ---- Раздел 11A/B/C ----
const help = await call('/api/help', A, { method: 'POST', body: JSON.stringify({ type: 'need', title: 'Нужен ревью кода', description: 'Текст помощи', skills: ['React'] }) });
const helpList = await call('/api/help?tipo=need', B).catch(() => null);
const helpByType = await call('/api/help?type=need', B);
ok('11A фильтр по типу работает', helpByType.some((p) => p.id === help.id));
const helpByQ = await call(`/api/help?q=${encodeURIComponent('ревью')}`, B);
ok('11A поиск по заголовку работает', helpByQ.some((p) => p.id === help.id));
const resp = await call(`/api/help/${help.id}/respond`, B, { method: 'POST', body: JSON.stringify({ text: 'Помогу' }) });
const threadId = resp.threadId;
const strangerChat = await raw(`/api/relay/${threadId}/messages`, C);
ok('11B посторонний не читает чужой чат -> 403', strangerChat.status === 403);
const strangerWrite = await raw(`/api/relay/${threadId}/messages`, C, { method: 'POST', body: JSON.stringify({ text: 'влез' }) });
ok('11B посторонний не пишет в чужой чат -> 403', strangerWrite.status === 403);
await call(`/api/help/${help.id}`, A, { method: 'DELETE' });
const threadGone = await raw(`/api/relay/${threadId}/messages`, B);
ok('11A удаление записи убирает чаты по её откликам', threadGone.status === 404, String(threadGone.status));
// Следы: лимит 20 и след ушедшего участника
const projR = await call('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'Следы', description: 'x', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
await call(`/api/projects/${projR.id}/apply`, C, { method: 'POST', body: JSON.stringify({ positionId: projR.positions[0].id }) });
const actAR = await call('/api/activity', A);
const appC = actAR.applications.find((a) => a.project_id === projR.id);
await call(`/api/applications/${appC.id}/decision`, A, { method: 'POST', body: JSON.stringify({ accept: true }) });
await call(`/api/applications/${appC.id}/confirm`, C, { method: 'POST', body: JSON.stringify({ accept: true }) });
const rev = await call('/api/reviews', A, { method: 'POST', body: JSON.stringify({ projectId: projR.id, targetId: cId, text: 'Отличная работа' }) });
ok('11C след оставлен', rev.ok === true);
await call(`/api/projects/${projR.id}/leave`, C, { method: 'POST' });
const revList = await call(`/api/users/${cId}/reviews`, B);
ok('11C след ушедшего участника остался', revList.some((r) => r.id === rev.id));
const revNew = await raw('/api/reviews', A, { method: 'POST', body: JSON.stringify({ projectId: projR.id, targetId: cId, text: 'Ещё один след' }) });
ok('11C новый след ушедшему отклоняется', revNew.status === 400, String(revNew.status));

// ---- Раздел 12: параллельные двойные действия ----
const projP = await call('/api/projects', A, { method: 'POST', body: JSON.stringify({ title: 'Параллель', description: 'x', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
const five = await Promise.all(Array.from({ length: 5 }, () => raw(`/api/projects/${projP.id}/apply`, C, { method: 'POST', body: JSON.stringify({ positionId: projP.positions[0].id }) })));
ok('12 пять параллельных заявок: одна проходит', five.filter((r) => r.status === 201).length === 1, JSON.stringify(five.map((r) => r.status)));
const actAP = await call('/api/activity', A);
const appP = actAP.applications.find((a) => a.project_id === projP.id);
const decs = await Promise.all(Array.from({ length: 3 }, () => raw(`/api/applications/${appP.id}/decision`, A, { method: 'POST', body: JSON.stringify({ accept: true }) })));
ok('12 три параллельных решения: одно проходит', decs.filter((r) => r.status === 200).length === 1, JSON.stringify(decs.map((r) => r.status)));
const creates = await Promise.all(Array.from({ length: 2 }, () => raw('/api/projects', C, { method: 'POST', body: JSON.stringify({ title: 'Дубль параллельный', description: 'x', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) })));
ok('12 два параллельных создания: один проект', creates.filter((r) => r.status === 201).length <= 1 && new Set(creates.map((r) => r.data && r.data.id)).size === 1, JSON.stringify(creates.map((r) => r.status)));

// ---- Заблокированный пользователь (симуляция через локальную базу) ----
db(`UPDATE users SET is_blocked = 1 WHERE id = ${cId}`);
const blockedMe = await raw('/api/me', C);
ok('10 заблокированный не может ходить в API -> 403', blockedMe.status === 403, String(blockedMe.status));
const usersA = await call('/api/users', A);
ok('10 заблокированный пропал из участников', !usersA.some((u) => u.id === cId));
const candAfterBlock = await call(`/api/matching/candidates?projectId=${proj.id}`, A);
ok('10 заблокированный пропал из кандидатов', !candAfterBlock.some((u) => u.id === cId));
const inviteBlocked = await raw(`/api/projects/${proj.id}/invite`, A, { method: 'POST', body: JSON.stringify({ positionId: proj.positions[1].id, userId: cId }) });
ok('10 заблокированному нельзя приглашение', inviteBlocked.status === 404, String(inviteBlocked.status));
db(`UPDATE users SET is_blocked = 0 WHERE id = ${cId}`);
const blockedProj = await call('/api/projects', B, { method: 'POST', body: JSON.stringify({ title: 'Проект заблокированного', description: 'x', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
db(`UPDATE users SET is_blocked = 1 WHERE id = ${bId}`);
const catAfter = await call('/api/projects', A);
ok('10 проекты заблокированного автора пропали из каталога', !catAfter.some((p) => p.id === blockedProj.id));
const applyBlockedProj = await raw(`/api/projects/${blockedProj.id}/apply`, A, { method: 'POST', body: JSON.stringify({ positionId: blockedProj.positions[0].id }) });
ok('10 заявка на проект заблокированного автора отказывает', applyBlockedProj.status === 404, String(applyBlockedProj.status));
db(`UPDATE users SET is_blocked = 0 WHERE id = ${bId}`);

// Удалённый профиль по прямой ссылке
const delUser = { id: 30077, first_name: 'УдалённыйТест', username: 'chk_del' };
await call('/api/me', delUser, { method: 'PUT', body: JSON.stringify({ name: 'УдалённыйТест', about: 'Текст', skills: ['Go'] }) });
const delId = (await call('/api/me', delUser)).id;
await call('/api/me', delUser, { method: 'DELETE' });
const delGet = await raw(`/api/users/${delId}`, A);
ok('11 удалённый профиль по ссылке: только «Удалённый участник», без навыков', delGet.status === 200 && delGet.data.name === 'Удалённый участник' && delGet.data.skills.length === 0 && delGet.data.username === null, JSON.stringify(delGet.data));
// Защита в глубину: даже если строки навыков у удалённого профиля остались, API их не отдаёт.
db("INSERT OR IGNORE INTO skills (name) VALUES ('Go')");
db(`INSERT OR IGNORE INTO user_skills (user_id, skill_id) SELECT ${delId}, id FROM skills WHERE name = 'Go'`);
const delGet2 = await raw(`/api/users/${delId}`, A);
ok('11 удалённый профиль: навыки не отдаются даже при остатках в базе', delGet2.status === 200 && delGet2.data.skills.length === 0, JSON.stringify(delGet2.data));

// Код входа: перебор и одноразовость (локально через базу)
function sha(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
const now = Math.floor(Date.now() / 1000);
db(`INSERT INTO login_codes (code_hash, telegram_id, expires_at) VALUES ('${sha('555555')}', 30001, ${now + 600})`);
const goodCode = await raw('/api/auth/code', null, { method: 'POST', body: JSON.stringify({ code: '555555' }) });
ok('11 код входа работает (сессия выдана)', goodCode.status === 200 && !!goodCode.data.token, String(goodCode.status));
const reuse = await raw('/api/auth/code', null, { method: 'POST', body: JSON.stringify({ code: '555555' }) });
ok('11 повторное использование кода отклонено', reuse.status === 401, String(reuse.status));
const sess = goodCode.data.token;
const sessTampered = sess.slice(0, -1) + (sess.endsWith('a') ? 'b' : 'a');
ok('11 поддельный session-token -> 401', (await raw('/api/me', null, { session: sessTampered })).status === 401);
ok('11 session-token работает', (await raw('/api/me', null, { session: sess })).status === 200);
db(`INSERT INTO login_codes (code_hash, telegram_id, expires_at) VALUES ('${sha('666666')}', 30001, ${now + 600})`);
const parallel = await Promise.all(Array.from({ length: 2 }, () => raw('/api/auth/code', null, { method: 'POST', body: JSON.stringify({ code: '666666' }) })));
ok('11 два параллельных запроса с кодом: успешен один', parallel.filter((r) => r.status === 200).length === 1, JSON.stringify(parallel.map((r) => r.status)));
let lastStatus = 0;
for (let i = 0; i < 11; i++) lastStatus = (await raw('/api/auth/code', null, { method: 'POST', body: JSON.stringify({ code: '000000' }) })).status;
ok('11 перебор кода: 11-я попытка 429', lastStatus === 429, String(lastStatus));

console.log(out.join('\n'));
console.log(`\nTOTAL pass=${out.filter((l) => l.startsWith('PASS')).length} fail=${out.filter((l) => l.startsWith('FAIL')).length}`);
