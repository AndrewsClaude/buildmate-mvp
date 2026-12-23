// Локальный дымовой тест: подписывает initData тестовым токеном и гоняет сценарии MVP.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const BASE = 'http://127.0.0.1:8787';
const TOKEN = '123456:fake-test-token';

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
const owner = { id: 111, first_name: 'Владелец', username: 'owner_test' };
const guest = { id: 222, first_name: 'Гость', username: 'guest_test' };

const results = [];
function ok(name, cond) { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) process.exitCode = 1; }
function db(sql) {
  fs.writeFileSync('tools/_tmp.sql', sql);
  try { execFileSync('npx', ['wrangler', 'd1', 'execute', 'buildmate-db', '--local', '--file=tools/_tmp.sql'], { stdio: 'pipe', shell: true }); }
  finally { try { fs.unlinkSync('tools/_tmp.sql'); } catch { /* уже удалён */ } }
}
function dbRows(sql) {
  fs.writeFileSync('tools/_tmp.sql', sql);
  try {
    const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'buildmate-db', '--local', '--json', '--file=tools/_tmp.sql'], { encoding: 'utf8', shell: true });
    const parsed = JSON.parse(out.slice(out.indexOf('[')));
    return parsed[0]?.results || [];
  } catch { return []; }
  finally { try { fs.unlinkSync('tools/_tmp.sql'); } catch { /* уже удалён */ } }
}

// Профиль владельца + навыки
await call('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: 'Делаю MVP', skills: ['Python', 'React'] }) });
const me = await call('/api/me', owner);
ok('профиль владельца', me.skills.some((x) => x.toLowerCase() === 'python') && me.username === 'owner_test');
ok('telegram id не отдаётся', !('telegram_id' in me) && !JSON.stringify(me).includes('111'));

// Проект с позицией
const project = await call('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'Тестовый проект', description: 'Проверяем сценарии', positions: [{ title: 'Разработчик', description: 'Писать код', skills: ['Python'] }, { title: 'Тестировщик', description: 'Тестировать', skills: ['Python'] }] }) });
ok('проект создан', project.id > 0 && project.positions.length === 2);

// Гость: профиль, каталог, подбор; заявка
await call('/api/me', guest, { method: 'PUT', body: JSON.stringify({ name: 'Гость', about: 'Ищу проект', skills: ['Python'] }) });
const catalog = await call('/api/projects', guest);
ok('проект в каталоге с совпадением навыков', catalog.some((p) => p.matchedSkills.some((x) => x.toLowerCase() === 'python')));
await call(`/api/projects/${project.id}/apply`, guest, { method: 'POST', body: JSON.stringify({ positionId: project.positions[0].id }) });
ok('заявка отправлена', true);

// Владелец видит заявку и принимает, гость подтверждает
const ownerActivity = await call('/api/activity', owner);
const app = ownerActivity.applications.find((a) => a.project_id === project.id);
ok('владелец видит заявку', !!app && app.status === 'pending');
await call(`/api/applications/${app.id}/decision`, owner, { method: 'POST', body: JSON.stringify({ accept: true }) });
await call(`/api/applications/${app.id}/confirm`, guest, { method: 'POST', body: JSON.stringify({ accept: true }) });
const guestActivity = await call('/api/activity', guest);
ok('гость в составе проекта', guestActivity.memberships.some((p) => p.id === project.id));

// Приглашение: владелец приглашает третьего
const third = { id: 333, first_name: 'Третий', username: 'third_test' };
await call('/api/me', third, { method: 'PUT', body: JSON.stringify({ name: 'Третий', about: 'Тестовое описание профиля', skills: ['React'] }) });
// invitee id в базе не равен telegram id; найдём через каталог участников
const users = await call('/api/users', owner);
const thirdRow = users.find((u) => u.username === 'third_test');
await call(`/api/projects/${project.id}/invite`, owner, { method: 'POST', body: JSON.stringify({ positionId: project.positions[0].id, userId: thirdRow.id }) });
// Добиваем лимит отправителя до 10: владелец уже отправил 1, шлём ещё 9 разным людям
for (let n = 0; n < 9; n++) {
  await call('/api/me', { id: 2001 + n, first_name: `Гость ${n}`, username: `invitee_${n}_test` }, { method: 'PUT', body: JSON.stringify({ name: `Гость ${n}`, about: 'Тестовый гость', skills: ['React'] }) });
}
const allUsers = await call('/api/users', owner);
for (let n = 0; n < 9; n++) {
  const row = allUsers.find((u) => u.username === `invitee_${n}_test`);
  await call(`/api/projects/${project.id}/invite`, owner, { method: 'POST', body: JSON.stringify({ positionId: project.positions[0].id, userId: row.id }) });
}
// 11-е приглашение тем же отправителем, но уже из другого проекта, должно упереться в лимит 10
const project2 = await call('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'Второй проект', description: 'Проверяем лимит', positions: [{ title: 'Дизайнер', description: 'Рисовать экраны', skills: ['React'] }] }) });
const fresh = { id: 2999, first_name: 'Свежий', username: 'fresh_test' };
await call('/api/me', fresh, { method: 'PUT', body: JSON.stringify({ name: 'Свежий', about: 'Тестовое описание профиля', skills: ['React'] }) });
const freshRow = (await call('/api/users', owner)).find((u) => u.username === 'fresh_test');
const rawRes = await fetch(`${BASE}/api/projects/${project2.id}/invite`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(owner) }, body: JSON.stringify({ positionId: project2.positions[0].id, userId: freshRow.id }) });
ok('лимит 10 приглашений на отправителя, а не на проект', rawRes.status === 429);
const thirdActivity = await call('/api/activity', third);
const inv = thirdActivity.invitations.find((i) => i.project_id === project.id);
ok('приглашение пришло', !!inv && inv.status === 'pending');
await call(`/api/invitations/${inv.id}/decision`, third, { method: 'POST', body: JSON.stringify({ accept: true }) });
const thirdAfter = await call('/api/activity', third);
ok('приглашённый в составе проекта', thirdAfter.memberships.some((p) => p.id === project.id));

// Участник команды не может подать заявку или принять приглашение повторно
const memberApply = await fetch(`${BASE}/api/projects/${project.id}/apply`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(guest) }, body: JSON.stringify({ positionId: project.positions[1].id }) });
ok('заявка от участника команды заблокирована', !memberApply.ok && memberApply.status === 400);
const memberInvite = await fetch(`${BASE}/api/projects/${project.id}/invite`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(owner) }, body: JSON.stringify({ positionId: project.positions[1].id, userId: thirdRow.id }) });
ok('приглашение участнику команды заблокировано', !memberInvite.ok && memberInvite.status === 400);

