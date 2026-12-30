/**
 * Проверка игры в настоящем Chrome: путь игрока, замер скорости, снимки экрана.
 * Смотрит только на подписи и роли, поэтому годится для любой отрисовки.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Browser, chromium, type Page } from 'playwright-core';
import { build, preview } from 'vite';

const HELP = `pnpm browser [параметры]
  --headed           с окном: только так скорость отрисовки настоящая
  --url адрес        проверить опубликованную игру, не собирая
  --out папка        куда сложить снимки экрана (по умолчанию временная папка системы)
  --seconds 10       длительность замера, не меньше 10
  --after 3000       замер после этого хода
  --only measure     только замер, без пути игрока и снимков`;

const { values } = parseArgs({
  options: {
    headed: { type: 'boolean', default: false },
    url: { type: 'string' },
    out: { type: 'string' },
    seconds: { type: 'string', default: '10' },
    after: { type: 'string', default: '3000' },
    only: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

const root = resolve(import.meta.dirname, '../..');
const errors: string[] = [];

/** Число из панели по его названию. */
async function read(page: Page, label: string): Promise<number> {
  const term = page.locator('dt').getByText(label, { exact: true });
  const text = await term.locator('xpath=following-sibling::dd[1]').innerText();
  return Number(text.replace(/\s/g, '').replace(',', '.'));
}

async function waitFor(what: string, check: () => Promise<boolean>, timeout = 30_000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Не дождались: ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const slider = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });
const field = (page: Page) => page.getByLabel(/^Поле\./);
const waitTick = (page: Page, tick: number, timeout?: number) =>
  waitFor(`ход ${tick}`, async () => (await read(page, 'Ход')) >= tick, timeout);

/** Номер хода после паузы. Последние снимки ещё в пути: ждём, пока число секунду не меняется. */
async function settledTick(page: Page): Promise<number> {
  let tick = await read(page, 'Ход');
  let since = Date.now();
  await waitFor('остановка мира на паузе', async () => {
    const now = await read(page, 'Ход');
    if (now !== tick) {
      tick = now;
      since = Date.now();
    }
    return Date.now() - since >= 1000;
  });
  return tick;
}

async function open(browser: Browser, url: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(url);
  return page;
}

