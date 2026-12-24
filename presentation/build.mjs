// BuildMate для конкурса BUILD FOR BUILD: сборка PPTX (16:9, стиль «Тёплый уголь»).
// Запуск: node presentation/build.mjs -> presentation/BuildMate-BUILD-FOR-BUILD.pptx
// PDF: soffice --headless --convert-to pdf BuildMate-BUILD-FOR-BUILD.pptx
import PptxGenJS from 'pptxgenjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const S = path.join(DIR, 'screens');

const BG = '12100E', PANEL = '1C1916', PANEL2 = '26211C', TEXT = 'F3EDE5', MUTED = 'A99B8A',
  AMBER = 'F7A600', AMBER2 = 'FFB340', GREEN = '5FB58A';

const pptx = new PptxGenJS();
pptx.defineLayout({ name: 'W169', width: 13.333, height: 7.5 });
pptx.layout = 'W169';
pptx.author = 'BuildMate';
pptx.title = 'BuildMate — BUILD FOR BUILD';

const W = 13.333, H = 7.5;
let pageNum = 0;

function slide() {
  const s = pptx.addSlide();
  s.background = { color: BG };
  pageNum += 1;
  // Мягкое световое пятно на фоне.
  s.addShape('ellipse', { x: 8.6, y: -2.6, w: 8, h: 6.4, fill: { color: AMBER, transparency: 93 }, line: { type: 'none' } });
  s.addShape('ellipse', { x: -2.4, y: 5.6, w: 6.4, h: 4.6, fill: { color: AMBER, transparency: 95 }, line: { type: 'none' } });
  // Подвал.
  s.addText('BUILD FOR BUILD · декабрь 2026', { x: 0.55, y: 7.02, w: 6, h: 0.3, fontFace: 'Inter', fontSize: 11, color: MUTED, margin: 0 });
  s.addText(String(pageNum), { x: 12.3, y: 7.02, w: 0.5, h: 0.3, fontFace: 'Inter', fontSize: 11, color: MUTED, align: 'right', margin: 0 });
  return s;
}
function kicker(s, text, x = 0.55, y = 0.42) {
  s.addText(text.toUpperCase(), { x, y, w: 9, h: 0.35, fontFace: 'Inter', fontSize: 12, bold: true, color: AMBER, margin: 0, charSpacing: 2 });
}
function title(s, text, x = 0.55, y = 0.78, w = 12.2, size = 40) {
  s.addText(text, { x, y, w, h: 1.1, fontFace: 'Inter', fontSize: size, bold: true, color: TEXT, margin: 0, lineSpacingMultiple: 1.05 });
}
function bullets(s, items, x, y, w, size = 17, gap = 0.52) {
  items.forEach((t, i) => {
    const yy = y + i * gap;
    s.addShape('ellipse', { x: x + 0.02, y: yy + 0.11, w: 0.14, h: 0.14, fill: { color: AMBER }, line: { type: 'none' } });
    s.addText(t, { x: x + 0.34, y: yy, w: w - 0.34, h: gap, fontFace: 'Inter', fontSize: size, color: TEXT, margin: 0, lineSpacingMultiple: 1.05 });
  });
}
function caption(s, text, x, y, w) {
  s.addText(text, { x, y, w, h: 0.3, fontFace: 'Inter', fontSize: 12, color: MUTED, margin: 0 });
}
// Рамка телефона: тёмная панель-«корпус» + скриншот внутри, пропорции как в файле.
function phone(s, img, x, y, h) {
  const w = h * (780 / 1688), pad = 0.09;
  s.addShape('roundRect', { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2, rectRadius: 0.22, fill: { color: PANEL2 }, line: { color: '3A322A', width: 1.5 } });
  s.addImage({ path: img, x, y, w, h });
  return { x, y, w, h };
}
// Рамка окна браузера: верхняя плашка с точками + скриншот, пропорции как в файле.
function browser(s, img, x, y, w) {
  const h = w * (1800 / 2880), bar = 0.34;
  s.addShape('roundRect', { x, y, w, h: h + bar, rectRadius: 0.1, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
  ['E4572E', AMBER, GREEN].forEach((c, i) => {
    s.addShape('ellipse', { x: x + 0.16 + i * 0.2, y: y + 0.1, w: 0.13, h: 0.13, fill: { color: c }, line: { type: 'none' } });
  });
  s.addImage({ path: img, x, y: y + bar, w, h });
  return { x, y, w, h: h + bar };
}

// ---------- 1. Обложка ----------
{
  const s = slide();
  s.addText([{ text: 'Build', options: { color: TEXT } }, { text: 'Mate', options: { color: AMBER } }],
    { x: 0.55, y: 1.15, w: 7.6, h: 1.3, fontFace: 'Inter', fontSize: 66, bold: true, margin: 0 });
  s.addText('Найти своих и собрать команду', { x: 0.55, y: 2.6, w: 7.4, h: 0.7, fontFace: 'Inter', fontSize: 30, bold: true, color: TEXT, margin: 0 });
  s.addText('Бесплатный Telegram-бот и Mini App\nдля сообщества Build is Real', { x: 0.55, y: 3.5, w: 6.8, h: 1.1, fontFace: 'Inter', fontSize: 18, color: MUTED, margin: 0, lineSpacingMultiple: 1.25 });
  s.addText('Конкурс BUILD FOR BUILD · декабрь 2026', { x: 0.55, y: 5.55, w: 6.8, h: 0.4, fontFace: 'Inter', fontSize: 15, color: AMBER2, margin: 0 });
  phone(s, path.join(S, 'mob-catalog.png'), 9.35, 0.7, 5.6);
}

// ---------- 2. Идея ----------
{
  const s = slide();
  kicker(s, 'Идея');
  title(s, 'Как всё начиналось');
  bullets(s, [
    'В сообществе — люди с разными навыками',
    'Собрать команду под задачу тяжело',
    'Непонятно, кто что умеет и кто свободен',
  ], 0.55, 2.5, 11.4, 22, 0.85);
}

// ---------- 3. Решение ----------
{
  const s = slide();
  kicker(s, 'Решение');
  title(s, 'Бот + Mini App + теги');
  const cards = [
    ['Бот', 'Вход, коды, уведомления'],
    ['Mini App', 'Профили, проекты, помощь'],
    ['Теги', 'Подбор без AI, честно'],
  ];
  cards.forEach(([h, b], i) => {
    const x = 0.55 + i * 4.15;
    s.addShape('roundRect', { x, y: 2.6, w: 3.7, h: 2.1, rectRadius: 0.12, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
    s.addText(h, { x: x + 0.35, y: 2.95, w: 3.0, h: 0.6, fontFace: 'Inter', fontSize: 26, bold: true, color: AMBER2, margin: 0 });
    s.addText(b, { x: x + 0.35, y: 3.75, w: 3.0, h: 0.7, fontFace: 'Inter', fontSize: 16, color: TEXT, margin: 0 });
  });
}

// ---------- 4. Как попасть внутрь ----------
{
  const s = slide();
  kicker(s, 'Вход');
  title(s, 'Как попасть внутрь');
  bullets(s, [
    '@BuildMateMVP_Bot — первый шаг',
    '/start — кнопка «Открыть BuildMate»',
    'Вход по коду из бота — 6 цифр',
    'Код одноразовый, живёт 10 минут',
  ], 0.55, 2.4, 6.6, 18, 0.66);
  phone(s, path.join(S, 'bot-chat.png'), 8.1, 0.55, 5.9);
  caption(s, 'Макет: интерфейс Telegram-бота', 7.4, 6.62, 4.4);
}

// ---------- 5. Mini App: каталог ----------
{
  const s = slide();
  kicker(s, 'Mini App');
  title(s, 'Каталог проектов');
  browser(s, path.join(S, 'desk-catalog.png'), 0.55, 1.9, 6.5);
  caption(s, 'Подбор по тегам: видно, какие проекты подходят под ваши навыки', 0.55, 6.45, 11);
}

// ---------- 6. Карточка проекта ----------
{
  const s = slide();
  kicker(s, 'Проекты');
  title(s, 'Карточка проекта');
  bullets(s, [
    'Позиции с нужными навыками',
    'Заявка на позицию — в два шага',
    'Приглашение участника — напрямую',
    'Команда и след сотрудничества видны сразу',
  ], 0.55, 2.3, 6.9, 18, 0.66);
  phone(s, path.join(S, 'mob-project.png'), 8.35, 0.55, 5.9);
}

// ---------- 7. Профиль и участники ----------
{
  const s = slide();
  kicker(s, 'Люди');
  title(s, 'Профиль и участники');
  browser(s, path.join(S, 'desk-people.png'), 0.55, 1.85, 6.7);
  browser(s, path.join(S, 'desk-profile.png'), 8.55, 1.85, 4.23);
  caption(s, 'Каталог участников с навыками; справа — профиль', 0.55, 6.35, 11);
}

// ---------- 8. Помощь ----------
{
  const s = slide();
  kicker(s, 'Помощь');
  title(s, 'Записи: помощь и фидбек', 0.55, 0.78, 7.2, 36);
  const chips = ['Нужна помощь', 'Могу помочь', 'Нужен фидбек'];
  chips.forEach((c, i) => {
    s.addShape('roundRect', { x: 0.55 + i * 2.5, y: 2.35, w: 2.3, h: 0.55, rectRadius: 0.27, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
    s.addText(c, { x: 0.55 + i * 2.5, y: 2.47, w: 2.3, h: 0.36, fontFace: 'Inter', fontSize: 14, bold: true, color: AMBER2, align: 'center', margin: 0 });
  });
  bullets(s, [
    'Отклик — чат с автором сразу',
    'Это то, чем живёт сообщество',
  ], 0.55, 3.5, 6.6, 18, 0.66);
  phone(s, path.join(S, 'mob-help.png'), 8.35, 0.55, 5.9);
}

// ---------- 9. Relay и активность ----------
{
  const s = slide();
  kicker(s, 'Relay');
  title(s, 'Чаты и активность');
  bullets(s, [
    'Переписка вокруг заявки, приглашения, отклика',
    'Непрочитанные — на виду',
    'Уведомления приходят в бота',
  ], 0.55, 2.4, 6.6, 18, 0.66);
  phone(s, path.join(S, 'mob-chat.png'), 8.35, 0.55, 5.9);
}

// ---------- 10. Доверие и порядок ----------
{
  const s = slide();
  kicker(s, 'Доверие');
  title(s, 'Доверие и порядок');
  const items = ['Следы сотрудничества', 'Отзывы о совместной работе', 'Жалобы в закрытую группу', 'Модерация', 'Дневные лимиты', 'Удаление профиля'];
  items.forEach((t, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 0.55 + col * 4.15, y = 2.35 + row * 1.55;
    s.addShape('roundRect', { x, y, w: 3.7, h: 1.15, rectRadius: 0.12, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
    s.addShape('ellipse', { x: x + 0.3, y: y + 0.42, w: 0.3, h: 0.3, fill: { color: GREEN }, line: { type: 'none' } });
    s.addText(t, { x: x + 0.8, y: y + 0.35, w: 2.7, h: 0.7, fontFace: 'Inter', fontSize: 16, bold: true, color: TEXT, margin: 0 });
  });
}

// ---------- 11. Дизайн ----------
{
  const s = slide();
  kicker(s, 'Дизайн');
  title(s, 'Почему «Тёплый уголь»');
  const pal = [
    [BG, 'Тёплый уголь', '#12100E', 'Фон'],
    [PANEL, 'Карточки', '#1C1916', 'Поверхности'],
    [PANEL2, 'Панели', '#26211C', 'Рамки, поля'],
    [TEXT, 'Текст', '#F3EDE5', 'Главный'],
    [MUTED, 'Второй текст', '#A99B8A', 'Подписи'],
    [AMBER, 'Акцент', '#F7A600', 'Только в действии'],
    [GREEN, 'Статус', '#5FB58A', 'Открыто / успех'],
  ];
  pal.forEach(([c, name, hex, note], i) => {
    const x = 0.55 + i * 1.78;
    s.addShape('roundRect', { x, y: 2.3, w: 1.55, h: 1.55, rectRadius: 0.1, fill: { color: c }, line: { color: PANEL2, width: 1.25 } });
    s.addText(name, { x, y: 4.05, w: 1.62, h: 0.55, fontFace: 'Inter', fontSize: 14, bold: true, color: TEXT, margin: 0 });
    s.addText(`${hex} · ${note}`, { x, y: 4.55, w: 1.62, h: 0.6, fontFace: 'Inter', fontSize: 12, color: MUTED, margin: 0 });
  });
  bullets(s, ['Тёмная тема', 'Янтарь — только в действии', 'Шрифт Inter'], 0.55, 5.5, 11, 17, 0.5);
}

// ---------- 12. Как устроено ----------
{
  const s = slide();
  kicker(s, 'Структура');
  title(s, 'Как устроено');
  const rows = [
    ['React + TypeScript + Vite', 'Mini App'],
    ['Cloudflare Workers', 'API и бот'],
    ['D1', 'База данных'],
    ['Бесплатный тариф', 'Хостинг']
  ];
  rows.forEach(([a, b], i) => {
    const y = 2.2 + i * 0.82;
    s.addShape('roundRect', { x: 0.55, y, w: 12.23, h: 0.62, rectRadius: 0.08, fill: { color: PANEL }, line: { color: PANEL2, width: 1 } });
    s.addText(a, { x: 0.9, y: y + 0.15, w: 5.5, h: 0.36, fontFace: 'Inter', fontSize: 16, bold: true, color: TEXT, margin: 0 });
    s.addText(b, { x: 6.9, y: y + 0.15, w: 5.6, h: 0.36, fontFace: 'Inter', fontSize: 16, color: MUTED, margin: 0 });
  });
}

// ---------- 13. Что проверено ----------
{
  const s = slide();
  kicker(s, 'Проверки');
  title(s, 'Что проверено');
  const nums = [
    ['90', 'API-тестов — все зелёные'],
    ['97', 'пунктов чек-листа — все зелёные'],
    ['VibeSec', 'все найденные уязвимости закрыты'],
    ['Живая версия', 'работает: бот, Mini App, API'],
  ];
  nums.forEach(([n, b], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 0.55 + col * 6.25, y = 2.3 + row * 1.95;
    s.addShape('roundRect', { x, y, w: 5.9, h: 1.55, rectRadius: 0.12, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
    s.addShape('ellipse', { x: x + 0.35, y: y + 0.35, w: 0.3, h: 0.3, fill: { color: GREEN }, line: { type: 'none' } });
    s.addText(n, { x: x + 0.9, y: y + 0.2, w: 4.6, h: 0.6, fontFace: 'Inter', fontSize: 30, bold: true, color: AMBER2, margin: 0 });
    s.addText(b, { x: x + 0.9, y: y + 0.95, w: 4.6, h: 0.5, fontFace: 'Inter', fontSize: 15, color: TEXT, margin: 0 });
  });
}

// ---------- 14. Итог и дальше ----------
{
  const s = slide();
  kicker(s, 'Итог');
  title(s, 'Что дальше');
  const cols = [
    ['Уже работает', ['Профили, проекты, помощь', 'Чаты и уведомления', 'Кнопки «Принять» в боте', 'Модерация и лимиты']],
    ['Осталось', ['Проверка на телефонах участников', 'Модерация в живом режиме', 'Демо-показ 24.12']],
    ['Планы', ['Рост каталога навыков', 'Новые форматы помощи']],
  ];
  cols.forEach(([h, items], ci) => {
    const x = 0.55 + ci * 4.15;
    s.addShape('roundRect', { x, y: 2.3, w: 3.7, h: 3.4, rectRadius: 0.12, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
    s.addText(h, { x: x + 0.35, y: 2.6, w: 3.0, h: 0.5, fontFace: 'Inter', fontSize: 20, bold: true, color: AMBER2, margin: 0 });
    items.forEach((t, i) => {
      s.addText('· ' + t, { x: x + 0.35, y: 3.3 + i * 0.62, w: 3.05, h: 0.55, fontFace: 'Inter', fontSize: 15, color: TEXT, margin: 0 });
    });
  });
}

// ---------- 15. Как попробовать за 3 шага ----------
{
  const s = slide();
  kicker(s, 'Старт');
  title(s, 'Как попробовать за 3 шага');
  const steps = [
    ['1', 'Откройте бота', '@BuildMateMVP_Bot\nпо QR или по ссылке t.me/BuildMateMVP_Bot'],
    ['2', 'Нажмите «Открыть BuildMate»', 'Mini App откроется в Telegram,\nвход автоматический'],
    ['3', 'Или войдите в браузере', 'buildmate.sokol272007.workers.dev\nкод входа — /login в боте'],
  ];
  steps.forEach(([n, h, b], i) => {
    const y = 2.35 + i * 1.42;
    s.addShape('roundRect', { x: 0.55, y, w: 8.3, h: 1.2, rectRadius: 0.12, fill: { color: PANEL }, line: { color: PANEL2, width: 1.25 } });
    s.addShape('ellipse', { x: 0.9, y: y + 0.34, w: 0.52, h: 0.52, fill: { color: AMBER }, line: { type: 'none' } });
    s.addText(n, { x: 0.9, y: y + 0.39, w: 0.52, h: 0.42, fontFace: 'Inter', fontSize: 20, bold: true, color: '1A1305', align: 'center', margin: 0 });
    s.addText(h, { x: 1.65, y: y + 0.16, w: 6.9, h: 0.42, fontFace: 'Inter', fontSize: 20, bold: true, color: TEXT, margin: 0 });
    s.addText(b, { x: 1.65, y: y + 0.6, w: 6.9, h: 0.5, fontFace: 'Inter', fontSize: 14, color: MUTED, margin: 0, lineSpacingMultiple: 1.15 });
  });
  s.addShape('roundRect', { x: 9.3, y: 2.35, w: 3.48, h: 3.49, rectRadius: 0.14, fill: { color: 'FFFFFF' }, line: { type: 'none' } });
  s.addImage({ path: path.join(S, 'bot-qr.png'), x: 9.44, y: 2.5, w: 2.72, h: 2.72 });
  s.addText('QR на бота', { x: 9.3, y: 5.35, w: 3.48, h: 0.35, fontFace: 'Inter', fontSize: 13, color: MUTED, align: 'center', margin: 0 });
}

// ---------- 16. Финал ----------
{
  const s = slide();
  s.addText([{ text: 'Загляните', options: { color: TEXT } }, { text: ' в ', options: { color: TEXT } }, { text: 'BuildMate', options: { color: AMBER } }],
    { x: 0.55, y: 1.5, w: 8, h: 1.1, fontFace: 'Inter', fontSize: 48, bold: true, margin: 0 });
  s.addText('t.me/BuildMateMVP_Bot', { x: 0.55, y: 2.9, w: 7, h: 0.6, fontFace: 'Inter', fontSize: 26, bold: true, color: AMBER2, margin: 0 });
  s.addText('Mini App: buildmate.sokol272007.workers.dev', { x: 0.55, y: 3.8, w: 7, h: 1.0, fontFace: 'Inter', fontSize: 17, color: MUTED, margin: 0, lineSpacingMultiple: 1.3 });
  s.addShape('roundRect', { x: 9.0, y: 1.4, w: 3.1, h: 3.75, rectRadius: 0.14, fill: { color: 'FFFFFF' }, line: { type: 'none' } });
  s.addImage({ path: path.join(S, 'bot-qr.png'), x: 9.14, y: 1.55, w: 2.84, h: 2.84 });
  s.addText('Наведите камеру на QR', { x: 9.0, y: 5.4, w: 3.1, h: 0.4, fontFace: 'Inter', fontSize: 14, color: MUTED, align: 'center', margin: 0 });
}

await pptx.writeFile({ fileName: path.join(DIR, 'BuildMate-BUILD-FOR-BUILD.pptx') });
console.log('pptx ok, slides:', pageNum);
