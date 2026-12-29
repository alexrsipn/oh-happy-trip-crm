import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  type EnvironmentProviders,
  inject,
  Injectable,
  provideEnvironmentInitializer,
  type Provider,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { demoApi } from './demo-api';

/**
 * Marca que solo existe en la compilación del demo. scripts/no-demo.test.ts la busca en la
 * compilación que se publica (debe faltar) y en la del demo (debe estar).
 */
export const DEMO_BUILD_MARK = 'OHT_DEMO_BUILD';

/** «Demo · » antes de cada título, para no confundir una captura del demo con la app real. */
@Injectable()
class DemoTitle extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.title.setTitle(`Demo · ${this.buildTitle(snapshot) ?? 'Oh Happy Trip'}`);
  }
}

/** Se suma a appConfig: el mismo cliente HTTP, con el interceptor del demo. */
export function provideDemo(): (Provider | EnvironmentProviders)[] {
  return [
    provideHttpClient(withInterceptors([demoApi()])),
    { provide: TitleStrategy, useClass: DemoTitle },
    provideEnvironmentInitializer(() => {
      document.documentElement.dataset['demo'] = DEMO_BUILD_MARK;
    }),
  ];
}
