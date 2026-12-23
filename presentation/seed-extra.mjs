// Демо-данные для скриншотов презентации: заявки, чаты Relay, помощь, следы.
// Работает как Анна Соколова (910000001) через подписанный initData, как tools/seed-demo.mjs.
// Запуск: node presentation/seed-extra.mjs (wrangler dev поднят, база уже наполнена seed-demo).
import crypto from 'node:crypto';

const BASE = 'http://127.0.0.1:8787';
const TOKEN = '123456:fake-test-token';

function hmac(key, data) { return crypto.createHmac('sha256', key).update(data).digest('hex'); }
function initData(user) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  fields.hash = hmac(hmac('WebAppData', TOKEN), check);
  return new URLSearchParams(fields).toString();
}
async function call(path, user, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: { 'content-type': 'application/json', 'x-telegram-init-data': initData(user), ...(options.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const anna = { id: 910000001, first_name: 'Анна Соколова', username: 'demo_anna' };
const dm = { id: 910000002, first_name: 'Дмитрий Орлов', username: 'demo_dmitry' };
const maria = { id: 910000003, first_name: 'Мария Ким', username: 'demo_maria' };
const igor = { id: 910000004, first_name: 'Игорь Лебедев', username: 'demo_igor' };
const olga = { id: 910000005, first_name: 'Ольга Романова', username: 'demo_olga' };
const sergey = { id: 910000007, first_name: 'Сергей Волков', username: 'demo_sergey' };

// 1. Анна -> проект Марии (позиция «Фронтенд-разработчик»): заявка, принять, подтвердить.
const mariaProjects = await call('/api/projects', anna);
const portfolio = mariaProjects.find((p) => p.title === 'Сайт-портфолио для фотографа');
const frontPos = portfolio.positions.find((x) => x.title === 'Фронтенд-разработчик');
await call(`/api/projects/${portfolio.id}/apply`, anna, { method: 'POST', body: JSON.stringify({ positionId: frontPos.id }) });
const actMaria = await call('/api/activity', maria);
const app = actMaria.applications.find((a) => a.project_id === portfolio.id);
await call(`/api/applications/${app.id}/decision`, maria, { method: 'POST', body: JSON.stringify({ accept: true }) });
await call(`/api/applications/${app.id}/confirm`, anna, { method: 'POST', body: JSON.stringify({ accept: true }) });
console.log('заявка Анны в проект Марии: принята и подтверждена');

// 2. Сообщение в чат Relay по заявке (Анна -> Мария). Тред открывается через /api/relay/open.
const opened = await call('/api/relay/open', anna, { method: 'POST', body: JSON.stringify({ kind: 'application', refId: app.id }) });
const appThread = { id: opened.id };
await call(`/api/relay/${appThread.id}/messages`, anna, { method: 'POST', body: JSON.stringify({ text: 'Привет! Собираю галерею и форму заявки, покажите примеры работ.' }) });
await call(`/api/relay/${appThread.id}/messages`, maria, { method: 'POST', body: JSON.stringify({ text: 'Анна, спасибо! Пришлю референсы вечером, начнём с главной страницы.' }) });
console.log('чат по заявке: 2 сообщения');

// 3. Анна -> проект Дмитрия (позиция «Дизайнер интерфейсов»): заявка висит в активности.
const dmProjects = await call('/api/projects', dm);
const cowork = dmProjects.find((p) => p.title === 'Телеграм-бот для записи в коворкинг');
const designPos = cowork.positions.find((x) => x.title === 'Дизайнер интерфейсов');
await call(`/api/projects/${cowork.id}/apply`, anna, { method: 'POST', body: JSON.stringify({ positionId: designPos.id }) });
console.log('заявка Анны в проект Дмитрия: ожидает решения');

// 4. Помощь: запись Анны «нужна помощь», отклик Сергея, сообщения в чате.
const post = await call('/api/help', anna, { method: 'POST', body: JSON.stringify({ type: 'need', title: 'Нужна помощь: форма заявки на сайт', description: 'Проверьте сценарий отправки формы на телефоне и тексты ошибок. React, лендинг фотографа.', link: '', skills: ['React', 'Фронтенд'] }) });
const resp = await call(`/api/help/${post.id}/respond`, sergey, { method: 'POST', body: JSON.stringify({ text: 'Проверю форму на мобильном и напишу список замечаний.' }) });
await call(`/api/relay/${resp.threadId}/messages`, sergey, { method: 'POST', body: JSON.stringify({ text: 'Посмотрел: на маленьком экране кнопка уходит за край. Предлагаю фикс.' }) });
await call(`/api/relay/${resp.threadId}/messages`, anna, { method: 'POST', body: JSON.stringify({ text: 'Спасибо! Правлю сегодня и покажу результат.' }) });
console.log('помощь: запись Анны, отклик Сергея, чат');

// 5. Ещё записи помощи для ленты: «могу помочь» (Игорь) и «нужен фидбек» (Ольга).
await call('/api/help', igor, { method: 'POST', body: JSON.stringify({ type: 'offer', title: 'Помогу упаковать продукт в пост', description: 'Разберём ваш продукт и соберём 3 поста для Telegram: что это, для кого и зачем.', link: 'https://t.me/demo_igor', skills: ['Маркетинг', 'Тексты'] }) });
await call('/api/help', olga, { method: 'POST', body: JSON.stringify({ type: 'feedback', title: 'Нужен фидбек: описание AI-ассистента', description: 'Прочтите описание в 5 строках и скажите честно: понятно ли, что делает ассистент?', link: '', skills: ['AI', 'Тексты'] }) });
console.log('лента помощи: 3 записи');

// 6. След сотрудничества: Анна о Марии по общему проекту.
const meAnna = await call('/api/me', anna);
const meMaria = await call('/api/me', maria);
await call('/api/reviews', anna, { method: 'POST', body: JSON.stringify({ projectId: portfolio.id, targetId: meMaria.id, text: 'Мария быстро дала бриф и референсы, работа шла без воды.' }) });
console.log('след: Анна -> Мария');

console.log('seed-extra готов');
