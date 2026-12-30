import { heights, VIEW } from './setup.js';
import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import * as React from 'react';
import { renderToString } from 'react-dom/server';
import SwipeableViews, { autoPlay, bindKeyboard, virtualize, type SwipeableViewsProps } from 'react-swipeable-views-next';

let errors: unknown[][] = [];
const originalError = console.error;
console.error = (...args: unknown[]) => errors.push(args);
afterEach(() => {
  cleanup();
  const seen = errors.filter(([message]) => !String(message).includes('ExperimentalWarning'));
  errors = [];
  assert.deepEqual(seen, [], 'nothing is logged');
});
process.on('exit', () => { console.error = originalError; });

const slides = ['one', 'two', 'three'].map(text => <div key={text}>{text}</div>);
const wait = (ms = 5) => act(() => new Promise<void>(resolve => setTimeout(resolve, ms)));

type Point = [x: number, y: number];
function touch(root: Element, type: string, point?: Point, target: Element = root) {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { touches: point ? [{ pageX: point[0], pageY: point[1] }] : [] });
  act(() => { target.dispatchEvent(event); });
  return event;
}
/** Slow at the end, so that the distance decides and not the speed. */
function swipe(root: Element, from: Point, to: Point, end = 'touchend') {
  touch(root, 'touchstart', from);
  const sign = (i: 0 | 1) => Math.sign(to[i] - from[i]) * 5;
  touch(root, 'touchmove', [from[0] + sign(0), from[1] + sign(1)]);
  for (let i = 0; i < 6; i++) touch(root, 'touchmove', to);
  if (end) touch(root, end);
}
const setup = async (props: Partial<SwipeableViewsProps> = {}, wrapper?: React.ComponentType<any>) => {
  const view = render(<SwipeableViews {...props}>{props.children ?? slides}</SwipeableViews>, { wrapper });
  await wait();
  const root = view.container.firstElementChild as HTMLElement;
  const box = root.firstElementChild as HTMLElement;
  const shown = () => [...box.children].map(child => child.getAttribute('aria-hidden')).indexOf('false');
  return { ...view, root, box, shown };
};

