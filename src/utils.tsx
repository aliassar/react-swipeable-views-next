import * as React from 'react';
import { mod } from './helpers.js';
import type { AxisType, OnChangeIndexCallback, OnSwitchingCallback, OnTransitionEndCallback } from './SwipeableViews.js';

export interface WithIndex {
  index?: number | undefined;
  onChangeIndex?: OnChangeIndexCallback | undefined;
}

export interface WithAutoPlayProps extends WithIndex {
  /** Turns the auto play off with `false`. */
  autoplay?: boolean | undefined;
  direction?: 'incremental' | 'decremental' | undefined;
  /** The time between two slides, in ms. */
  interval?: number | undefined;
  slideCount?: number | undefined;
  onSwitching?: OnSwitchingCallback | undefined;
}

export interface WithBindKeyboardProps extends WithIndex {
  axis?: AxisType | undefined;
  slideCount?: number | undefined;
}

export interface SlideRenderProps {
  index: number;
  key: number;
}
export type SlideRendererCallback = (render: SlideRenderProps) => React.ReactNode;

export interface WithVirtualizeProps extends WithIndex {
  onSwitching?: OnSwitchingCallback | undefined;
  onTransitionEnd?: OnTransitionEndCallback | undefined;
  /** The number of slides to render after the current one. */
  overscanSlideAfter?: number | undefined;
  /** The number of slides to render before the current one. */
  overscanSlideBefore?: number | undefined;
  /** Without it, there is no end in both directions. */
  slideCount?: number | undefined;
  slideRenderer: SlideRendererCallback;
}

type Wrapped<P, Own, Hidden extends PropertyKey = never> = React.ComponentClass<Omit<P, keyof Own | Hidden | 'ref'> & Own>;
type AnyProps = Record<string, unknown> & { children?: React.ReactNode };

const nameOf = (Component: React.ComponentType<never>) => Component.displayName || Component.name || 'Component';

interface IndexState {
  index: number;
  prevIndex: number | undefined;
}

const initialIndex = ({ index }: WithIndex): IndexState => ({ index: index || 0, prevIndex: index });

/** The index of the props wins when it changes. Without it, the state decides. */
const followIndex = ({ index }: WithIndex, state: IndexState): Partial<IndexState> | null =>
  index === state.prevIndex ? null : { index: typeof index === 'number' ? index : state.index, prevIndex: index };

