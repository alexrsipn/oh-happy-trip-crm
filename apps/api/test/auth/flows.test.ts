// Casos de seguridad del acceso. Todas las personas y códigos son inventados.

import { sha256Hex } from '@oht/shared';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildInvite } from '../../scripts/invite-sql';
import { deleteExpiredAuthRows } from '../../src/auth/cleanup';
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

let logs: string[] = [];
beforeEach(async () => {
  await resetAuthTables();
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const count = async (sql: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${sql}`).first<{ n: number }>())?.n ?? 0;

interface VerifyBody {
  user: { name: string; role: string };
  recoveryCodes?: string[];
}

describe('invitaciones', () => {
  it('sirven una sola vez', async () => {
    const code = await invite();
    expect((await registerWith(code)).verifyRes?.status).toBe(200);

    const again = await registerWith(code);
    expect(again.optionsRes.status).toBe(400);
    expect(await again.optionsRes.json()).toEqual({ error: 'invalid_code' });
  });

  it('dos registros en paralelo con el mismo código: solo uno queda', async () => {
    const code = await invite();
    const [a, b] = [new SoftwareAuthenticator(), new SoftwareAuthenticator()];
    const optionsA = await (
      await api('/api/auth/invite/options', { body: { code } })
    ).json<{
      challengeId: string;
      options: Parameters<SoftwareAuthenticator['register']>[0];
    }>();
    const optionsB = await (
      await api('/api/auth/invite/options', { body: { code } })
    ).json<typeof optionsA>();

    const first = await api('/api/auth/invite/verify', {
      body: {
        code,
        challengeId: optionsA.challengeId,
        response: await a.register(optionsA.options),
      },
    });
    const second = await api('/api/auth/invite/verify', {
      body: {
        code,
        challengeId: optionsB.challengeId,
        response: await b.register(optionsB.options),
      },
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(400);
    expect(sessionCookie(second)).toBeNull();
    expect(await count('passkeys')).toBe(1);
    expect(await count('sessions')).toBe(1);
    expect(await count("access_codes WHERE kind = 'recovery'")).toBe(8);
  });

  it('vencen a las 72 horas', async () => {
    const code = await invite(OWNER, new Date(Date.now() - 73 * 60 * 60 * 1000));
    const { optionsRes } = await registerWith(code);
    expect(optionsRes.status).toBe(400);
  });

  it('se escriben sin importar mayúsculas, espacios o guiones', async () => {
    const code = await invite();
    const typed = ` ${code.toLowerCase().replaceAll('-', ' ')} `;
    expect((await registerWith(typed)).verifyRes?.status).toBe(200);
  });

  it('un código con otra forma ni siquiera llega a la base', async () => {
    for (const code of ['', 'abc', 'IIIII-IIIII-IIIII-IIIII', 42, null]) {
      const res = await api('/api/auth/invite/options', { body: { code } });
      expect(res.status).toBe(400);
    }
  });

  it('una invitación no sirve como código de recuperación', async () => {
    const code = await invite();
    const { optionsRes } = await registerWith(code, undefined, 'recovery');
    expect(optionsRes.status).toBe(400);
  });

  it('otra invitación para el mismo correo registra otro dispositivo, sin cambiar el rol ni dar códigos nuevos', async () => {
    const phone = new SoftwareAuthenticator();
    await registerWith(await invite(), phone);

    const secondCode = await invite({ ...OWNER, role: 'admin', name: 'Otro Nombre' });
    const options = await (
      await api('/api/auth/invite/options', { body: { code: secondCode } })
    ).json<{
      options: { excludeCredentials: { id: string }[] };
    }>();
    expect(options.options.excludeCredentials.map((c) => c.id)).toEqual([phone.id]);

    const laptop = new SoftwareAuthenticator();
    const { verifyRes } = await registerWith(secondCode, laptop);
    const body = await verifyRes?.json<VerifyBody>();
    expect(body?.user).toEqual({ name: OWNER.name, role: 'owner' });
    expect(body?.recoveryCodes).toBeUndefined();

    expect((await login(phone)).res.status).toBe(200);
    expect((await login(laptop)).res.status).toBe(200);
  });

  it('el SQL del script escapa comillas y no invita a un usuario desactivado', async () => {
    const tricky = {
      name: "O'Hara'); DROP TABLE users; --",
      email: 'x@example.com',
      role: 'admin' as const,
    };
    await registerWith(await invite(tricky));
    const row = await env.DB.prepare('SELECT name FROM users WHERE email = ?')
      .bind(tricky.email)
      .first();
    expect(row).toEqual({ name: tricky.name });

    await env.DB.prepare("UPDATE users SET disabled_at = '2026-12-29T00:00:00.000Z'").run();
    const created = await buildInvite(tricky);
    const results = await env.DB.batch(created.sql.split('\n').map((s) => env.DB.prepare(s)));
    expect(results.at(-1)?.results).toEqual([expect.objectContaining({ disabled: 1, invites: 0 })]);
  });
});

describe('códigos de recuperación', () => {
  async function setup() {
    const { verifyRes } = await registerWith(await invite());
    const { recoveryCodes = [] } = (await verifyRes?.json<VerifyBody>()) ?? {};
    return recoveryCodes;
  }

  it('registran la llave del teléfono nuevo y se gastan', async () => {
    const [code = ''] = await setup();
    const newPhone = new SoftwareAuthenticator();

    const { verifyRes } = await registerWith(code, newPhone, 'recovery');
    expect(verifyRes?.status).toBe(200);
    expect((await verifyRes?.json<VerifyBody>())?.recoveryCodes).toBeUndefined();
    expect((await login(newPhone)).res.status).toBe(200);

    expect((await registerWith(code, undefined, 'recovery')).optionsRes.status).toBe(400);
    expect(await count("access_codes WHERE kind = 'recovery' AND used_at IS NULL")).toBe(7);
  });

  it('al gastar el último se entregan ocho nuevos', async () => {
    const codes = await setup();
    let last: VerifyBody | undefined;
    for (const code of codes) {
      const { verifyRes } = await registerWith(code, undefined, 'recovery');
      last = await verifyRes?.json<VerifyBody>();
    }
    expect(last?.recoveryCodes).toHaveLength(8);
    expect(last?.recoveryCodes).not.toContain(codes[0]);
  });

  it('no sirven como invitación', async () => {
    const [code = ''] = await setup();
    expect((await registerWith(code)).optionsRes.status).toBe(400);
  });

  it('cierran las sesiones de los otros teléfonos; otra invitación no cierra nada', async () => {
    const me = async (cookie: string | null) =>
      (await api('/api/auth/me', { method: 'GET', cookie })).status;
    const first = await registerWith(await invite());
    const { recoveryCodes: [code = ''] = [] } = (await first.verifyRes?.json<VerifyBody>()) ?? {};
    const lostPhone = first.verifyRes ? sessionCookie(first.verifyRes) : null;
    const laptop = (await registerWith(await invite())).verifyRes;
    const laptopCookie = laptop ? sessionCookie(laptop) : null;
    const other = (await registerWith(await invite(ADMIN))).verifyRes;
    const otherPerson = other ? sessionCookie(other) : null;
    // La invitación del segundo equipo no cerró la sesión del primero.
    expect(await me(lostPhone)).toBe(200);
    expect(await me(laptopCookie)).toBe(200);

    const recovered = (await registerWith(code, new SoftwareAuthenticator(), 'recovery')).verifyRes;
    expect(recovered?.status).toBe(200);
    expect(await me(recovered ? sessionCookie(recovered) : null)).toBe(200);
    expect(await me(lostPhone)).toBe(401);
    expect(await me(laptopCookie)).toBe(401);
    // Las sesiones de otra persona no se tocan.
    expect(await me(otherPerson)).toBe(200);
    expect(logs.some((l) => l.includes('"sessionsClosed":2'))).toBe(true);
  });

  it('si el código ya se gastó, no cierran ninguna sesión', async () => {
    const first = await registerWith(await invite());
    const { recoveryCodes: [code = ''] = [] } = (await first.verifyRes?.json<VerifyBody>()) ?? {};
    const cookie = first.verifyRes ? sessionCookie(first.verifyRes) : null;
    const optionsRes = await api('/api/auth/recovery/options', { body: { code } });
    const { challengeId, options } = await optionsRes.json<{
      challengeId: string;
      options: Parameters<SoftwareAuthenticator['register']>[0];
    }>();
    const response = await new SoftwareAuthenticator().register(options);
    // Otro proceso gasta el código entre las opciones y la verificación.
    await env.DB.prepare("UPDATE access_codes SET used_at = '2026-12-29T00:00:00.000Z'").run();
    const res = await api('/api/auth/recovery/verify', { body: { code, challengeId, response } });
    expect(res.status).toBe(400);
    expect((await api('/api/auth/me', { method: 'GET', cookie })).status).toBe(200);
  });
});

describe('retos', () => {
  it('no se pueden reutilizar', async () => {
    const authenticator = new SoftwareAuthenticator();
    await registerWith(await invite(), authenticator);
    const { challengeId, response } = await login(authenticator);

    const replay = await api('/api/auth/login/verify', { body: { challengeId, response } });
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: 'invalid_challenge' });
  });

  it('vencen a los cinco minutos', async () => {
    const authenticator = new SoftwareAuthenticator();
    await registerWith(await invite(), authenticator);
    const optionsRes = await api('/api/auth/login/options');
    const { challengeId, options } = await optionsRes.json<{
      challengeId: string;
      options: { challenge: string };
    }>();
    await env.DB.prepare(
      "UPDATE auth_challenges SET expires_at = '2000-01-01T00:00:00.000Z'",
    ).run();

    const response = await authenticator.authenticate(options);
    const res = await api('/api/auth/login/verify', { body: { challengeId, response } });
    expect(res.status).toBe(400);
  });
});

describe('entrada rechazada', () => {
  async function registered() {
    const authenticator = new SoftwareAuthenticator();
    await registerWith(await invite(), authenticator);
    return authenticator;
  }

  it('si la llave firmó para otro sitio', async () => {
    const res = (await login(await registered(), { origin: 'https://otro-sitio.example' })).res;
    expect(res.status).toBe(401);
    expect(sessionCookie(res)).toBeNull();
  });

  it('si la firma no corresponde', async () => {
    const authenticator = await registered();
    const optionsRes = await api('/api/auth/login/options');
    const { challengeId, options } = await optionsRes.json<{
      challengeId: string;
      options: { challenge: string };
    }>();
    const response = await authenticator.authenticate(options);
    response.response.signature = response.response.signature.replace(/^.{4}/, 'AAAA');
    const res = await api('/api/auth/login/verify', { body: { challengeId, response } });
    expect(res.status).toBe(401);
  });

  it('si la llave dice ser de otra persona', async () => {
    const res = (await login(await registered(), { userHandle: 'b3RybyB1c3Vhcmlv' })).res;
    expect(res.status).toBe(401);
  });

  it('si la llave no existe', async () => {
    const stranger = await registered();
    await env.DB.prepare('DELETE FROM passkeys').run();
    expect((await login(stranger)).res.status).toBe(401);
  });

  it('si el teléfono no verificó a la persona (Face ID o código)', async () => {
    const code = await invite();
    const { verifyRes } = await registerWith(
      code,
      new SoftwareAuthenticator('http://localhost', false),
    );
    expect(verifyRes?.status).toBe(401);
    expect(await count('passkeys')).toBe(0);
  });

  it('si el contador de la llave retrocede (llave clonada)', async () => {
    const authenticator = await registered();
    authenticator.counter = 10;
    expect((await login(authenticator)).res.status).toBe(200);
    authenticator.counter = 3;
    expect((await login(authenticator)).res.status).toBe(401);
  });
});

describe('Origin en cada escritura', () => {
  it('sin Origin o con otro origen responde 403, aun en rutas públicas', async () => {
    for (const origin of [null, 'https://otro-sitio.example', 'http://localhost:9999']) {
      const res = await api('/api/auth/login/options', { origin });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'forbidden_origin' });
    }
    expect(await count('auth_challenges')).toBe(0);
  });

  it('cerrar sesión desde otro origen no cierra nada', async () => {
    const { verifyRes } = await registerWith(await invite());
    const cookie = sessionCookie(verifyRes ?? new Response());
    const res = await api('/api/auth/logout', { cookie, origin: 'https://otro-sitio.example' });
    expect(res.status).toBe(403);
    expect(await count('sessions')).toBe(1);
  });

  it('las lecturas no lo exigen', async () => {
    const res = await api('/api/health', { method: 'GET', origin: null });
    expect(res.status).toBe(200);
  });
});

describe('límite de intentos', () => {
  it('a partir del intento 11 en un minuto desde la misma IP responde 429', async () => {
    const headers = { 'cf-connecting-ip': '203.0.113.7' };
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push(
        (await api('/api/auth/invite/options', { body: { code: 'x' }, headers })).status,
      );
    }
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);

    // Otra IP no se ve afectada.
    const other = await api('/api/auth/invite/options', {
      body: { code: 'x' },
      headers: { 'cf-connecting-ip': '203.0.113.8' },
    });
    expect(other.status).toBe(400);
  });
});

describe('sesiones', () => {
  async function sessionExpiringIn(days: number): Promise<string> {
    await env.DB.prepare(
      "INSERT INTO users (id, name, email, role, created_at) VALUES ('usr_prueba', 'Prueba', 'p@example.com', 'owner', '2026-01-01T00:00:00.000Z')",
    ).run();
    const token = 'A'.repeat(43);
    await env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, 'usr_prueba', '2026-01-01T00:00:00.000Z', ?)",
    )
      .bind(await sha256Hex(token), new Date(Date.now() + days * 86400_000).toISOString())
      .run();
    return token;
  }

  it('se renueva a 30 días si le quedan menos de 15', async () => {
    const cookie = await sessionExpiringIn(10);
    const res = await api('/api/auth/me', { method: 'GET', cookie });
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toBe(cookie);
    const row = await env.DB.prepare('SELECT expires_at FROM sessions').first<{
      expires_at: string;
    }>();
    expect(Date.parse(row?.expires_at ?? '') - Date.now()).toBeGreaterThan(29 * 86400_000);
  });

  it('no se toca si le quedan más de 15 días', async () => {
    const cookie = await sessionExpiringIn(20);
    const res = await api('/api/auth/me', { method: 'GET', cookie });
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toBeNull();
  });

  it('vencida no sirve, y el cron la borra junto con los retos vencidos', async () => {
    const cookie = await sessionExpiringIn(-1);
    expect((await api('/api/auth/me', { method: 'GET', cookie })).status).toBe(401);
    await api('/api/auth/login/options');
    await env.DB.prepare(
      "UPDATE auth_challenges SET expires_at = '2000-01-01T00:00:00.000Z'",
    ).run();

    await deleteExpiredAuthRows(env.DB);

    expect(await count('sessions')).toBe(0);
    expect(await count('auth_challenges')).toBe(0);
  });
});

describe('peticiones mal formadas', () => {
  it('JSON inválido responde 400 y un cuerpo enorme 413', async () => {
    const bad = await api('/api/auth/login/verify', {
      body: undefined,
      headers: { 'content-type': 'application/json' },
    });
    expect(bad.status).toBe(400);
    const huge = await api('/api/auth/login/verify', { body: { response: 'x'.repeat(40_000) } });
    expect(huge.status).toBe(413);
  });
});

describe('logs', () => {
  it('solo llevan ids: ni nombres, ni correos, ni códigos, ni tokens', async () => {
    const authenticator = new SoftwareAuthenticator();
    const code = await invite(ADMIN);
    const { verifyRes } = await registerWith(code, authenticator);
    const token = sessionCookie(verifyRes ?? new Response()) ?? '';
    const { recoveryCodes = [] } = (await verifyRes?.json<VerifyBody>()) ?? {};
    await login(authenticator);
    await registerWith(code);
    await api('/api/auth/logout', { cookie: token });

    expect(logs.length).toBeGreaterThan(3);
    const secrets = [
      ADMIN.name,
      ADMIN.email,
      token,
      ...[code, ...recoveryCodes].flatMap((c) => [c, c.replaceAll('-', '')]),
    ];
    for (const line of logs) for (const secret of secrets) expect(line).not.toContain(secret);
  });
});