describe('SwipeableViews', () => {
  test('renders the current slide first and the others right after', async () => {
    const view = render(<SwipeableViews index={1}>{slides}</SwipeableViews>);
    assert.equal(view.container.textContent, 'two');
    await wait();
    assert.equal(view.container.textContent, 'onetwothree');
    assert.match(renderToString(<SwipeableViews index={1}>{slides}</SwipeableViews>), /^(?!.*(one|three)).*two/);
    assert.match(renderToString(<SwipeableViews disableLazyLoading>{slides}</SwipeableViews>), /one.*two.*three/);
  });

  test('passes on props, styles and classes', async () => {
    const { root, box } = await setup({ id: 'x', className: 'c', style: { color: 'red' }, slideClassName: 's', slideStyle: { padding: 1 }, containerStyle: { height: 9 } });
    assert.equal(root.id + root.className + root.style.color + root.style.overflowX, 'xcredhidden');
    assert.equal(box.className + box.style.height, 'react-swipeable-view-container9px');
    assert.equal(box.children[0]!.className + (box.children[0] as HTMLElement).style.padding, 's1px');
  });

  test('animates every change of the index, also the first one', async () => {
    const { rerender, box, shown } = await setup();
    // The transition has to be there when the position changes.
    let transition = '';
    const set = (SwipeableViews.prototype as any).setIndexCurrent;
    const spy = mock.method(SwipeableViews.prototype as any, 'setIndexCurrent', function (this: any, index: number) {
      transition ||= box.style.transition;
      set.call(this, index);
    });
    rerender(<SwipeableViews index={1}>{slides}</SwipeableViews>);
    spy.mock.restore();
    assert.equal(shown(), 1);
    assert.equal(box.style.transform, 'translate(-100%, 0)');
    assert.match(transition, /^transform 0\.35s/);
  });

  test('changes the slide with a long swipe, and not with a short one', async () => {
    const onChangeIndex = mock.fn();
    const { root, box, shown } = await setup({ onChangeIndex });
    swipe(root, [190, 50], [40, 50]);
    assert.equal(shown(), 1);
    assert.equal(box.style.transform, 'translate(-100%, 0)');
    assert.deepEqual(onChangeIndex.mock.calls.map(call => call.arguments), [[1, 0, { reason: 'swipe' }]]);

    const other = await setup({ onChangeIndex });
    swipe(other.root, [190, 50], [130, 50]);
    assert.equal(other.shown(), 0);
    assert.equal(other.box.style.transform, 'translate(0%, 0)');
    assert.equal(onChangeIndex.mock.callCount(), 1);
  });

  test('changes the slide with a short but fast swipe', async () => {
    const { root, shown } = await setup();
    touch(root, 'touchstart', [190, 50]);
    touch(root, 'touchmove', [185, 50]);
    touch(root, 'touchmove', [150, 50]);
    touch(root, 'touchend');
    assert.equal(shown(), 1);
  });

  for (const [axis, to] of [['x-reverse', [160, 10]], ['y', [10, -150]], ['y-reverse', [10, 160]]] as [SwipeableViewsProps['axis'] & string, Point][]) {
    test(`swipes along ${axis}`, async () => {
      const { root, shown } = await setup({ axis });
      swipe(root, [10, 10], to);
      assert.equal(shown(), 1);
    });
  }

  test('stops at the edges, and goes a little further with resistance', async () => {
    const seen: number[] = [];
    const onSwitching = (index: number) => seen.push(index);
    const { root } = await setup({ onSwitching });
    swipe(root, [10, 50], [150, 50]);
    assert.ok(seen.every(index => index === 0));
    const other = await setup({ onSwitching, resistance: true });
    swipe(other.root, [10, 50], [150, 50]);
    assert.ok(Math.min(...seen) < 0 && Math.min(...seen) > -1);
  });

  test('leaves vertical moves to the page', async () => {
    const { root, shown } = await setup();
    touch(root, 'touchstart', [100, 100]);
    assert.equal(touch(root, 'touchmove', [98, 150]).defaultPrevented, false);
    assert.equal(touch(root, 'touchmove', [10, 160]).defaultPrevented, false);
    touch(root, 'touchend');
    assert.equal(shown(), 0);
    touch(root, 'touchstart', [100, 100]);
    assert.equal(touch(root, 'touchmove', [90, 100]).defaultPrevented, true);
    touch(root, 'touchend');
  });

  test('leaves the swipe to an element that can scroll', async () => {
    const { root, getByText, shown } = await setup();
    const inner = getByText('one');
    for (const [name, value] of [['clientWidth', 100], ['scrollWidth', 300]] as const) Object.defineProperty(inner, name, { value });
    touch(root, 'touchstart', [190, 50], inner);
    touch(root, 'touchmove', [185, 50], inner);
    for (let i = 0; i < 4; i++) touch(root, 'touchmove', [40, 50], inner);
    touch(root, 'touchend', undefined, inner);
    assert.equal(shown(), 0);
  });

  test('finishes the swipe when the browser cancels it', async () => {
    const { root, box } = await setup();
    swipe(root, [190, 50], [120, 50], 'touchcancel');
    assert.equal(box.style.transform, 'translate(0%, 0)');
    assert.match(box.style.transition, /^transform/);
  });

  test('does not block other views when it is removed during a swipe', async () => {
    const first = await setup();
    swipe(first.root, [190, 50], [100, 50], '');
    first.unmount();
    const second = await setup();
    touch(second.root, 'touchstart', [190, 50]);
    touch(second.root, 'touchmove', [185, 50]);
    touch(second.root, 'touchmove', [40, 50]);
    assert.notEqual(second.box.style.transform, 'translate(0%, 0)');
    touch(second.root, 'touchend');
  });

  test('can be disabled, and can use the mouse', async () => {
    const off = await setup({ disabled: true });
    swipe(off.root, [190, 50], [10, 50]);
    assert.equal(off.shown(), 0);

    const { root, shown } = await setup({ enableMouseEvents: true });
    const mouse = (type: string, pageX: number) => {
      const event = new window.MouseEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { pageX: { value: pageX }, pageY: { value: 50 } });
      act(() => { root.dispatchEvent(event); });
    };
    mouse('mousemove', 10);
    mouse('mousedown', 190); mouse('mousemove', 185);
    for (let i = 0; i < 5; i++) mouse('mousemove', 40);
    mouse('mouseup', 40);
    assert.equal(shown(), 1);
  });

  test('tells when the animation is over', async () => {
    const onTransitionEnd = mock.fn();
    const props = { onTransitionEnd };
    const { rerender, box, getByText } = await setup(props);
    rerender(<SwipeableViews {...props} index={1}>{slides}</SwipeableViews>);
    fireEvent.transitionEnd(getByText('two'));
    assert.equal(onTransitionEnd.mock.callCount(), 0);
    fireEvent.transitionEnd(box);
    assert.equal(onTransitionEnd.mock.callCount(), 1);

    rerender(<SwipeableViews {...props} index={2} animateTransitions={false}>{slides}</SwipeableViews>);
    assert.equal(onTransitionEnd.mock.callCount(), 2);
    assert.equal(box.style.transition, 'all 0s ease 0s');
  });

  test('measures a slide only once, because its height can depend on the container', async () => {
    const { rerender, box, getByText } = await setup({ animateHeight: true });
    const grow = () => heights.set(getByText('one'), (Number.parseInt(box.style.height, 10) || 0) + 20);
    grow();
    for (let i = 0; i < 3; i++) {
      rerender(<SwipeableViews animateHeight>{[...slides]}</SwipeableViews>);
      grow();
    }
    assert.equal(box.style.height, '0px');
  });

  test('shows the index that is set in the event that ends a swipe', async () => {
    function App() {
      const [index, setIndex] = React.useState(0);
      return <SwipeableViews index={index} onTouchEnd={() => setIndex(2)}>{slides}</SwipeableViews>;
    }
    const { container } = render(<App />);
    await wait();
    swipe(container.firstElementChild!, [190, 50], [150, 50]);
    const box = container.querySelector<HTMLElement>('.react-swipeable-view-container')!;
    assert.equal(box.querySelector('[aria-hidden=false]')!.textContent, 'three');
    assert.equal(box.style.transform, 'translate(-200%, 0)');
  });

  test('calls the callbacks in order when nothing is animated', async () => {
    const calls: string[] = [];
    const { root } = await setup({
      animateTransitions: false,
      onSwitching: (_, type) => { if (type === 'end') calls.push(type); },
      onChangeIndex: () => calls.push('change'),
      onTransitionEnd: () => calls.push('transition'),
    });
    swipe(root, [190, 50], [40, 50]);
    assert.deepEqual(calls, ['end', 'change', 'transition']);
  });

  test('does not animate when the current slide only gets another index', async () => {
    const { rerender, box, shown } = await setup({ index: 1 });
    rerender(<SwipeableViews index={2}>{[<div key="zero">zero</div>, ...slides]}</SwipeableViews>);
    assert.equal(shown(), 2);
    assert.equal(box.style.transform, 'translate(-200%, 0)');
    assert.equal(box.style.transition, 'all 0s ease 0s');
  });

  test('takes the height of the current slide', async () => {
    let update = () => {};
    const { rerender, box, getByText } = await setup({ animateHeight: true, action: actions => { update = actions.updateHeight; } });
    heights.set(getByText('one'), 50);
    act(() => update());
    assert.equal(box.style.height, '50px');
    heights.set(getByText('two'), 90);
    rerender(<SwipeableViews animateHeight index={1}>{slides}</SwipeableViews>);
    assert.equal(box.style.height, '90px');
  });

  test('changes the slide when the focus scrolls to another one', async () => {
    const onChangeIndex = mock.fn();
    const { root } = await setup({ onChangeIndex });
    Object.defineProperty(root, 'clientWidth', { value: VIEW });
    root.scrollLeft = VIEW;
    fireEvent.scroll(root);
    assert.equal(root.scrollLeft, 0);
    assert.deepEqual(onChangeIndex.mock.calls[0]!.arguments, [1, 0, { reason: 'focus' }]);
  });

  test('works in strict mode without warnings', async () => {
    const { root, shown, rerender } = await setup({}, React.StrictMode);
    swipe(root, [190, 50], [40, 50]);
    assert.equal(shown(), 1);
    rerender(<SwipeableViews index={2}>{slides}</SwipeableViews>);
    assert.equal(shown(), 2);
  });

  test('warns about an index that is out of bounds', () => {
    render(<SwipeableViews index={7}>{slides}</SwipeableViews>);
    assert.match(String(errors[0]), /new index: 7 is out of bounds/);
    errors = [];
  });
});