/** Всё, что делает игрок. Снимки экрана по дороге. */
async function play(browser: Browser, url: string, out: string, width: number, height: number) {
  const page = await open(browser, url, width, height);
  const shot = async (name: string) => {
    // Панель обновляется раз в 200 мс
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(out, `${width}-${name}.png`) });
  };
  const expect = (ok: boolean, what: string) => {
    if (!ok) errors.push(`${width}×${height}: ${what}`);
  };
  /** Панель не должна прокручиваться и обрезаться. */
  const fits = async () => {
    const extra = await page.evaluate(() => {
      const panel = document.querySelector('aside');
      return panel
        ? [panel.scrollHeight - panel.clientHeight, panel.scrollWidth - panel.clientWidth]
        : [0, 0];
    });
    expect(extra[0] <= 0 && extra[1] <= 0, `панель не помещается, лишнее ${extra.join('×')} px`);
  };

  await shot('01-настройки');
  await page.getByLabel('Свет, %').fill('999');
  expect(await button(page, 'Запустить').isDisabled(), 'запуск с неверным полем не запрещён');
  await shot('02-неверное-поле');
  for (const name of ['Архипелаг', 'Тусклое солнце', 'Бурные мутации', 'Суровый мир']) {
    await button(page, name).click();
  }
  await button(page, 'Случайно').click();
  expect(await button(page, 'Запустить').isEnabled(), 'случайные настройки не проходят проверку');
  await shot('02-случайно');
  await page.getByLabel('Номер карты').fill('1');
  await button(page, 'Обычный мир').click();
  await button(page, 'Запустить').click();
  await waitTick(page, 1);
  await fits();
  await shot('03-начало');

  await button(page, 'Пауза').click();
  const paused = await settledTick(page);
  await button(page, 'Один ход').click();
  await waitTick(page, paused + 1);
  expect((await settledTick(page)) === paused + 1, 'один ход на паузе сделал не один ход');
  await page.locator('body').press('Space');
  await waitTick(page, paused + 20);
  await page.locator('body').press('Space');
  expect(
    (await button(page, 'Пауза').getAttribute('aria-pressed')) === 'true',
    'пробел не поставил паузу',
  );
  for (const name of ['10 ходов в секунду', '300 ходов в секунду', 'Максимальная скорость']) {
    await button(page, name).click();
    await page.waitForTimeout(500);
  }
  await waitTick(page, 4000, 120_000);
  await button(page, '60 ходов в секунду').click();
  await fits();
  await shot('04-питание');
  for (const [mode, name] of [
    ['Семьи', '05-семьи'],
    ['Энергия', '06-энергия'],
    ['Возраст', '07-возраст'],
    ['Питание', ''],
  ]) {
    await page.getByRole('radio', { name: mode }).check({ force: true });
    if (name) await shot(name);
  }

  const box = await field(page).boundingBox();
  if (!box) throw new Error('Поле не видно');
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(0.5, 0.5));
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -300);
  await shot('08-крупно');
  await page.mouse.down();
  await page.mouse.move(...at(0.2, 0.7), { steps: 8 });
  await page.mouse.up();
  await shot('09-сдвиг');
  await button(page, 'Вся карта').click();

  // На паузе: иначе на медленной машине мир успеет вымереть, пока море держится на краях
  await button(page, 'Пауза').click();
  await slider(page, 'Уровень моря').press('End');
  await slider(page, 'Уровень моря').press('Home');
  await slider(page, 'Уровень моря').fill('150');
  await slider(page, 'Свет, %').press('ArrowRight');
  await slider(page, 'Минералы, %').fill('150');
  await slider(page, 'Мутации, %').press('ArrowLeft');
  await button(page, '10 ходов в секунду').click();
  await shot('10-ползунки');

  await slider(page, 'Радиус метеорита').fill('40');
  await button(page, 'Пауза').click();
  await settledTick(page);
  const before = await read(page, 'Ботов');
  await button(page, 'Метеорит').click();
  await page.mouse.move(...at(0.5, 0.5));
  await shot('11-прицел');
  // Перетаскивание ударом не считается
  await page.mouse.down();
  await page.mouse.move(...at(0.55, 0.5), { steps: 4 });
  await page.mouse.up();
  expect(
    (await button(page, 'Метеорит').getAttribute('aria-pressed')) === 'true',
    'перетаскивание ударило метеоритом',
  );
  await page.keyboard.press('Escape');
  expect(
    (await button(page, 'Метеорит').getAttribute('aria-pressed')) === 'false',
    'Esc не отменил прицел',
  );
  await button(page, 'Метеорит').click();
  await page.mouse.click(...at(0.5, 0.5));
  await page.screenshot({ path: join(out, `${width}-12-удар.png`) });
  await page.waitForTimeout(900);
  const after = await read(page, 'Ботов');
  expect(after < before, `метеорит никого не убил: было ${before}, стало ${after}`);
  expect(
    (await button(page, 'Метеорит').getAttribute('aria-pressed')) === 'false',
    'прицел не выключился после удара',
  );
  await shot('13-кратер');

  await button(page, 'Эпидемия').click();
  await waitFor('больные', async () => (await read(page, 'Больных')) > 0);
  await button(page, '10 ходов в секунду').click();
  await page.waitForTimeout(2000);
  await button(page, 'Пауза').click();
  await shot('14-эпидемия');
  // Центр занят кратером, смотрим в сторону
  await page.mouse.move(...at(0.8, 0.3));
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
  await shot('15-эпидемия-крупно');
  await button(page, 'Вся карта').click();
  await page.getByRole('checkbox', { name: 'Ночь' }).uncheck();
  await shot('16-без-ночи');

  // Прицел с клавиатуры
  await button(page, 'Метеорит').press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  expect(
    (await button(page, 'Метеорит').getAttribute('aria-pressed')) === 'false',
    'Enter на поле не ударил метеоритом',
  );

  // Вымирание: без света и минералов, с метеоритами по всей карте ждать не нужно долго
  await slider(page, 'Свет, %').press('Home');
  await slider(page, 'Минералы, %').press('Home');
  await button(page, 'Максимальная скорость').click();
  await button(page, 'Заселить заново').waitFor({ timeout: 180_000 });
  await button(page, 'Пауза').click();
  expect(await button(page, 'Эпидемия').isDisabled(), 'эпидемия доступна без ботов');
  await shot('17-вымерли');
  await button(page, 'Заселить заново').click();
  await waitFor('заселение', async () => (await read(page, 'Ботов')) > 0);

  await button(page, 'Новый мир').click();
  expect((await page.getByLabel('Свет, %').inputValue()) === '100', 'настройки не сохранились');
  await page.getByLabel('Размер поля').selectOption('large');
  await button(page, 'Случайная').click();
  await button(page, 'Запустить').click();
  await waitTick(page, 30);
  await shot('18-большой');
  await page.context().close();
}