// Жалобы на себя блокируются: на себя и на свой проект
const guestDbId = (await call('/api/me', guest)).id;
const selfReport = await fetch(`${BASE}/api/reports`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(guest) }, body: JSON.stringify({ targetType: 'user', targetId: guestDbId, reason: 'на себя' }) });
ok('жалоба на себя заблокирована', !selfReport.ok && selfReport.status === 400);
const ownProjectReport = await fetch(`${BASE}/api/reports`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(owner) }, body: JSON.stringify({ targetType: 'project', targetId: project.id, reason: 'на свой проект' }) });
ok('жалоба на свой проект заблокирована', !ownProjectReport.ok && ownProjectReport.status === 400);

// Жалоба
await call('/api/reports', guest, { method: 'POST', body: JSON.stringify({ targetType: 'project', targetId: project.id, reason: 'тест' }) });
ok('жалоба отправлена', true);
// Лимит жалоб: гость уже отправил 1, добиваем до 10, 11-я блокируется. Лимит на автора, не на цель.
for (let n = 0; n < 9; n++) {
  await call('/api/reports', guest, { method: 'POST', body: JSON.stringify({ targetType: 'project', targetId: project.id, reason: `тест ${n}` }) });
}
const reportLimit = await fetch(`${BASE}/api/reports`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(guest) }, body: JSON.stringify({ targetType: 'project', targetId: project.id, reason: '11-я' }) });
ok('лимит 10 жалоб в сутки на автора', reportLimit.status === 429);