const shownIn = (container: HTMLElement) => container.querySelector('[aria-hidden=false]')?.textContent;

describe('utils', () => {
  test('autoPlay changes the slide, and waits during a swipe and in a hidden tab', t => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
    const tick = (ms: number) => act(() => mock.timers.tick(ms));
    const Auto = autoPlay(SwipeableViews);
    const onChangeIndex = mock.fn();
    const { container, rerender } = render(<Auto interval={1000} onChangeIndex={onChangeIndex}>{slides}</Auto>, { wrapper: React.StrictMode });
    tick(1000); assert.equal(shownIn(container), 'two');
    tick(1000); tick(1000); assert.equal(shownIn(container), 'one');
    assert.deepEqual(onChangeIndex.mock.calls.map(call => call.arguments), [[1, 0], [2, 1], [0, 2]]);

    swipe(container.firstElementChild!, [190, 50], [40, 50], '');
    tick(5000); assert.equal(onChangeIndex.mock.callCount(), 3);
    touch(container.firstElementChild!, 'touchend');
    tick(1000); assert.equal(shownIn(container), 'three');

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    fireEvent(document, new window.Event('visibilitychange'));
    tick(5000); assert.equal(shownIn(container), 'three');
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    fireEvent(document, new window.Event('visibilitychange'));
    rerender(<Auto interval={1000} direction="decremental">{slides}</Auto>);
    tick(1000); assert.equal(shownIn(container), 'two');
    rerender(<Auto autoplay={false}>{slides}</Auto>);
    tick(5000); assert.equal(shownIn(container), 'two');
  });

  test('bindKeyboard follows the arrow keys of its axis', () => {
    const Keyboard = bindKeyboard(SwipeableViews);
    const { container, rerender, unmount } = render(<Keyboard>{slides}</Keyboard>, { wrapper: React.StrictMode });
    const press = (key: string) => { fireEvent.keyDown(window, { key }); return shownIn(container); };
    assert.equal(press('ArrowRight'), 'two');
    assert.equal(press('ArrowDown'), 'two');
    assert.equal(press('ArrowLeft'), 'one');
    assert.equal(press('ArrowLeft'), 'three');
    rerender(<Keyboard axis="y-reverse">{slides}</Keyboard>);
    assert.equal(press('ArrowUp'), 'two');
    const onChangeIndex = mock.fn();
    rerender(<Keyboard index={0} onChangeIndex={onChangeIndex}>{slides}</Keyboard>);
    assert.equal(press('ArrowRight'), 'one');
    assert.deepEqual(onChangeIndex.mock.calls[0]!.arguments, [1, 0]);
    unmount();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    assert.equal(onChangeIndex.mock.callCount(), 1);
  });

  test('virtualize only renders the slides around the current one', async () => {
    const Virtual = bindKeyboard(virtualize(SwipeableViews));
    const slideRenderer = ({ index, key }: { index: number; key: number }) => <div key={key}>{index}</div>;
    const { container, rerender } = render(<Virtual slideRenderer={slideRenderer} slideCount={100} index={50} />, { wrapper: React.StrictMode });
    await wait();
    const all = () => [...container.querySelectorAll('[data-swipeable]')].map(slide => Number(slide.textContent));
    assert.deepEqual(all(), [47, 48, 49, 50, 51, 52]);
    rerender(<Virtual slideRenderer={slideRenderer} slideCount={100} index={51} />);
    assert.equal(shownIn(container), '51');
    fireEvent.transitionEnd(container.querySelector('.react-swipeable-view-container')!);
    await wait();
    assert.deepEqual(all(), [48, 49, 50, 51, 52, 53]);
    assert.equal(shownIn(container), '51');
    rerender(<Virtual slideRenderer={slideRenderer} slideCount={100} index={0} />);
    fireEvent.transitionEnd(container.querySelector('.react-swipeable-view-container')!);
    await wait();
    assert.deepEqual(all(), [0, 1, 2]);
    assert.equal(shownIn(container), '0');
  });

  test('gives a ref to the wrapped component', () => {
    const Auto = autoPlay(SwipeableViews);
    const ref = React.createRef<React.Component>();
    render(<Auto ref={ref}>{slides}</Auto>);
    assert.ok(ref.current);
  });

  test('virtualize has no end without slideCount', async () => {
    const Endless = virtualize(SwipeableViews);
    const onChangeIndex = mock.fn();
    const { container } = render(<Endless slideRenderer={({ index, key }) => <div key={key}>{index}</div>} onChangeIndex={onChangeIndex} />);
    await wait();
    swipe(container.firstElementChild!, [10, 50], [160, 50]);
    assert.equal(shownIn(container), '-1');
    assert.deepEqual(onChangeIndex.mock.calls[0]!.arguments, [-1, 0, { reason: 'swipe' }]);
  });
});