async function measure(browser: Browser, url: string, seconds: number, after: number) {
  const page = await open(browser, url, 1920, 1080);
  await button(page, 'Обычный мир').click();
  await button(page, 'Запустить').click();
  await waitTick(page, 1);
  await button(page, 'Максимальная скорость').click();
  await waitTick(page, after, 300_000);
  await page.waitForTimeout(1500);

  const card = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'неизвестно';
  });
  const load = loadavg()
    .map((value) => value.toFixed(1))
    .join(' ');
  const first = { tick: await read(page, 'Ход'), bots: await read(page, 'Ботов') };
  // Кадры считаем сами, не по панели
  const frames = page.evaluate(
    (ms) =>
      new Promise<{ fps: number; slowest: number }>((done) => {
        const times: number[] = [];
        const frame = (now: number) => {
          times.push(now);
          if (now - times[0] < ms) {
            requestAnimationFrame(frame);
            return;
          }
          const gaps = times.slice(1).map((time, i) => time - times[i]);
          done({
            fps: (gaps.length * 1000) / (now - times[0]),
            slowest: Math.max(...gaps),
          });
        };
        requestAnimationFrame(frame);
      }),
    seconds * 1000,
  );
  const started = Date.now();
  const samples: { snapshot: number; delivery: number }[] = [];
  while (Date.now() - started < seconds * 1000) {
    await page.waitForTimeout(500);
    samples.push({
      snapshot: await read(page, 'Снимок, мс'),
      delivery: await read(page, 'Доставка, мс'),
    });
  }
  const { fps, slowest } = await frames;
  const elapsed = (Date.now() - started) / 1000;
  const last = { tick: await read(page, 'Ход'), bots: await read(page, 'Ботов') };
  const mean = (name: 'snapshot' | 'delivery') =>
    samples.reduce((sum, sample) => sum + sample[name], 0) / samples.length;
  await page.context().close();

  console.log(`
Замер: поле 400×240, скорость «максимум», окно 1920×1080, ${elapsed.toFixed(0)} с
  видеокарта:        ${card}
  загрузка (1/5/15): ${load}
  ходы:              с ${first.tick} по ${last.tick}
  ботов:             от ${first.bots} до ${last.bots}
  кадров в секунду:  ${fps.toFixed(1)} (самый долгий кадр ${slowest.toFixed(0)} мс)
  ходов в секунду:   ${((last.tick - first.tick) / elapsed).toFixed(0)}
  снимок:            ${mean('snapshot').toFixed(2)} мс
  доставка:          ${mean('delivery').toFixed(2)} мс`);
}

async function main() {
  if (values.help) {
    console.log(HELP);
    return;
  }
  const out = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), 'zhivoy-mir-'));
  mkdirSync(out, { recursive: true });

  let url = values.url;
  let server: Awaited<ReturnType<typeof preview>> | null = null;
  let browser: Browser | null = null;
  try {
    if (!url) {
      await build({ root, logLevel: 'warn' });
      // Порт 4173 занят: vite сам возьмёт следующий свободный
      server = await preview({ root, logLevel: 'warn', preview: { host: '127.0.0.1' } });
      url = server.resolvedUrls?.local[0];
      if (!url) throw new Error('vite preview не назвал адрес');
    }
    browser = await chromium.launch({
      channel: 'chrome',
      headless: !values.headed,
      // Без окна WebGL считает процессор, и Chrome просит сказать это явно
      args: values.headed ? [] : ['--enable-unsafe-swiftshader'],
    });
    if (values.only !== 'measure') {
      await play(browser, url, out, 1280, 720);
      await play(browser, url, out, 1920, 1080);
      console.log(`Путь игрока пройден. Снимки экрана: ${out}`);
    }
    if (!values.headed) console.log('\nБез окна: кадры рисует процессор, скорость не настоящая.');
    const seconds = Math.max(10, Number(values.seconds) || 0);
    await measure(browser, url, seconds, Number(values.after) || 0);
  } finally {
    await browser?.close();
    await server?.close();
  }
}

try {
  await main();
} catch (error) {
  errors.push(String(error));
}
if (errors.length > 0) {
  console.error(`\nОшибки (${errors.length}):\n${[...new Set(errors)].join('\n')}`);
  process.exitCode = 1;
}
