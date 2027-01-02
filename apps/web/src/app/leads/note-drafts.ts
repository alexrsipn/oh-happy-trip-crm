import { effect, inject, Injectable, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';

/** Una nota a medias y la nota guardada sobre la que se empezó a escribir. */
export interface NoteDraft {
  text: string;
  base: string;
}

const PREFIX = 'oht.nota.';

/**
 * Notas sin guardar (docs/diseno.md, Edición). Es lo único de un cliente que la app guarda en el
 * dispositivo: iOS puede cerrar la app durante una llamada y la nota no debe perderse. Se borra al
 * guardarla, al descartarla, al cerrar sesión y si entra otra persona.
 */
@Injectable({ providedIn: 'root' })
export class NoteDrafts {
  private readonly auth = inject(AuthService);
  /** Lo mismo en memoria, por si el navegador no deja guardar. */
  private readonly memory = new Map<string, NoteDraft>();

  constructor() {
    // Sin sesión se conservan: pudo vencer, y al entrar la misma persona siguen ahí.
    effect(() => {
      const name = this.auth.user()?.name;
      if (name !== undefined) {
        untracked(() => {
          this.dropOthers(name);
        });
      }
    });
  }

  get(leadId: string): NoteDraft | null {
    const stored = this.read(leadId);
    if (stored) return stored.by === this.auth.user()?.name ? stored : null;
    return this.memory.get(leadId) ?? null;
  }

  set(leadId: string, draft: NoteDraft): void {
    this.memory.set(leadId, draft);
    const by = this.auth.user()?.name;
    if (by === undefined) return;
    try {
      localStorage.setItem(PREFIX + leadId, JSON.stringify({ ...draft, by }));
    } catch {
      // Sin espacio o sin permiso: queda en memoria.
    }
  }

  remove(leadId: string): void {
    this.memory.delete(leadId);
    try {
      localStorage.removeItem(PREFIX + leadId);
    } catch {
      // Nada que borrar.
    }
  }

  count(): number {
    return new Set([...this.stored(), ...this.memory.keys()]).size;
  }

  /** Al cerrar sesión. */
  clear(): void {
    for (const id of this.stored()) this.remove(id);
    this.memory.clear();
  }

  private dropOthers(name: string): void {
    for (const id of this.stored()) if (this.read(id)?.by !== name) this.remove(id);
  }

  private stored(): string[] {
    try {
      return Object.keys(localStorage)
        .filter((key) => key.startsWith(PREFIX))
        .map((key) => key.slice(PREFIX.length));
    } catch {
      return [];
    }
  }

  private read(leadId: string): (NoteDraft & { by: string }) | null {
    try {
      const value = JSON.parse(localStorage.getItem(PREFIX + leadId) ?? 'null') as Partial<
        NoteDraft & { by: string }
      > | null;
      return typeof value?.text === 'string' &&
        typeof value.base === 'string' &&
        typeof value.by === 'string'
        ? { text: value.text, base: value.base, by: value.by }
        : null;
    } catch {
      return null;
    }
  }
}