// Закрытый проект: владелец закрывает набор, заявки и приглашения блокируются на сервере
await call(`/api/projects/${project.id}/close`, owner, { method: 'POST' });
const closedApply = await fetch(`${BASE}/api/projects/${project.id}/apply`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData({ id: 444, first_name: 'Гость2', username: 'guest2_test' }) }, body: JSON.stringify({ positionId: project.positions[0].id }) });
ok('заявка в закрытый проект заблокирована', !closedApply.ok && closedApply.status === 400);
const closedInvite = await fetch(`${BASE}/api/projects/${project.id}/invite`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(owner) }, body: JSON.stringify({ positionId: project.positions[0].id, userId: thirdRow.id }) });
ok('приглашение в закрытый проект заблокировано', !closedInvite.ok && closedInvite.status === 400);
await call(`/api/projects/${project.id}/open`, owner, { method: 'POST' });

// ---- Проверки исправлений 18.12.2026 ----
// 1. Повторный отказ по той же заявке не даёт 500: можно подать заново и снова получить отказ.
const p3 = await call('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'Третий проект', description: 'Повторная заявка', positions: [{ title: 'Тестер', description: 'Тестировать', skills: ['React'] }] }) });
const retry = { id: 777, first_name: 'Повтор', username: 'retry_test' };
const retryCtx = await call('/api/me', retry, { method: 'PUT', body: JSON.stringify({ name: 'Повтор', about: 'Тестовое описание профиля', skills: ['React'] }) });
void retryCtx;
async function callRaw(path, user, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(user) } });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
await callRaw(`/api/projects/${p3.id}/apply`, retry, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id }) });
let act = await call('/api/activity', owner);
let app3 = act.applications.find((a) => a.project_id === p3.id && a.applicant_name === 'Повтор');
await call(`/api/applications/${app3.id}/decision`, owner, { method: 'POST', body: JSON.stringify({ accept: false }) });
const reapply = await callRaw(`/api/projects/${p3.id}/apply`, retry, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id }) });
ok('повторная заявка после отказа принята', reapply.status === 201);
act = await call('/api/activity', owner);
app3 = act.applications.filter((a) => a.project_id === p3.id && a.status === 'pending')[0];
const rejectAgain = await callRaw(`/api/applications/${app3.id}/decision`, owner, { method: 'POST', body: JSON.stringify({ accept: false }) });
ok('повторный отказ без ошибки 500', rejectAgain.status === 200);
// 2. «Покинуть проект» не-участником → 400.
const nonMember = { id: 778, first_name: 'НеУчастник', username: 'nonmember_test' };
await call('/api/me', nonMember, { method: 'PUT', body: JSON.stringify({ name: 'НеУчастник', about: 'Тестовое описание профиля', skills: ['React'] }) });
const leaveBad = await callRaw(`/api/projects/${p3.id}/leave`, nonMember, { method: 'POST' });
ok('выход из чужого проекта без участия запрещён', leaveBad.status === 400);
// 3. Закрытая позиция не принимает заявки, открытая снова — принимает.
await call(`/api/positions/${p3.positions[0].id}/toggle`, owner, { method: 'POST' });
const closedPos = await callRaw(`/api/projects/${p3.id}/apply`, nonMember, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id }) });
ok('заявка в закрытую позицию заблокирована', closedPos.status === 404);
await call(`/api/positions/${p3.positions[0].id}/toggle`, owner, { method: 'POST' });
const openPos = await callRaw(`/api/projects/${p3.id}/apply`, nonMember, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id }) });
ok('заявка в открытую позицию проходит', openPos.status === 201);
// 4. Больше 10 позиций сервер не принимает.
const many = Array.from({ length: 11 }, (_, i) => ({ title: `Позиция ${i}`, description: 'Описание', skills: ['React'] }));
const tooMany = await callRaw('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'Много позиций', positions: many }) });
ok('11 позиций отклоняются', tooMany.status === 400);
// 5. Пригласить самого себя нельзя.
const selfInv = await callRaw(`/api/projects/${p3.id}/invite`, owner, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id, userId: (await call('/api/me', owner)).id }) });
ok('приглашение себя запрещено', selfInv.status === 400);
// 6. Две одновременные заявки на одну позицию — проходит только одна.
const racer = { id: 779, first_name: 'Гонка', username: 'racer_test' };
await call('/api/me', racer, { method: 'PUT', body: JSON.stringify({ name: 'Гонка', about: 'Тестовое описание профиля', skills: ['React'] }) });
const both = await Promise.all([
  callRaw(`/api/projects/${p3.id}/apply`, racer, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id }) }),
  callRaw(`/api/projects/${p3.id}/apply`, racer, { method: 'POST', body: JSON.stringify({ positionId: p3.positions[0].id }) }),
]);
ok('две одновременные заявки: одна проходит, вторая отклонена', both.filter((r) => r.status === 201).length === 1 && both.filter((r) => r.status === 400).length === 1);
// 7. В «Активности» видно, кто получил приглашение, а кто его отправил.
const invActivity = await call('/api/activity', third);
ok('у приглашённого приглашение помечено is_invitee=1', invActivity.invitations.some((i) => i.project_id === project.id && i.is_invitee === 1));
const ownerInvActivity = await call('/api/activity', owner);
ok('у отправителя приглашение помечено is_invitee=0', ownerInvActivity.invitations.every((i) => i.is_invitee === 0));

