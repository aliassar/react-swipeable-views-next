import { Children, type Key, type ReactElement, type ReactNode } from 'react';

const RESISTANCE_COEF = 0.6;

/** Close to the distance (in px) after which browsers start a native scroll. */
export const UNCERTAINTY_THRESHOLD = 3;

export function warn(condition: unknown, message: string) {
  if (process.env.NODE_ENV !== 'production' && !condition) console.error(`Warning: ${message}`);
}

/** Like %, but never negative. */
export function mod(n: number, m: number) {
  const q = n % m;
  return q < 0 ? q + m : q;
}

export function checkIndexBounds(index: number, children: ReactNode) {
  const count = Children.count(children);
  warn(index >= 0 && index <= count, `react-swipeable-view: the new index: ${index} is out of bounds: [0-${count}].`);
}

export function computeIndex(params: {
  children: ReactNode;
  startIndex: number;
  startX: number;
  pageX: number;
  viewLength: number;
  resistance: boolean | undefined;
}): { index: number; startX?: number } {
  const { children, startIndex, startX, pageX, viewLength, resistance } = params;
  const indexMax = Children.count(children) - 1;
  const index = startIndex + (startX - pageX) / viewLength;

  if (index >= 0 && index <= indexMax) return { index };
  if (resistance) {
    return {
      index:
        index < 0
          ? Math.exp(index * RESISTANCE_COEF) - 1
          : indexMax + 1 - Math.exp((indexMax - index) * RESISTANCE_COEF),
    };
  }
  // Move the starting point along, so that turning around has an effect at once.
  const bound = index < 0 ? 0 : indexMax;
  return { index: bound, startX: (bound - startIndex) * viewLength + pageX };
}

const getKeys = (children: ReactNode): (Key | null)[] => {
  const keys: (Key | null)[] = [];
  Children.forEach(children, child => {
    keys.push(child ? ((child as ReactElement).key ?? null) : 'empty');
  });
  return keys;
};

/** Whether the slide that is shown stays the same, and only its index changes. */
export function isSameSlide(children: ReactNode, index: number, nextChildren: ReactNode, nextIndex: number) {
  if (!Array.isArray(children) || !Array.isArray(nextChildren)) return false;
  const key = getKeys(children)[index];
  return key != null && key === getKeys(nextChildren)[nextIndex];
}
