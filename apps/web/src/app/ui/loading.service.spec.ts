import { TestBed } from '@angular/core/testing';
import { INTRO_MS, LOADING_DELAY_MS, LoadingService } from './loading.service';

describe('LoadingService', () => {
  let loading: LoadingService;
  beforeEach(() => {
    vi.useFakeTimers();
    loading = TestBed.inject(LoadingService);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('al abrir la app se ve enseguida y completa, aunque el contenido llegue antes', () => {
    loading.intro();
    expect(loading.visible()).toBe(true);
    const end = loading.begin();
    vi.advanceTimersByTime(100);
    end();
    vi.advanceTimersByTime(INTRO_MS - 101);
    expect(loading.visible()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(loading.visible()).toBe(false);
  });

  it('si el contenido tarda más que la animación, sigue hasta que llega', () => {
    loading.intro();
    const end = loading.begin();
    vi.advanceTimersByTime(INTRO_MS + 1000);
    expect(loading.visible()).toBe(true);
    end();
    expect(loading.visible()).toBe(false);
  });

  it('las esperas siguientes solo salen después de 300 ms y se cortan al terminar', () => {
    const short = loading.begin();
    vi.advanceTimersByTime(LOADING_DELAY_MS - 1);
    short();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    expect(loading.visible()).toBe(false);

    const long = loading.begin();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    expect(loading.visible()).toBe(true);
    long();
    expect(loading.visible()).toBe(false);
  });
});