// ---- Проверки идей 18.12.2026: Help Exchange, Relay, следы сотрудничества ----
const helper = { id: 5001, first_name: 'Помощник', username: 'helper_test' };
const seeker = { id: 5002, first_name: 'Просящий', username: 'seeker_test' };
const stranger = { id: 5003, first_name: 'Посторонний', username: 'stranger_test' };
await call('/api/me', helper, { method: 'PUT', body: JSON.stringify({ name: 'Помощник', about: 'Тестовое описание профиля', skills: ['Figma', 'React'] }) });
await call('/api/me', seeker, { method: 'PUT', body: JSON.stringify({ name: 'Просящий', about: 'Ищу помощь', skills: ['Figma'] }) });
await call('/api/me', stranger, { method: 'PUT', body: JSON.stringify({ name: 'Посторонний', about: 'Тестовое описание профиля', skills: ['Go'] }) });
const strangerDbId = (await call('/api/me', stranger)).id;

// Help Exchange: создание, лента, отклик, доступ к чату
const helpPost = await call('/api/help', seeker, { method: 'POST', body: JSON.stringify({ type: 'need', title: 'Нужен взгляд на лендинг', description: 'Сделал первую версию, нужен фидбек по тексту', link: 'https://example.com', skills: ['Figma'] }) });
ok('запись помощи создана', helpPost.id > 0 && helpPost.type === 'need' && helpPost.skills.some((x) => x.toLowerCase() === 'figma'));
const helpList = await call('/api/help', helper);
const helpInList = helpList.find((p) => p.id === helpPost.id);
ok('запись видна в ленте с совпадением навыков', !!helpInList && helpInList.matchedSkills.some((x) => x.toLowerCase() === 'figma'));
const ownRespond = await callRaw(`/api/help/${helpPost.id}/respond`, seeker, { method: 'POST', body: JSON.stringify({ text: 'сам себе' }) });
ok('нельзя откликнуться на свою запись', ownRespond.status === 400);
const badLink = await callRaw('/api/help', seeker, { method: 'POST', body: JSON.stringify({ type: 'need', title: 'Плохая ссылка', description: 'Текст', link: 'javascript:alert(1)' }) });
ok('ссылка не http отклоняется', badLink.status === 400);
const respondRes = await call(`/api/help/${helpPost.id}/respond`, helper, { method: 'POST', body: JSON.stringify({ text: 'Могу посмотреть текст' }) });
ok('отклик отправлен и открыт чат', respondRes.ok === true && respondRes.threadId > 0);
const helpThreadId = respondRes.threadId;
const dupRespond = await callRaw(`/api/help/${helpPost.id}/respond`, helper, { method: 'POST', body: JSON.stringify({ text: 'ещё раз' }) });
ok('повторный отклик на ту же запись запрещён', dupRespond.status === 400);
const helperDetail = await call(`/api/help/${helpPost.id}`, helper);
ok('отклик виден, у откликнувшегося есть threadId', helperDetail.responses.length === 1 && helperDetail.responses[0].threadId === helpThreadId);
const seekerDetail = await call(`/api/help/${helpPost.id}`, seeker);
ok('автор видит отклик со своим threadId', seekerDetail.isOwner === true && seekerDetail.responses[0].threadId === helpThreadId);
const strangerDetail = await call(`/api/help/${helpPost.id}`, stranger);
ok('посторонний видит отклик, но без доступа к чату', strangerDetail.responses[0].threadId === null);
const strangerChat = await callRaw(`/api/relay/${helpThreadId}/messages`, stranger);
ok('посторонний не читает чужой чат (403)', strangerChat.status === 403);
const strangerMsg = await callRaw(`/api/relay/${helpThreadId}/messages`, stranger, { method: 'POST', body: JSON.stringify({ text: 'влез' }) });
ok('посторонний не пишет в чужой чат (403)', strangerMsg.status === 403);

