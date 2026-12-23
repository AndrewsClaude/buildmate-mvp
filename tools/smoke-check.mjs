// Дымовая проверка вручную: показывает все маршруты и пример ответа, ничего не меняет.
const BASE = 'http://127.0.0.1:8787';
const routes = [
  ['GET', '/', 'главная страница (HTML)'],
  ['GET', '/api/me', 'мой профиль (без входа — 401)'],
  ['GET', '/api/projects', 'список проектов'],
  ['GET', '/api/help', 'лента помощи'],
  ['GET', '/api/relay', 'мои чаты'],
  ['GET', '/api/activity', 'активность'],
  ['GET', '/api/users', 'список участников'],
];
for (const [m, p, desc] of routes) {
  const r = await fetch(BASE + p, { method: m });
  const t = await r.text().catch(() => '');
  console.log(`${m} ${p} — ${r.status} — ${desc}. Тело: ${t.slice(0, 90).replace(/\s+/g, ' ')}`);
}
const noauth = await fetch(BASE + '/api/help');
console.log(`GET /api/help без входа — ${noauth.status}`);
