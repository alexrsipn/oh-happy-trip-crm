// `npm run revoke`: el SQL de scripts/revoke-sql.ts sobre la base de pruebas, como lo correría
// wrangler. Personas, llaves y códigos inventados.

import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  listStatements,
  revokeStatements,
  validateRevoke,
  type RevokeInput,
  type Statement,
} from '../../scripts/revoke-sql';
import { SoftwareAuthenticator } from './authenticator';
import {
  ADMIN,
  api,
  invite,
  login,
  OWNER,
  registerWith,
  resetAuthTables,
  sessionCookie,
} from './helpers';

beforeEach(resetAuthTables);

const NONE: Omit<RevokeInput, 'email'> = {
  passkeys: [],
  allPasskeys: false,
  codes: false,
  disable: false,
};

async function run(statements: Statement[]) {
  return env.DB.batch(statements.map((s) => env.DB.prepare(s.sql)));
}

const me = async (cookie: string | null) =>
  (await api('/api/auth/me', { method: 'GET', cookie })).status;

/** Andy con dos teléfonos (una sesión en cada uno) y Alex con el suyo. */
async function setup() {
  const lost = new SoftwareAuthenticator();
  const kept = new SoftwareAuthenticator();
  const lostRes = (await registerWith(await invite(OWNER), lost)).verifyRes;
  const keptRes = (await registerWith(await invite(OWNER), kept)).verifyRes;
  const adminRes = (await registerWith(await invite(ADMIN))).verifyRes;
  return {
    lost,
    kept,
    lostCookie: lostRes ? sessionCookie(lostRes) : null,
    keptCookie: keptRes ? sessionCookie(keptRes) : null,
    adminCookie: adminRes ? sessionCookie(adminRes) : null,
  };
}

describe('npm run revoke', () => {
  it('--list muestra las llaves de la persona y no cambia nada', async () => {
    const { lost, kept, lostCookie } = await setup();
    const [keys, summary] = await run(listStatements(OWNER.email.toUpperCase()));
    expect(keys?.results.map((k) => (k as { credential_id: string }).credential_id).sort()).toEqual(
      [lost.id, kept.id].sort(),
    );
    expect(summary?.results[0]).toMatchObject({ passkeys: 2, sessions: 2, codes: 8, disabled: 0 });
    expect(await me(lostCookie)).toBe(200);
  });

  it('borra la llave del teléfono perdido y cierra todas las sesiones de esa persona, nada más', async () => {
    const { lost, kept, lostCookie, keptCookie, adminCookie } = await setup();
    const results = await run(
      revokeStatements({ ...NONE, email: OWNER.email, passkeys: [lost.id] }),
    );
    expect(results.at(-1)?.results[0]).toMatchObject({ passkeys: 1, sessions: 0, codes: 8 });

    expect(await me(lostCookie)).toBe(401);
    expect(await me(keptCookie)).toBe(401);
    expect((await login(lost)).res.status).toBe(401);
    // El teléfono que conserva vuelve a entrar con su llave; Alex ni se entera.
    expect((await login(kept)).res.status).toBe(200);
    expect(await me(adminCookie)).toBe(200);
  });

  it('una llave de otra persona no se borra aunque se nombre', async () => {
    await setup();
    const adminKey = await env.DB.prepare(
      "SELECT credential_id FROM passkeys p JOIN users u ON u.id = p.user_id WHERE u.role = 'admin'",
    ).first<{ credential_id: string }>();
    const results = await run(
      revokeStatements({ ...NONE, email: OWNER.email, passkeys: [adminKey?.credential_id ?? ''] }),
    );
    expect(results[0]?.meta.changes).toBe(0);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM passkeys').first()).toEqual({ n: 3 });
  });

  it('--all-passkeys --codes deja a la persona solo con una invitación nueva por delante', async () => {
    const { lost, kept } = await setup();
    const codes = await invite(OWNER);
    const results = await run(
      revokeStatements({ ...NONE, email: OWNER.email, allPasskeys: true, codes: true }),
    );
    expect(results.at(-1)?.results[0]).toMatchObject({ passkeys: 0, sessions: 0, codes: 0 });
    expect((await login(lost)).res.status).toBe(401);
    expect((await login(kept)).res.status).toBe(401);
    expect((await registerWith(codes)).optionsRes.status).toBe(400);
    // Con una invitación nueva registra su llave y recibe ocho códigos nuevos.
    const fresh = (await registerWith(await invite(OWNER))).verifyRes;
    expect((await fresh?.json<{ recoveryCodes?: string[] }>())?.recoveryCodes).toHaveLength(8);
  });

  it('--disable la deja fuera: ni sesión, ni llave, ni invitación', async () => {
    const { kept, keptCookie } = await setup();
    const now = new Date('2026-12-29T12:00:00.000Z');
    const results = await run(
      revokeStatements({ ...NONE, email: OWNER.email, disable: true }, now),
    );
    expect(results.at(-1)?.results[0]).toMatchObject({ disabled: 1 });
    expect(await me(keptCookie)).toBe(401);
    expect((await login(kept)).res.status).toBe(401);

    // Repetirlo no cambia la fecha.
    await run(revokeStatements({ ...NONE, email: OWNER.email, disable: true }));
    const row = await env.DB.prepare('SELECT disabled_at FROM users WHERE email = ?')
      .bind(OWNER.email)
      .first();
    expect(row).toEqual({ disabled_at: now.toISOString() });
  });

  it('un correo que no existe no cambia nada y no devuelve resumen', async () => {
    const { lostCookie } = await setup();
    const results = await run(revokeStatements({ ...NONE, email: 'nadie@example.com' }));
    expect(results.at(-1)?.results).toEqual([]);
    expect(await me(lostCookie)).toBe(200);
  });

  it('valida el correo y los ids, y escapa las comillas', async () => {
    expect(validateRevoke({ ...NONE, email: 'no-es-correo' })).toHaveLength(1);
    expect(
      validateRevoke({ ...NONE, email: OWNER.email, passkeys: ["x' OR 1=1 --"] }),
    ).toHaveLength(1);
    expect(
      validateRevoke({ ...NONE, email: OWNER.email, passkeys: ['abc'], allPasskeys: true }),
    ).toHaveLength(1);
    expect(validateRevoke({ ...NONE, email: OWNER.email, passkeys: ['abc_-1'] })).toEqual([]);

    const { lostCookie } = await setup();
    // Aunque la validación lo rechaza, el SQL tampoco se rompe con una comilla.
    await run(revokeStatements({ ...NONE, email: "x'@example.com" }));
    expect(await me(lostCookie)).toBe(200);
  });
});