// Relay: сообщения, непрочитанные, прочтение
await call(`/api/relay/${helpThreadId}/messages`, helper, { method: 'POST', body: JSON.stringify({ text: 'Привет! Посмотрю сегодня.' }) });
const seekerRelay = await call('/api/relay', seeker);
const seekerThread = seekerRelay.find((t) => t.id === helpThreadId);
ok('чат в списке: последнее сообщение и один непрочитанный', !!seekerThread && seekerThread.unread === 1 && seekerThread.lastMessage.text.includes('сегодня'));
const helperRelay = await call('/api/relay', helper);
ok('у отправителя чат без непрочитанных', helperRelay.find((t) => t.id === helpThreadId).unread === 0);
const readRes = await call(`/api/relay/${helpThreadId}/read`, seeker, { method: 'POST' });
ok('сообщение отмечено прочитанным', readRes.updated === 1);
const seekerRelayAfter = await call('/api/relay', seeker);
ok('непрочитанные обнулились', seekerRelayAfter.find((t) => t.id === helpThreadId).unread === 0);
const emptyMsg = await callRaw(`/api/relay/${helpThreadId}/messages`, seeker, { method: 'POST', body: JSON.stringify({ text: '   ' }) });
ok('пустое сообщение отклоняется', emptyMsg.status === 400);
const reply = await call(`/api/relay/${helpThreadId}/messages`, seeker, { method: 'POST', body: JSON.stringify({ text: 'Спасибо, жду!' }) });
ok('ответ в чате отправлен', reply.ok === true);
const dialog = await call(`/api/relay/${helpThreadId}/messages`, helper);
ok('в чате два сообщения, писать можно, собеседник верный', dialog.messages.length === 2 && dialog.canWrite === true && dialog.thread.other.name === 'Просящий');

// Relay по заявке: один чат на двоих, посторонним нельзя
const p3AppsForChat = (await call('/api/activity', owner)).applications.filter((a) => a.project_id === p3.id);
const appForChat = p3AppsForChat.find((a) => a.applicant_name === 'НеУчастник');
const openByOwner = await call('/api/relay/open', owner, { method: 'POST', body: JSON.stringify({ kind: 'application', refId: appForChat.id }) });
const openByApplicant = await call('/api/relay/open', nonMember, { method: 'POST', body: JSON.stringify({ kind: 'application', refId: appForChat.id }) });
ok('чат по заявке один для обеих сторон', openByOwner.id > 0 && openByOwner.id === openByApplicant.id);
const openStranger = await callRaw('/api/relay/open', stranger, { method: 'POST', body: JSON.stringify({ kind: 'application', refId: appForChat.id }) });
ok('посторонний не откроет чат по чужой заявке (403)', openStranger.status === 403);

// Help Exchange: закрытие и лимиты
const closeHelp = await call(`/api/help/${helpPost.id}/toggle`, seeker, { method: 'POST' });
ok('автор закрыл запись', closeHelp.isOpen === false);
const respondClosed = await callRaw(`/api/help/${helpPost.id}/respond`, third, { method: 'POST', body: JSON.stringify({ text: 'поздно' }) });
ok('отклик в закрытую запись запрещён', respondClosed.status === 400);
const strangerToggle = await callRaw(`/api/help/${helpPost.id}/toggle`, stranger, { method: 'POST' });
ok('чужой не может закрыть запись (403)', strangerToggle.status === 403);
for (let n = 0; n < 4; n++) await call('/api/help', seeker, { method: 'POST', body: JSON.stringify({ type: 'feedback', title: `Запись ${n}`, description: 'Проверка лимита' }) });
const helpLimit = await callRaw('/api/help', seeker, { method: 'POST', body: JSON.stringify({ type: 'need', title: 'Лишняя запись', description: 'Лимит' }) });
ok('лимит 5 записей помощи в сутки', helpLimit.status === 429);

