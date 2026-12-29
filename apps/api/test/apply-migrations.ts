import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Cada archivo de prueba tiene su propia base en memoria; aquí recibe la migración.
// applyD1Migrations solo aplica las que falten, así que se puede llamar en cada archivo.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
