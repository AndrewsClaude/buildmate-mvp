// Демо-данные для показа 24.12.2026 22:00 МСК.
// Создаёт 7 профилей с навыками и 3 проекта, чтобы подбор по тегам
// был виден в живом каталоге (matchedSkills в карточке проекта).
//
// Запуск локально (wrangler dev уже поднят, токен тестовый):
//   node tools/seed-demo.mjs
// Запуск на живом Worker:
//   SEED_BASE_URL=https://<worker> SEED_BOT_TOKEN="<токен бота>" node tools/seed-demo.mjs
// Токен из переменных окружения в код и в вывод не печатается.
// Повторный запуск не плодит дубли: проекты с тем же названием пропускаются.
import crypto from 'node:crypto';

const BASE = (process.env.SEED_BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const TOKEN = process.env.SEED_BOT_TOKEN || '123456:fake-test-token';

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

// Вымышленные Telegram ID из диапазона 91xxxxxxx: не совпадут с реальными людьми.
const PEOPLE = [
  { id: 910000001, firstName: 'Анна Соколова', username: 'demo_anna', about: 'Дизайнер интерфейсов, 5 лет в веб-дизайне. Люблю делать понятные формы и тёплые палитры.', skills: ['Дизайн', 'UI/UX', 'Фронтенд'] },
  { id: 910000002, firstName: 'Дмитрий Орлов', username: 'demo_dmitry', about: 'Бэкенд-разработчик. Пишу Telegram-ботов и API на Python, держу серверы в порядке.', skills: ['Python', 'Бэкенд', 'Telegram-боты'] },
  { id: 910000003, firstName: 'Мария Ким', username: 'demo_maria', about: 'Фронтенд-разработчик. React и TypeScript, портфолио и лендинги под ключ.', skills: ['React', 'TypeScript', 'Фронтенд'] },
  { id: 910000004, firstName: 'Игорь Лебедев', username: 'demo_igor', about: 'Маркетолог и автор текстов. Пишу посты, снимаю короткие видео, помогаю упаковать продукт.', skills: ['Маркетинг', 'Тексты', 'Видео'] },
  { id: 910000005, firstName: 'Ольга Романова', username: 'demo_olga', about: 'Исследователь AI. Строю простые ассистенты и проверяю гипотезы на данных.', skills: ['AI', 'Python', 'Исследования'] },
  { id: 910000006, firstName: 'Павел Зимин', username: 'demo_pavel', about: 'Организую проекты: цели, сроки, команда. Занимаюсь дизайном и продвижением.', skills: ['Управление', 'Маркетинг', 'Дизайн'] },
  { id: 910000007, firstName: 'Сергей Волков', username: 'demo_sergey', about: 'Разработчик. JavaScript и Node.js, делаю сайты и ботов, интересуюсь AI-сервисами.', skills: ['JavaScript', 'Node.js', 'React'] },
];

const PROJECTS = [
  {
    ownerId: 910000002,
    title: 'Телеграм-бот для записи в коворкинг',
    description: 'Бот, который бронирует переговорные комнаты: свободных слотов нет в одном месте, люди пишут администратору вручную. Нужна команда на 2–3 недели.',
    positions: [
      { title: 'Разработчик бэкенда', description: 'API бронирования, расписание, напоминания в Telegram.', skills: ['Python', 'Бэкенд', 'Telegram-боты'] },
      { title: 'Дизайнер интерфейсов', description: 'Экраны бота, выбор даты и комнаты, подтверждение записи.', skills: ['Дизайн', 'UI/UX'] },
    ],
  },
  {
    ownerId: 910000003,
    title: 'Сайт-портфолио для фотографа',
    description: 'Лёгкий сайт с галереей и формой заявки на съёмку. Нужен фронтенд и живые тексты про услуги.',
    positions: [
      { title: 'Фронтенд-разработчик', description: 'Галерея, адаптив под телефон, форма заявки.', skills: ['React', 'TypeScript', 'JavaScript'] },
      { title: 'Текстовик', description: 'Тексты услуг и страницы тарифов, без воды.', skills: ['Тексты', 'Маркетинг'] },
    ],
  },
  {
    ownerId: 910000005,
    title: 'AI-ассистент для поиска заказчиков',
    description: 'Маленький ассистент: по описанию проекта предлагает услуги и пишет первое письмо клиенту. Соберём на открытых моделях.',
    positions: [
      { title: 'ML-инженер', description: 'Промпты, проверка качества ответов, простые тесты на данных.', skills: ['AI', 'Python', 'Исследования'] },
      { title: 'Продюсер контента', description: 'Короткие видео и посты о продукте, воронка в Telegram.', skills: ['Видео', 'Маркетинг', 'Тексты'] },
    ],
  },
];

let projectsCreated = 0, projectsSkipped = 0;
const summary = [];

for (const person of PEOPLE) {
  const user = { id: person.id, first_name: person.firstName, username: person.username };
  await call('/api/me', user, { method: 'PUT', body: JSON.stringify({ name: person.firstName, about: person.about, skills: person.skills }) });
  summary.push(`профиль: ${person.firstName} — навыки: ${person.skills.join(', ')}`);
}

for (const project of PROJECTS) {
  const owner = PEOPLE.find((p) => p.id === project.ownerId);
  const user = { id: owner.id, first_name: owner.firstName, username: owner.username };
  const existing = await call('/api/projects', user);
  if (existing.some((p) => p.title === project.title)) { projectsSkipped++; continue; }
  await call('/api/projects', user, { method: 'POST', body: JSON.stringify({ title: project.title, description: project.description, positions: project.positions }) });
  projectsCreated++;
}

// Проверка подбора: как каталог видит каждый демо-профиль.
const matching = [];
for (const person of PEOPLE) {
  const user = { id: person.id, first_name: person.firstName, username: person.username };
  const catalog = await call('/api/projects', user);
  const hits = catalog.filter((p) => p.matchedSkills.length > 0)
    .map((p) => `«${p.title}» (${p.matchedSkills.join(', ')})`);
  matching.push(`${person.firstName}: ${hits.length ? hits.join('; ') : 'совпадений нет'}`);
}

console.log(`База: ${BASE}`);
console.log(`Профили: ${PEOPLE.length}`);
console.log(`Проекты: создано ${projectsCreated}, уже было ${projectsSkipped} (из ${PROJECTS.length})`);
console.log('\nПодбор по тегам в каталоге:');
console.log(matching.join('\n'));
console.log('\nДемо готово. Откройте Mini App: вкладка «Проекты» показывает совпадения для вашего профиля.');
