// Capturas de prueba de docs/diseno.md, "Pantallas grandes": Hoy, Clientes y detalle a 390, 744,
// 1024, 1180 y 1440 px, más el iPad girado. Usa el modo demo (datos inventados, sin sesión) y el
// Edge o Chrome instalado en la máquina.
//
//   npm run shots -w @oht/web                         levanta el demo en :4217 y lo apaga al final
//   npm run shots -w @oht/web -- --url http://localhost:4200    usa un demo que ya corre
//   SHOTS_BROWSER=chrome npm run shots -w @oht/web    otro navegador (msedge por omisión)
//
// Guarda los PNG en apps/web/shots/ (fuera de git) y revisa lo que se puede medir. Termina con
// error si alguna revisión falla. No corre en CI.

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type Page } from 'playwright-core';

const WEB = join(import.meta.dirname, '..');
const OUT = join(WEB, 'shots');
const PORT = 4217;

const { values } = parseArgs({ options: { url: { type: 'string' } } });

/** Ancho × alto. 1180 × 820 y 820 × 1180 son el mismo iPad, girado. */
const SIZES = [
  { name: 'iphone', width: 390, height: 844 },
  { name: 'ipad-mini', width: 744, height: 1133 },
  { name: 'ipad', width: 1024, height: 768 },
  { name: 'ipad-air', width: 1180, height: 820 },
  { name: 'macbook', width: 1440, height: 900 },
] as const;

const failures: string[] = [];
function check(ok: boolean, what: string): void {
  if (!ok) failures.push(what);
}
const near = (a: number, b: number, tolerance = 2) => Math.abs(a - b) <= tolerance;

async function waitFor(url: string, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Todavía no arranca.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`El demo no respondió en ${url}`);
}

let server: ChildProcess | null = null;
const base = values.url ?? `http://localhost:${String(PORT)}`;
if (!values.url) {
  server = spawn('npx', ['ng', 'serve', '--configuration', 'demo', '--port', String(PORT)], {
    cwd: WEB,
    stdio: 'ignore',
    detached: true,
  });
}