// Следы сотрудничества
const ownerDbId = (await call('/api/me', owner)).id;
const thirdDbId = (await call('/api/me', third)).id;
const shortReview = await callRaw('/api/reviews', owner, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: guestDbId, text: 'ок' }) });
ok('слишком короткий след отклоняется', shortReview.status === 400);
const selfReview = await callRaw('/api/reviews', owner, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: ownerDbId, text: 'Отличная работа!' }) });
ok('след о себе запрещён', selfReview.status === 400);
const revOwnerToGuest = await call('/api/reviews', owner, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: guestDbId, text: 'Быстро собрал прототип и помог с тестами' }) });
ok('след оставлен', revOwnerToGuest.ok === true && revOwnerToGuest.id > 0);
const dupReview = await callRaw('/api/reviews', owner, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: guestDbId, text: 'Ещё один отзыв подряд' }) });
ok('повторный след в том же проекте запрещён', dupReview.status === 400);
const strangerReview = await callRaw('/api/reviews', stranger, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: guestDbId, text: 'Я тут не участвовал' }) });
ok('не-участник проекта не оставит след (403)', strangerReview.status === 403);
const nonParticipantTarget = await callRaw('/api/reviews', owner, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: strangerDbId, text: 'Этот человек не в проекте' }) });
ok('след человеку не из проекта отклоняется', nonParticipantTarget.status === 400);
const guestReviews = await call(`/api/users/${guestDbId}/reviews`, helper);
ok('след виден в профиле: автор, проект, текст', guestReviews.length === 1 && guestReviews[0].text.includes('прототип') && guestReviews[0].author.name === 'Владелец' && guestReviews[0].projectTitle === 'Тестовый проект' && guestReviews[0].mine === false);
const ownerViewReviews = await call(`/api/users/${guestDbId}/reviews`, owner);
ok('автор видит свой след как mine', ownerViewReviews[0].mine === true);
const guestToOwner = await call('/api/reviews', guest, { method: 'POST', body: JSON.stringify({ projectId: project.id, targetId: ownerDbId, text: 'Чётко ставил задачи и помогал' }) });
ok('участник оставил след владельцу', guestToOwner.ok === true);
const pDetail = await call(`/api/projects/${project.id}`, owner);
ok('в проекте есть команда и список оставленных следов', pDetail.members.some((m) => m.id === guestDbId) && pDetail.reviewedIds.includes(guestDbId));
const delAlien = await callRaw(`/api/reviews/${guestToOwner.id}`, third, { method: 'DELETE' });
ok('чужой след удалить нельзя (403)', delAlien.status === 403);
await call(`/api/reviews/${guestToOwner.id}`, guest, { method: 'DELETE' });
const ownerReviewsAfter = await call(`/api/users/${ownerDbId}/reviews`, helper);
ok('автор удалил свой след', ownerReviewsAfter.length === 0);
const reportReviewSelf = await callRaw('/api/reports', owner, { method: 'POST', body: JSON.stringify({ targetType: 'review', targetId: revOwnerToGuest.id, reason: 'на свой след' }) });
ok('жалоба на свой след запрещена', reportReviewSelf.status === 400);
const reportReview = await call('/api/reports', helper, { method: 'POST', body: JSON.stringify({ targetType: 'review', targetId: revOwnerToGuest.id, reason: 'проверка' }) });
ok('жалоба на след отправлена', reportReview.ok === true);
const reportHelp = await call('/api/reports', helper, { method: 'POST', body: JSON.stringify({ targetType: 'help', targetId: helpPost.id, reason: 'проверка' }) });
ok('жалоба на запись помощи отправлена', reportHelp.ok === true);

// Лимит сообщений: у помощника уже 1 сообщение, добиваем до 60, 61-е блокируется
let lastMsgStatus = 0;
for (let n = 0; n < 59; n++) {
  const r = await callRaw(`/api/relay/${helpThreadId}/messages`, helper, { method: 'POST', body: JSON.stringify({ text: `сообщение ${n}` }) });
  lastMsgStatus = r.status;
}
ok('60 сообщений в сутки проходят', lastMsgStatus === 201);
const msgLimit = await callRaw(`/api/relay/${helpThreadId}/messages`, helper, { method: 'POST', body: JSON.stringify({ text: 'лишнее' }) });
ok('лимит 60 сообщений в сутки', msgLimit.status === 429);

