import { JSDOM } from 'jsdom';

// Has to run before React and the testing library are loaded.
const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true, url: 'http://localhost' });
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'MutationObserver', 'getComputedStyle'] as const) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name as never], configurable: true, writable: true });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/** jsdom has no layout. */
export const VIEW = 200;
window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: VIEW, height: VIEW, top: 0, left: 0, right: VIEW, bottom: VIEW, x: 0, y: 0, toJSON() {} });

export const heights = new WeakMap<Element, number>();
Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: Element) { return heights.get(this) ?? 0; } });
/** Browsers give the transform as a matrix in px. */
const { getComputedStyle } = window;
window.getComputedStyle = (element: Element) => {
  const style = getComputedStyle.call(window, element);
  const [, x, y] = /translate\((.+?)%?, (.+?)%?\)/.exec(style.transform) ?? [];
  const transform = x ? `matrix(1, 0, 0, 1, ${(Number(x) * VIEW) / 100}, ${(Number(y) * VIEW) / 100})` : 'none';
  return new Proxy(style, { get: (target, key) => (key === 'transform' ? transform : Reflect.get(target, key, target)) });
};