/** Changes the slide every `interval` ms. */
export function autoPlay<P extends object>(Component: React.ComponentType<P>): Wrapped<P, WithAutoPlayProps> {
  const Inner = Component as unknown as React.ComponentType<AnyProps>;

  class AutoPlay extends React.Component<WithAutoPlayProps & { children?: React.ReactNode }, IndexState> {
    static displayName = `AutoPlay(${nameOf(Component as React.ComponentType<never>)})`;
    static defaultProps = { autoplay: true, direction: 'incremental', interval: 3000 };
    static getDerivedStateFromProps = followIndex;

    override state = initialIndex(this.props);
    private timer: ReturnType<typeof setInterval> | undefined;

    override componentDidMount() {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.startInterval();
    }

    override componentDidUpdate(prev: WithAutoPlayProps) {
      const { index, interval, autoplay } = this.props;
      if (prev.index !== index || prev.interval !== interval || prev.autoplay !== autoplay) this.startInterval();
    }

    override componentWillUnmount() {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.stopInterval();
    }

    private stopInterval() {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    private startInterval() {
      this.stopInterval();
      if (this.props.autoplay && !document.hidden) this.timer = setInterval(this.handleInterval, this.props.interval);
    }

    private handleVisibilityChange = () => this.startInterval();

    private handleInterval = () => {
      const { children, direction, slideCount } = this.props;
      const indexLatest = this.state.index;
      const count = slideCount || React.Children.count(children);
      const next = indexLatest + (direction === 'incremental' ? 1 : -1);
      this.handleChangeIndex(count ? mod(next, count) : next, indexLatest);
    };

    private handleChangeIndex: OnChangeIndexCallback = (index, ...rest) => {
      if (this.props.index === undefined) this.setState({ index });
      this.props.onChangeIndex?.(index, ...rest);
    };

    private handleSwitching: OnSwitchingCallback = (index, type) => {
      if (type === 'end') this.startInterval();
      else this.stopInterval();
      this.props.onSwitching?.(index, type);
    };

    override render() {
      const { autoplay, direction, interval, index, onChangeIndex, onSwitching, ...other } = this.props;
      return (
        <Inner
          {...other}
          index={this.state.index}
          onChangeIndex={this.handleChangeIndex}
          onSwitching={this.handleSwitching}
        />
      );
    }
  }
  return AutoPlay as unknown as Wrapped<P, WithAutoPlayProps>;
}

const KEYS: Record<string, { axis: 'x' | 'y'; step: 1 | -1 }> = {
  ArrowLeft: { axis: 'x', step: -1 },
  ArrowRight: { axis: 'x', step: 1 },
  ArrowDown: { axis: 'y', step: -1 },
  PageDown: { axis: 'y', step: -1 },
  ArrowUp: { axis: 'y', step: 1 },
  PageUp: { axis: 'y', step: 1 },
};

/** Changes the slide with the arrow keys. */
export function bindKeyboard<P extends object>(Component: React.ComponentType<P>): Wrapped<P, WithBindKeyboardProps> {
  const Inner = Component as unknown as React.ComponentType<AnyProps>;

  class BindKeyboard extends React.Component<WithBindKeyboardProps & { children?: React.ReactNode }, IndexState> {
    static displayName = `BindKeyboard(${nameOf(Component as React.ComponentType<never>)})`;
    static getDerivedStateFromProps = followIndex;

    override state = initialIndex(this.props);

    override componentDidMount() {
      window.addEventListener('keydown', this.handleKeyDown);
    }

    override componentWillUnmount() {
      window.removeEventListener('keydown', this.handleKeyDown);
    }

    private handleKeyDown = (event: KeyboardEvent) => {
      const { axis = 'x', children, slideCount } = this.props;
      const key = KEYS[event.key];
      if (!key || key.axis !== axis[0]) return;
      const indexLatest = this.state.index;
      const count = slideCount || React.Children.count(children);
      const next = indexLatest + (axis.endsWith('-reverse') ? -key.step : key.step);
      this.handleChangeIndex(count ? mod(next, count) : next, indexLatest);
    };

    private handleChangeIndex: OnChangeIndexCallback = (index, ...rest) => {
      if (this.props.index === undefined) this.setState({ index });
      this.props.onChangeIndex?.(index, ...rest);
    };

    override render() {
      const { index, onChangeIndex, ...other } = this.props;
      return <Inner {...other} index={this.state.index} onChangeIndex={this.handleChangeIndex} />;
    }
  }
  return BindKeyboard as unknown as Wrapped<P, WithBindKeyboardProps>;
}

interface VirtualizeState extends IndexState {
  /** The position of the current slide in the rendered ones. */
  indexContainer: number;
  indexStart: number;
  indexStop: number;
}

/** The slides around the index. */
function getWindow(index: number, props: WithVirtualizeProps) {
  const { slideCount } = props;
  let before = props.overscanSlideBefore!;
  let after = props.overscanSlideAfter!;
  if (slideCount) {
    before = Math.min(before, index);
    after = Math.min(after, slideCount - index - 1);
  }
  return { indexContainer: before, indexStart: index - before, indexStop: index + after };
}

/** Adds slides where they are needed, but doesn't remove any before the animation is over. */
function extendWindow(state: VirtualizeState, { slideCount }: WithVirtualizeProps, index: number, indexContainer: number, diff: number) {
  let { indexStart, indexStop } = state;
  if (diff > 0 && (!slideCount || indexStop < slideCount - 1)) indexStop += 1;
  indexStop = Math.max(indexStop, index);
  const missing = Math.max(0, indexStart - index);
  return { index, indexContainer: indexContainer + missing, indexStart: indexStart - missing, indexStop };
}

/** Only renders the slides around the current one. */
export function virtualize<P extends object>(Component: React.ComponentType<P>): Wrapped<P, WithVirtualizeProps, 'children'> {
  const Inner = Component as unknown as React.ComponentType<AnyProps>;

  class Virtualize extends React.PureComponent<WithVirtualizeProps, VirtualizeState> {
    static displayName = `Virtualize(${nameOf(Component as React.ComponentType<never>)})`;
    // One more before than after, because going back can't be prepared.
    static defaultProps = { overscanSlideAfter: 2, overscanSlideBefore: 3 };

    static getDerivedStateFromProps(props: WithVirtualizeProps, state: VirtualizeState): Partial<VirtualizeState> | null {
      const { index } = props;
      if (index === state.prevIndex) return null;
      if (typeof index !== 'number') return { prevIndex: index };
      const diff = index - state.index;
      return { ...extendWindow(state, props, index, state.indexContainer + diff, diff), prevIndex: index };
    }

    override state = { ...initialIndex(this.props), ...getWindow(this.props.index || 0, this.props) };
    private timer: ReturnType<typeof setTimeout> | undefined;

    override componentWillUnmount() {
      clearTimeout(this.timer);
    }

    private handleChangeIndex: OnChangeIndexCallback = (indexContainer, indexContainerLatest, meta) => {
      const { slideCount, onChangeIndex } = this.props;
      const indexLatest = this.state.index;
      const diff = indexContainer - indexContainerLatest;
      const index = slideCount ? mod(indexLatest + diff, slideCount) : indexLatest + diff;
      if (this.props.index === undefined) {
        this.setState((state, props) => extendWindow(state, props, index, indexContainer, diff));
      }
      onChangeIndex?.(index, indexLatest, meta);
    };

    private handleSwitching: OnSwitchingCallback = (indexContainer, type) => {
      const { slideCount, onSwitching } = this.props;
      const index = indexContainer + this.state.indexStart;
      onSwitching?.(slideCount ? mod(index, slideCount) : index, type);
    };

    private handleTransitionEnd = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.setState((state, props) => ({ ...state, ...getWindow(state.index, props) })), 0);
      this.props.onTransitionEnd?.();
    };

    override render() {
      const {
        index,
        onChangeIndex,
        onSwitching,
        onTransitionEnd,
        overscanSlideAfter,
        overscanSlideBefore,
        slideCount,
        slideRenderer,
        ...other
      } = this.props;
      const { indexContainer, indexStart, indexStop } = this.state;
      const slides: React.ReactNode[] = [];
      for (let i = indexStart; i <= indexStop; i++) slides.push(slideRenderer({ index: i, key: i }));
      return (
        <Inner
          {...other}
          index={indexContainer}
          onChangeIndex={this.handleChangeIndex}
          onSwitching={this.handleSwitching}
          onTransitionEnd={this.handleTransitionEnd}
        >
          {slides}
        </Inner>
      );
    }
  }
  return Virtualize as unknown as Wrapped<P, WithVirtualizeProps, 'children'>;
}
