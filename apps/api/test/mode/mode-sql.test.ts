// `npm run mode`: el SQL de scripts/mode-sql.ts sobre la base de pruebas, como lo correría
// wrangler.

import { env } from 'cloudflare:workers';
import { WORK_MODES } from '@oht/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { isMode, MODES, READ_MODE_SQL, setModeSql, type Mode } from '../../scripts/mode-sql';
import { readWorkMode } from '../../src/mode/work-mode';
import { setMode } from './helpers';

const T1 = '2026-12-31T10:00:00.000Z';
const T2 = '2027-01-02T10:00:00.000Z';

async function run(sql: string) {
  const results = await env.DB.batch(
    sql
      .split('\n')
      .filter(Boolean)
      .map((s) => env.DB.prepare(s)),
  );
  return results.at(-1)?.results[0] as { work_mode: string; work_mode_changed_at: string };
}

beforeEach(() => setMode('hoja'));

describe('npm run mode', () => {
  it('los modos coinciden con @oht/shared', () => {
    expect([...MODES]).toEqual([...WORK_MODES]);
  });

  it('lee el modo sin cambiarlo', async () => {
    expect((await run(READ_MODE_SQL)).work_mode).toBe('hoja');
  });

  it('cambia el modo, lo devuelve y la API lo lee', async () => {
    const row = await run(setModeSql('app', T1));
    expect(row).toEqual({ work_mode: 'app', work_mode_changed_at: T1 });
    expect(await readWorkMode(env.DB)).toBe('app');
    expect(await run(setModeSql('hoja', T2))).toEqual({
      work_mode: 'hoja',
      work_mode_changed_at: T2,
    });
  });

  it('repetirlo no cambia la fecha', async () => {
    await run(setModeSql('app', T1));
    expect((await run(setModeSql('app', T2))).work_mode_changed_at).toBe(T1);
  });

  it('rechaza un modo o un instante que no son válidos', () => {
    expect(isMode('production')).toBe(false);
    expect(() => setModeSql("app'; DROP TABLE leads; --" as Mode, T1)).toThrow();
    expect(() => setModeSql('app', "2026'")).toThrow();
  });

  it('la base no acepta otro valor', async () => {
    await expect(
      env.DB.prepare("UPDATE app_settings SET work_mode = 'otro'").run(),
    ).rejects.toThrow();
  });
});
