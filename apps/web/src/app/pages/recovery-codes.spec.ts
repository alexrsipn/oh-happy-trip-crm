import { TestBed } from '@angular/core/testing';
import { RecoveryCodes } from './recovery-codes';

// Códigos inventados para la prueba.
const CODES = ['AAAA-BBBB-CCCC', 'DDDD-EEEE-FFFF'];

describe('códigos de recuperación', () => {
  // jsdom no trae portapapeles: se pone uno de prueba y se quita al terminar.
  function clipboard(writeText: () => Promise<void>): void {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  async function render() {
    const fixture = TestBed.createComponent(RecoveryCodes);
    fixture.componentRef.setInput('codes', CODES);
    await fixture.whenStable();
    return fixture;
  }

  function button(root: HTMLElement, text: string): HTMLButtonElement {
    const found = [...root.querySelectorAll('button')].find((b) => b.textContent.includes(text));
    if (!found) throw new Error(`No se encontró el botón ${text}`);
    return found;
  }

  it('copia todos los códigos, uno por renglón, y lo confirma', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    clipboard(writeText);
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;

    button(root, 'Copiar todos').click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledWith('AAAA-BBBB-CCCC\nDDDD-EEEE-FFFF');
    expect(root.querySelector('[role=status]')?.textContent).toContain('Copiados');
  });

  it('sin copiarlos, «Ya los guardé» pregunta antes de cerrar; copiados, cierra de una vez', async () => {
    clipboard(() => Promise.resolve());
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    let closed = 0;
    fixture.componentInstance.done.subscribe(() => (closed += 1));

    button(root, 'Ya los guardé').click();
    await fixture.whenStable();
    expect(closed).toBe(0);
    expect(root.querySelector('[role=status]')?.textContent).toContain('¿Ya los guardaste?');
    button(root, 'Sí, ya los guardé').click();
    expect(closed).toBe(1);

    const again = await render();
    const root2 = again.nativeElement as HTMLElement;
    let closed2 = 0;
    again.componentInstance.done.subscribe(() => (closed2 += 1));
    button(root2, 'Copiar todos').click();
    await again.whenStable();
    button(root2, 'Ya los guardé').click();
    expect(closed2).toBe(1);
  });

  it('si no se puede copiar, dice cómo hacerlo a mano', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('denegado')));
    clipboard(writeText);
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;

    button(root, 'Copiar todos').click();
    await fixture.whenStable();

    expect(root.querySelector('[role=status]')?.textContent).toContain('Mantén presionado');
  });
});