// ---- Проверки правок 21.12.2026 ----
// Профиль: пустое обязательное поле не сохраняется.
const emptyAbout = await callRaw('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: '', skills: ['React'] }) });
ok('профиль без «О себе» отклоняется', emptyAbout.status === 400);
const emptySkills = await callRaw('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: 'Текст', skills: [] }) });
ok('профиль без навыков отклоняется', emptySkills.status === 400);
const emptyName = await callRaw('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: '', about: 'Текст', skills: ['React'] }) });
ok('профиль без имени отклоняется', emptyName.status === 400);
// Навыки: один и тот же навык с разного регистра и пробелов считается одним.
const dupSkills = await call('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: 'Текст', skills: ['Python', ' python ', 'PYTHON', 'React'] }) });
ok('дубли навыков без учёта регистра схлопываются', dupSkills.skills.filter((x) => x.toLowerCase() === 'python').length === 1);
// Лимиты навыков: 31 навык и длинный навык отклоняются.
const manySkills = Array.from({ length: 31 }, (_, i) => `Навык${i}`);
const tooManySkills = await callRaw('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: 'Текст', skills: manySkills }) });
ok('31 навык отклоняется', tooManySkills.status === 400);
const longSkill = await callRaw('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: 'Текст', skills: ['А'.repeat(31)] }) });
ok('навык длиннее 30 символов отклоняется', longSkill.status === 400);
await call('/api/me', owner, { method: 'PUT', body: JSON.stringify({ name: 'Владелец', about: 'Делаю MVP', skills: ['Python', 'React'] }) });
// Проект: название длиннее 49 символов отклоняется, без описания отклоняется.
const longTitle = await callRaw('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'А'.repeat(50), description: 'Описание', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
ok('название проекта длиннее 49 символов отклоняется', longTitle.status === 400);
const noDesc = await callRaw('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'Без описания', description: '', positions: [{ title: 'Позиция', description: 'Делать', skills: ['React'] }] }) });
ok('проект без описания отклоняется', noDesc.status === 400);
// Редактирование: новая позиция при редактировании не пропадает после сохранения (баг 12).
const pEdit = await call('/api/projects', owner, { method: 'POST', body: JSON.stringify({ title: 'Проект для правки позиций', description: 'Описание', positions: [{ title: 'Первая', description: 'Делать одно', skills: ['React'] }] }) });
const edited = await call(`/api/projects/${pEdit.id}`, owner, { method: 'PUT', body: JSON.stringify({ title: 'Проект для правки позиций', description: 'Описание обновлено', positions: [
  { id: pEdit.positions[0].id, title: 'Первая', description: 'Делать одно', skills: ['React'] },
  { title: 'Новая позиция', description: 'Делать другое', skills: ['Python'] },
] }) });
ok('новая позиция добавлена при редактировании', edited.positions.length === 2 && edited.positions.some((x) => x.title === 'Новая позиция'));
const refetched = await call(`/api/projects/${pEdit.id}`, owner);
ok('новая позиция видна при повторном открытии проекта', refetched.positions.length === 2 && refetched.positions.some((x) => x.title === 'Новая позиция'));
// Удаление позиции при редактировании.
const edited2 = await call(`/api/projects/${pEdit.id}`, owner, { method: 'PUT', body: JSON.stringify({ title: 'Проект для правки позиций', description: 'Описание обновлено', positions: [
  { id: pEdit.positions[0].id, title: 'Первая', description: 'Делать одно', skills: ['React'] },
] }) });
ok('удалённая позиция пропадает из проекта', edited2.positions.length === 1 && edited2.positions[0].title === 'Первая');
// Удаление профиля: запрос проходит без ошибки, данные чистятся, повторный вход создаёт пустой профиль.
const doomed = { id: 8899, first_name: 'Удаляемый', username: 'doomed_test' };
const doomedProfile = await call('/api/me', doomed, { method: 'PUT', body: JSON.stringify({ name: 'Удаляемый', about: 'Сейчас удалюсь', skills: ['Go'] }) });
const doomedDbId = doomedProfile.id;
const delRes = await callRaw('/api/me', doomed, { method: 'DELETE' });
ok('удаление профиля проходит без внутренней ошибки', delRes.status === 200);
const afterDel = await callRaw('/api/me', doomed);
ok('после удаления доступ по старой подписи закрыт (401)', afterDel.status === 401);
// Удалённый профиль по прямой ссылке: без навыков, даже если строки навыков остались в базе.
const delProfile = await fetch(`${BASE}/api/users/${doomedDbId}`, { headers: { 'x-telegram-init-data': initData(owner) } });
const delProfileData = await delProfile.json();
ok('удалённого профиля нет в выдаче навыков', delProfile.status === 200 && delProfileData.name === 'Удалённый участник' && delProfileData.skills.length === 0 && delProfileData.username === null);

// Сессия после удаления профиля: старый токен получает 401, новый пользователь не создаётся.
const sessTg = 8898;
const sessCode = '737373';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
db(`INSERT OR REPLACE INTO login_codes (code_hash, telegram_id, expires_at) VALUES ('${sha(sessCode)}', ${sessTg}, ${Math.floor(Date.now() / 1000) + 600})`);
const sessLogin = await fetch(`${BASE}/api/auth/code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: sessCode }) });
const sessToken = (await sessLogin.json()).token;
const meBefore = await fetch(`${BASE}/api/me`, { headers: { 'x-session-token': sessToken } });
const meBeforeData = await meBefore.json();
const sessDel = await fetch(`${BASE}/api/me`, { method: 'DELETE', headers: { 'x-session-token': sessToken } });
const meAfter = await fetch(`${BASE}/api/me`, { headers: { 'x-session-token': sessToken } });
ok('сессия: вход по коду и профиль до удаления (200)', sessLogin.status === 200 && meBefore.status === 200 && meBeforeData.id > 0);
ok('сессия после удаления профиля: тот же токен -> 401', sessDel.status === 200 && meAfter.status === 401);
const sessRows = dbRows(`SELECT id, is_deleted FROM users WHERE telegram_id = ${sessTg}`);
ok('после удаления новый пользователь в базе не создан', sessRows.length === 1 && sessRows[0].id === meBeforeData.id && sessRows[0].is_deleted === 1);

// Webhook: верный секрет открывает путь, неверный — 403.
const localSecret = (() => { try { return fs.readFileSync('.dev.vars', 'utf8').match(/^WEBHOOK_SECRET=(.*)$/m)[1].trim(); } catch { return ''; } })();
const whOk = await fetch(`${BASE}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': localSecret }, body: '{}' });
const whBad = await fetch(`${BASE}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'wrong' }, body: '{}' });
ok('webhook: верный секрет -> 200, неверный -> 403', whOk.status === 200 && whBad.status === 403);
// Генерация кода входа через /login: новый код, живёт 10 минут, старый заменяется.
const loginMsg = JSON.stringify({ message: { text: '/login', chat: { id: 111 }, from: { id: 111, is_bot: false } } });
const lc1 = await fetch(`${BASE}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': localSecret }, body: loginMsg });
const lcRows1 = dbRows('SELECT code_hash, expires_at FROM login_codes WHERE telegram_id = 111');
const nowSec = Math.floor(Date.now() / 1000);
ok('/login создаёт код входа на 10 минут', lc1.status === 200 && lcRows1.length === 1 && lcRows1[0].expires_at > nowSec + 540 && lcRows1[0].expires_at <= nowSec + 610);
await fetch(`${BASE}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': localSecret }, body: loginMsg });
const lcRows2 = dbRows('SELECT code_hash FROM login_codes WHERE telegram_id = 111');
ok('повторный /login даёт новый код', lcRows2.length === 1 && lcRows2[0].code_hash !== lcRows1[0].code_hash);

// Главная страница отдаётся
// Повтор при обрыве соединения: после долгой паузы (wrangler d1 через подпроцесс) пул Node может держать мёртвый сокет.
let home;
try { home = await fetch(BASE + '/'); } catch { home = await fetch(BASE + '/'); }
ok('Mini App открывается', home.status === 200 && (await home.text()).includes('BuildMate'));

console.log(results.join('\n'));
