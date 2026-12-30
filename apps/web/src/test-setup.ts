// jsdom no trae estas APIs del navegador; las pruebas solo necesitan que existan.

const noop = () => undefined;

class NoopObserver {
  observe = noop;
  unobserve = noop;
  disconnect = noop;
  takeRecords = () => [];
}

const missing = (target: object, name: string) => !(name in target);

if (missing(globalThis, 'ResizeObserver')) {
  Object.defineProperty(globalThis, 'ResizeObserver', { value: NoopObserver });
}
if (missing(globalThis, 'IntersectionObserver')) {
  Object.defineProperty(globalThis, 'IntersectionObserver', { value: NoopObserver });
}
if (missing(window, 'matchMedia')) {
  Object.defineProperty(window, 'matchMedia', {
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: () => false,
    }),
  });
}
if (missing(Element.prototype, 'scrollIntoView')) {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: noop });
}
if (missing(HTMLDialogElement.prototype, 'showModal')) {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
}
if (missing(HTMLDialogElement.prototype, 'close')) {
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
}