/** Contenedores con desplazamiento horizontal que no deberían tenerlo. */
async function horizontalOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // Las filas de filtros y de pestañas se recorren de lado a propósito.
    const allowed = '.filtros, .pestanas, [role="tablist"]';
    const found: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) found.push('documento');
    for (const el of document.querySelectorAll<HTMLElement>('*')) {
      const style = getComputedStyle(el);
      if (!['auto', 'scroll'].includes(style.overflowX)) continue;
      if (el.matches(allowed) || el.closest(allowed)) continue;
      if (el.scrollWidth > el.clientWidth + 1) {
        found.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`);
      }
    }
    return found;
  });
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}
async function box(page: Page, selector: string): Promise<Box | null> {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }, selector);
}

/** Navegación: abajo con menos de 700 px; desde 700 px, al costado con 84 px. Iniciales en ella. */
async function checkNav(page: Page, label: string, width: number, height: number): Promise<void> {
  const nav = await box(page, 'oht-shell nav');
  const account = await box(page, 'oht-shell nav button.cuenta');
  if (!nav || !account) {
    check(false, `${label}: falta la navegación o el botón de cuenta en ella`);
    return;
  }
  if (width >= 700) {
    check(
      near(nav.left, 0) && near(nav.width, 84) && near(nav.height, height),
      `${label}: la barra no está al costado con 84 px`,
    );
    check(account.bottom > height - 120, `${label}: las iniciales no están al final de la barra`);
  } else {
    check(near(nav.bottom, height) && near(nav.width, width), `${label}: la barra no está abajo`);
  }
  check(
    account.width >= 44 && account.height >= 44,
    `${label}: el botón de cuenta mide menos de 44 px`,
  );
  check(
    (await box(page, 'oht-today-page .hero button')) === null,
    `${label}: queda un botón en el encabezado`,
  );
}

/**
 * Lista y detalle: desde 900 px van juntos, sin flecha de volver y con el renglón marcado; con
 * menos, el detalle va encima (desde 700 px, sin tapar la barra lateral).
 */
async function checkSplit(page: Page, label: string, width: number, height: number): Promise<void> {
  const list = await box(page, 'oht-clients-page .lista');
  const detail = await box(page, 'oht-lead-detail-page');
  const marked = await page.locator('oht-lead-row a[aria-current="true"]').count();
  const back = await page.locator('oht-lead-detail-page .barra button').isVisible();
  if (!list || !detail) {
    check(false, `${label}: falta la lista o el detalle`);
    return;
  }
  if (width >= 900) {
    const expected = Math.min(420, Math.max(320, (width - 84) * 0.36));
    check(
      near(list.width, expected, 3),
      `${label}: la lista mide ${String(Math.round(list.width))} y no ${String(Math.round(expected))}`,
    );
    check(
      near(detail.left, list.right, 1) && near(detail.right, width),
      `${label}: el detalle no está junto a la lista`,
    );
    check(marked === 1, `${label}: el cliente abierto no está marcado en la lista`);
    check(!back, `${label}: junto a la lista sobra la flecha de volver`);
  } else {
    check(back, `${label}: falta la flecha de volver`);
    const left = width >= 700 ? 84 : 0;
    check(
      near(detail.left, left) && near(detail.right, width),
      `${label}: el detalle no cubre el contenido`,
    );
    check(near(detail.height, height), `${label}: el detalle no ocupa el alto`);
  }
}

/** La hoja cabe en la pantalla o se desplaza por dentro, sin recortarse de lado. */
async function checkSheet(page: Page, label: string, height: number): Promise<void> {
  const sheet = await box(page, 'oht-whatsapp-sheet dialog[open]');
  check(
    sheet !== null && sheet.top >= 0 && sheet.bottom <= height + 1,
    `${label}: la hoja de WhatsApp se sale de la pantalla`,
  );
  check((await horizontalOverflow(page)).length === 0, `${label}: la hoja se recorre de lado`);
}

/**
 * Barra de acciones (fase 2, tarea 4): abajo del detalle, con botones de 50 px. En el teléfono la
 * acción siguiente se estira; desde 900 px va a la izquierda sin estirarse. Recorre «Ya confirmó»,
 * el aviso con «Deshacer», «Más» y la fecha de reservación.
 */
async function checkActions(
  page: Page,
  label: string,
  width: number,
  height: number,
  shot: (name: string) => Promise<unknown>,
): Promise<void> {
  const open = async (status: string) => {
    await page.goto(`${base}/clientes?estado=${status}`);
    await page.locator('oht-lead-row a').first().click();
    await page.waitForSelector('.telefono button');
    await page.waitForTimeout(500);
  };
  await open('nuevo');
  const bar = await box(page, 'oht-lead-actions .acciones');
  const detail = await box(page, 'oht-lead-detail-page');
  const main = await box(page, 'oht-lead-actions .siguiente');
  const chat = await box(page, 'oht-lead-actions .whatsapp');
  const more = await box(page, 'oht-lead-actions .mas');
  if (!bar || !detail || !main || !chat || !more) {
    check(false, `${label}: falta la barra de acciones`);
    return;
  }
  check(near(bar.bottom, height), `${label}: la barra de acciones no está abajo`);
  check(
    near(bar.left, detail.left) && near(bar.right, detail.right),
    `${label}: la barra de acciones se sale del detalle`,
  );
  check(near(main.height, 50) && near(more.width, 50), `${label}: los botones no miden 50 px`);
  check(
    width >= 900 ? main.width < 200 && chat.left - bar.left < 40 : more.right > bar.right - 20,
    `${label}: los botones de la barra no están en su lugar`,
  );
  // El ícono mide 18 px, pero responde en 44 px alrededor de su centro.
  check(
    near(chat.top, main.top) && near(chat.top, more.top) && chat.right < main.left,
    `${label}: los botones de la barra no caben en una línea, con WhatsApp primero en Nuevo`,
  );
  const copyArea = await page.locator('.telefono button').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return [
      [-21, 0],
      [21, 0],
      [0, -21],
      [0, 21],
    ].every(([dx = 0, dy = 0]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
  });
  check(copyArea, `${label}: «Copiar» responde en menos de 44 px`);

  await page.locator('oht-lead-actions .siguiente').click();
  await page.waitForSelector('oht-bottom-notices .toast');
  await page.waitForTimeout(300);
  await shot('accion-deshacer');
  const toast = await box(page, 'oht-bottom-notices .toast');
  check(
    toast !== null && toast.bottom <= bar.top && toast.bottom > bar.top - 24,
    `${label}: el aviso no flota encima de la barra de acciones`,
  );
  check(
    (await page.locator('.cabeza strong').innerText()) === 'Por cotizar',
    `${label}: «Ya confirmó» no cambió el estado`,
  );
  await page.locator('oht-bottom-notices .toast button').click();
  await page.waitForFunction(
    () => document.querySelector('.cabeza strong')?.textContent === 'Nuevo',
  );

  await page.waitForTimeout(800);
  await page.locator('oht-lead-actions .mas').click();
  await page.waitForTimeout(300);
  await shot('accion-mas');
  const sheet = await box(page, 'oht-lead-actions dialog[open]');
  check(
    sheet !== null &&
      (width >= 700
        ? near(sheet.width, 480) && near(sheet.left + sheet.right, width)
        : near(sheet.bottom, height) && sheet.width > width - 2),
    `${label}: la hoja «Más» no está en su lugar`,
  );
  await page.keyboard.press('Escape');
  check(
    await page.locator('oht-lead-detail-page h1').isVisible(),
    `${label}: Escape en la hoja cerró también el detalle`,
  );

  await open('nuevo');
  await page.locator('oht-lead-actions .accion.whatsapp').click();
  await page.waitForSelector('oht-whatsapp-sheet .burbuja');
  await page.waitForTimeout(300);
  await shot('whatsapp');
  await checkSheet(page, label, height);
  await page.locator('oht-whatsapp-sheet .editar').click();
  await page.waitForTimeout(200);
  await shot('whatsapp-editar');
  await checkSheet(page, label, height);
  await page.locator('oht-whatsapp-sheet a.whatsapp').click();
  await page.waitForFunction(
    () => document.querySelector('.cabeza strong')?.textContent === 'Contactado',
  );
  check(
    (await page.locator('oht-bottom-notices .toast').innerText()).includes('Deshacer'),
    `${label}: abrir WhatsApp desde Nuevo no ofrece Deshacer`,
  );

  // Lo que falta se resalta.
  await page.goto(`${base}/clientes?estado=nuevo`);
  await page
    .locator('oht-lead-row .resumen')
    .filter({ hasNotText: /\d (ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)/ })
    .first()
    .click();
  await page.waitForSelector('.telefono button');
  await page.waitForTimeout(500);
  await page.locator('oht-lead-actions .accion.whatsapp').click();
  await page.waitForTimeout(300);
  await shot('whatsapp-falta');
  check(
    (await page.locator('oht-whatsapp-sheet mark').count()) > 0,
    `${label}: el dato que falta no se resalta`,
  );

  // Un teléfono al que no se le puede escribir: el demo trae uno en Contactado.
  await page.goto(`${base}/clientes?estado=contactado`);
  await page.locator('oht-lead-row a').first().click();
  await page.waitForSelector('.telefono button');
  await page.waitForTimeout(500);
  await page.locator('oht-lead-actions .accion.whatsapp').click();
  await page.waitForTimeout(300);
  await shot('whatsapp-telefono');
  check(
    await page.locator('oht-whatsapp-sheet input[type=tel]').isVisible(),
    `${label}: un teléfono que no sirve no se puede corregir`,
  );

  await open('cotizacion_enviada');
  await page.locator('oht-lead-actions .siguiente').click();
  await page.waitForTimeout(300);
  await shot('accion-reservar');
  await page.locator('oht-lead-actions dialog[open] button[type=submit]').click();
  await page.waitForFunction(
    () => document.querySelector('.cabeza strong')?.textContent === 'Reservado',
  );
  await page.waitForTimeout(300);
  await shot('accion-reservado');
  check((await horizontalOverflow(page)).length === 0, `${label}: desplazamiento horizontal`);
}

/** El iPad girado: el cliente abierto vive en la dirección y no se pierde. */
async function checkRotation(page: Page): Promise<void> {
  const url = page.url();
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, '820-ipad-air-girado-detalle.png') });
  check(page.url() === url, 'iPad girado: cambió la dirección');
  check(
    await page.locator('oht-lead-detail-page h1').isVisible(),
    'iPad girado: se perdió el cliente abierto',
  );
  await checkSplit(page, 'iPad girado 820×1180', 820, 1180);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForTimeout(400);
  await checkSplit(page, 'iPad de vuelta 1180×820', 1180, 820);
}

/** Listas recientes de Hoy: Nuevo y Por cotizar, 3 renglones; en dos columnas desde 700 px. */
async function checkRecent(page: Page, label: string, width: number): Promise<void> {
  await page.waitForSelector('oht-today-page .recientes oht-lead-row');
  const titles = await page.locator('.recientes section h2').allInnerTexts();
  check(
    titles.join('|') === 'Nuevo|Por cotizar',
    `${label}: listas recientes ${titles.join(', ')}`,
  );
  const counts = await page
    .locator('.recientes section')
    .evaluateAll((sections) => sections.map((s) => s.querySelectorAll('oht-lead-row').length));
  check(counts.join('|') === '3|3', `${label}: renglones recientes ${counts.join(', ')}`);
  const first = await box(page, '.recientes section:nth-of-type(1)');
  const second = await box(page, '.recientes section:nth-of-type(2)');
  if (first && second) {
    const side = near(first.top, second.top) && second.left > first.right;
    check(
      width >= 700 ? side : second.top > first.bottom,
      `${label}: columnas de las listas recientes`,
    );
  }
}

/** Encabezado por capas: sol a la izquierda, escena a la derecha, mar y alto según el ancho. */
async function checkHero(page: Page, label: string, width: number, height: number): Promise<void> {
  const hero = await box(page, '.hero');
  const sun = await box(page, 'oht-hero-art .sol');
  const scene = await box(page, 'oht-hero-art .escena');
  const view = await box(page, 'oht-today-page .vista');
  if (!hero || !sun || !scene || !view) {
    check(false, `${label}: falta el encabezado o una capa`);
    return;
  }
  check(near(sun.left, hero.left), `${label}: el sol no está pegado a la izquierda`);
  check(near(scene.right, hero.right), `${label}: la escena no está pegada a la derecha`);
  const sea = width >= 700 ? 92 : 84;
  check(near(hero.bottom - scene.bottom, sea - 1), `${label}: la escena no se apoya en el mar`);
  check(near(scene.width / scene.height, 390 / 200, 0.02), `${label}: la escena se deformó`);
  const expected =
    width >= 700
      ? Math.min(320, Math.max(230, Math.round(height * 0.28)))
      : Math.round(view.height * 0.4);
  check(
    near(hero.height, expected),
    `${label}: el encabezado mide ${String(Math.round(hero.height))} y no ${String(expected)}`,
  );
}

async function main(): Promise<void> {
  await waitFor(base, 120_000);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env['SHOTS_BROWSER'] ?? 'msedge' });
  try {
    for (const size of SIZES) {
      const label = `${size.name} ${String(size.width)}×${String(size.height)}`;
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 2,
        timezoneId: 'America/Mexico_City',
        // Sin avión ni transiciones a medio camino: la captura sale igual cada vez.
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      const shot = (name: string) =>
        page.screenshot({ path: join(OUT, `${String(size.width)}-${size.name}-${name}.png`) });

      // Hoy, arriba y desplazado.
      await page.goto(`${base}/`);
      await page.waitForSelector('oht-today-page .ficha strong:not(:empty)');
      await page.waitForTimeout(300);
      await shot('hoy');
      await checkHero(page, `${label} Hoy`, size.width, size.height);
      await checkNav(page, `${label} Hoy`, size.width, size.height);
      await checkRecent(page, `${label} Hoy`, size.width);
      check(
        (await horizontalOverflow(page)).length === 0,
        `${label} Hoy: desplazamiento horizontal`,
      );
      await page.evaluate(() => {
        document.querySelector('oht-today-page .vista')?.scrollTo(0, 400);
      });
      await page.waitForTimeout(200);
      await shot('hoy-desplazado');

      // Clientes y un detalle, abierto desde la lista.
      await page.goto(`${base}/clientes`);
      await page.waitForSelector('oht-lead-row');
      await shot('clientes');
      if (size.width >= 900) {
        check(
          (await page.locator('.elige').count()) === 1,
          `${label} Clientes: sin cliente, falta la invitación a elegir`,
        );
      }
      check(
        (await horizontalOverflow(page)).length === 0,
        `${label} Clientes: desplazamiento horizontal`,
      );
      await page.locator('oht-lead-row a').first().click();
      await page.waitForSelector('oht-lead-detail-page');
      await page.waitForTimeout(500);
      await shot('detalle');
      check(
        (await horizontalOverflow(page)).length === 0,
        `${label} detalle: desplazamiento horizontal`,
      );
      await checkSplit(page, `${label} detalle`, size.width, size.height);
      // Recargar con el cliente en la dirección: Clientes y el detalle se crean juntos.
      await page.reload();
      await page.waitForSelector('oht-lead-detail-page h1');
      await page.waitForTimeout(500);
      await checkSplit(page, `${label} detalle al recargar`, size.width, size.height);

      if (size.name === 'ipad-air') await checkRotation(page);

      await checkActions(page, `${label} acciones`, size.width, size.height, shot);

      // Plantillas de WhatsApp: se abren desde la cuenta.
      await page.goto(`${base}/`);
      await page.locator('oht-account-sheet .cuenta').click();
      await page.getByRole('link', { name: 'Plantillas de WhatsApp' }).click();
      await page.waitForSelector('oht-template-editor');
      await page.waitForTimeout(300);
      await shot('plantillas');
      check(
        (await horizontalOverflow(page)).length === 0,
        `${label} Plantillas: desplazamiento horizontal`,
      );

      // Campos (solo admin; el demo entra como admin).
      await page.goto(`${base}/campos`);
      await page.waitForSelector('oht-fields-page select');
      await shot('campos');
      check(
        (await horizontalOverflow(page)).length === 0,
        `${label} Campos: desplazamiento horizontal`,
      );
      const control = await page
        .locator('oht-fields-page select')
        .first()
        .evaluate((el) => ({
          font: parseFloat(getComputedStyle(el).fontSize),
          height: el.getBoundingClientRect().height,
        }));
      check(
        control.font >= 16 && control.height >= 44,
        `${label} Campos: selector de ${String(control.font)} px y ${String(control.height)} px de alto`,
      );
      await page.locator('oht-fields-page select').first().selectOption('phone');
      await page.waitForFunction(() =>
        document.querySelector('oht-fields-page [role=status]')?.textContent?.startsWith('Listo'),
      );
      // Los avisos se vuelven a pedir al terminar.
      const closed = await page
        .waitForFunction(
          () => document.querySelectorAll('oht-fields-page .avisos li').length === 1,
          undefined,
          { timeout: 3000 },
        )
        .then(() => true)
        .catch(() => false);
      check(closed, `${label} Campos: el aviso del teléfono se cierra al asignar`);
      await shot('campos-completado');

      // Nombre propio: se escribe debajo del selector, con los nombres ya usados como píldoras.
      const visa = page.locator('oht-fields-page .pregunta').filter({ hasText: 'visa' });
      await visa.locator('select').selectOption(':escribir');
      await page.waitForSelector('oht-name-editor .sugerencias button');
      await visa.scrollIntoViewIfNeeded();
      await shot('campos-nombre');
      check(
        (await horizontalOverflow(page)).length === 0,
        `${label} Campos: el nombre propio se recorre de lado`,
      );
      const small = await page
        .locator('oht-name-editor input, oht-name-editor button')
        .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 44).length);
      check(small === 0, `${label} Campos: un control del nombre propio mide menos de 44 px`);
      await page.keyboard.type('Edades');
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        () =>
          !document.querySelector('oht-name-editor') && document.activeElement?.matches('select'),
      );
      check(
        (await visa.locator('select option:checked').innerText()).trim() === 'Edades',
        `${label} Campos: el nombre no quedó elegido`,
      );
      // En Respuestas, las dos preguntas con el mismo nombre van juntas. Sin recargar, para que el
      // demo conserve el nombre.
      await page.locator('oht-shell nav a[href*="clientes"]').first().click();
      await page.locator('oht-lead-row a').first().click();
      await page.waitForSelector('.telefono button');
      await page.waitForTimeout(500);
      await page.locator('#pestana-respuestas').click();
      await shot('respuestas-nombre');
      const first = page.locator('#panel-respuestas dl > div').first();
      check(
        (await first.locator('dt').innerText()) === 'Edades' &&
          (await first.locator('dd').count()) === 2,
        `${label} Respuestas: las del mismo nombre no van juntas`,
      );

      check(errors.length === 0, `${label}: errores en consola: ${errors.join(' | ')}`);
      await context.close();
      console.log(`✓ ${label}`);
    }
  } finally {
    await browser.close();
  }
}

try {
  await main();
} finally {
  if (server?.pid) process.kill(-server.pid);
}

console.log(`\nCapturas en ${OUT}`);
if (failures.length) {
  console.error(`\n${String(failures.length)} revisiones fallaron:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('Todas las revisiones pasaron.');
