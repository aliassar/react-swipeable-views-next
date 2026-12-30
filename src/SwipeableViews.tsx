import * as React from 'react';
import { checkIndexBounds, computeIndex, isSameSlide, UNCERTAINTY_THRESHOLD, warn } from './helpers.js';

export type AxisType = 'x' | 'x-reverse' | 'y' | 'y-reverse';
export type OnSwitchingCallbackTypeDescriptor = 'move' | 'end';
export type OnSwitchingCallback = (index: number, type: OnSwitchingCallbackTypeDescriptor) => void;
export type OnTransitionEndCallback = () => void;
/** `meta` is missing when the change comes from `autoPlay` or `bindKeyboard`. */
export type OnChangeIndexCallback = (index: number, indexLatest: number, meta?: { reason: 'swipe' | 'focus' }) => void;
export type UpdateHeightAction = () => void;
export interface Actions {
  updateHeight: UpdateHeightAction;
}
export type ActionCallback = (actions: Actions) => void;

export interface SpringConfig {
  duration: string;
  easeFunction: string;
  delay: string;
}

export interface SwipeableViewsProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'action' | 'onTransitionEnd'> {
  /** Called on mount with the actions that you can trigger yourself. */
  action?: ActionCallback | undefined;
  /** Animates the height of the container to the height of the current slide. */
  animateHeight?: boolean | undefined;
  /** If `false`, a change of `index` is not animated. */
  animateTransitions?: boolean | undefined;
  axis?: AxisType | undefined;
  containerStyle?: React.CSSProperties | undefined;
  /** Turns swiping off. */
  disabled?: boolean | undefined;
  /** Renders all slides in the first render, and not only the current one. */
  disableLazyLoading?: boolean | undefined;
  /** Allows to swipe with a mouse. */
  enableMouseEvents?: boolean | undefined;
  /** How far (0 to 1) to swipe to get to the next slide. */
  hysteresis?: number | undefined;
  /** Swipes even if the touch starts on an element that can scroll in that direction. */
  ignoreNativeScroll?: boolean | undefined;
  /** The slide to show. */
  index?: number | undefined;
  onChangeIndex?: OnChangeIndexCallback | undefined;
  /** Called while swiping, with a fractional index. */
  onSwitching?: OnSwitchingCallback | undefined;
  /** Called when the animation comes to a rest. */
  onTransitionEnd?: OnTransitionEndCallback | undefined;
  /** Allows to swipe a little over the edges. */
  resistance?: boolean | undefined;
  slideClassName?: string | undefined;
  slideStyle?: React.CSSProperties | undefined;
  springConfig?: SpringConfig | undefined;
  /** The speed above which a swipe always changes the slide. */
  threshold?: number | undefined;
}

export interface SwipeableViewsState {
  indexLatest: number;
  isDragging: boolean;
  /** Only the current slide is in the first render, for the server and for speed. */
  renderOnlyActive: boolean;
  heightLatest: number;
  /** The children changed around the current slide, so there is nothing to animate. */
  displaySameSlide: boolean;
  prevIndex: number;
  prevChildren: React.ReactNode;
}

interface Point {
  pageX: number;
  pageY: number;
}
type SwipeEvent = { touches: ArrayLike<Point>; target: EventTarget | null; preventDefault(): void };

const slideStyles: React.CSSProperties = { width: '100%', flexShrink: 0, overflow: 'auto' };
const containerStyles: React.CSSProperties = { direction: 'ltr', display: 'flex', willChange: 'transform' };

const isHorizontal = (axis: AxisType) => axis === 'x' || axis === 'x-reverse';

const flexDirection = { x: 'row', 'x-reverse': 'row-reverse', y: 'column', 'y-reverse': 'column-reverse' } as const;

function getTransform(axis: AxisType, index: number) {
  const translate = index * 100 * (axis.endsWith('-reverse') ? 1 : -1) || 0;
  return isHorizontal(axis) ? `translate(${translate}%, 0)` : `translate(0, ${translate}%)`;
}

/** Turns the point, so that pageX is the position along the axis. */
function rotate({ pageX, pageY }: Point, axis: AxisType): Point {
  const [along, across] = isHorizontal(axis) ? [pageX, pageY] : [pageY, pageX];
  return { pageX: axis.endsWith('-reverse') ? -along : along, pageY: across };
}

/** The elements between the touch and the root that can scroll. */
function getScrollableElements(target: Element | null, root: Element) {
  let elements: Element[] = [];
  for (let element = target; element && element !== root && element !== document.body; element = element.parentElement) {
    // Another swipeable view.
    if (element.hasAttribute('data-swipeable')) break;
    const style = window.getComputedStyle(element);
    if (style.position === 'absolute' || style.overflowX === 'hidden') {
      elements = [];
    } else if (
      (element.clientWidth > 0 && element.scrollWidth > element.clientWidth) ||
      (element.clientHeight > 0 && element.scrollHeight > element.clientHeight)
    ) {
      elements.push(element);
    }
  }
  return elements;
}

function canScroll(element: Element, axis: AxisType, pageX: number, startX: number) {
  const forward = axis.endsWith('-reverse') ? pageX >= startX : pageX < startX;
  const [position, visible, total] = isHorizontal(axis)
    ? [element.scrollLeft, element.clientWidth, element.scrollWidth]
    : [element.scrollTop, element.clientHeight, element.scrollHeight];
  // The position is not always an integer.
  return forward ? Math.round(position) + visible < total : Math.round(position) > 0;
}

/** Only one element can handle a swipe, so all views share this. */
let scrollOwner: Element | null = null;

export const SwipeableViewsContext = React.createContext<{ slideUpdateHeight: UpdateHeightAction } | undefined>(undefined);
SwipeableViewsContext.displayName = 'SwipeableViewsContext';

export class SwipeableViews extends React.Component<SwipeableViewsProps, SwipeableViewsState> {
  static displayName = 'SwipeableViews';

  static defaultProps: Partial<SwipeableViewsProps> = {
    animateHeight: false,
    animateTransitions: true,
    axis: 'x',
    disabled: false,
    disableLazyLoading: false,
    enableMouseEvents: false,
    hysteresis: 0.6,
    ignoreNativeScroll: false,
    index: 0,
    threshold: 5,
    springConfig: { duration: '0.35s', easeFunction: 'cubic-bezier(0.15, 0.3, 0.25, 1)', delay: '0s' },
    resistance: false,
  };

  static getDerivedStateFromProps({ index, children }: SwipeableViewsProps, state: SwipeableViewsState) {
    const { prevIndex, prevChildren } = state;
    if (typeof index !== 'number' || index === prevIndex) {
      return children === prevChildren ? null : { prevChildren: children };
    }
    return {
      displaySameSlide: isSameSlide(prevChildren, prevIndex, children, index),
      indexLatest: index,
      prevIndex: index,
      prevChildren: children,
    };
  }

  private rootNode: HTMLDivElement | null = null;
  private containerNode: HTMLDivElement | null = null;
  private activeSlide: HTMLDivElement | null = null;
  private removeListeners: (() => void) | undefined;
  private firstRenderTimeout: ReturnType<typeof setTimeout> | undefined;
  private ignoreNextScrollEvents = false;

  /** The position on the screen, with fractions while swiping. */
  private indexCurrent: number;
  private viewLength = 0;
  private startIndex = 0;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private vx = 0;
  private started = false;
  /** Undefined as long as the touch can still become a scroll. */
  private isSwiping: boolean | undefined;

  constructor(props: SwipeableViewsProps) {
    super(props);
    const index = props.index!;
    checkIndexBounds(index, props.children);
    this.indexCurrent = index;
    this.state = {
      indexLatest: index,
      isDragging: false,
      renderOnlyActive: !props.disableLazyLoading,
      heightLatest: 0,
      displaySameSlide: true,
      prevIndex: index,
      prevChildren: props.children,
    };
  }

  componentDidMount() {
    const root = this.rootNode!;
    const container = this.containerNode!;
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === container) this.handleTransitionEnd();
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!this.props.disabled) this.handleSwipeMove(event);
    };
    container.addEventListener('transitionend', onTransitionEnd);
    // React listens passively, but only an active listener can prevent the scroll.
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    this.removeListeners = () => {
      container.removeEventListener('transitionend', onTransitionEnd);
      root.removeEventListener('touchmove', onTouchMove);
      if (scrollOwner === root) scrollOwner = null;
    };

    if (this.state.renderOnlyActive) {
      this.firstRenderTimeout = setTimeout(() => this.setState({ renderOnlyActive: false }), 0);
    }
    this.props.action?.({ updateHeight: this.updateHeight });
  }

  componentDidUpdate(prevProps: SwipeableViewsProps) {
    const { index, children } = this.props;
    // After the render, because the transition has to be set before the position changes.
    if (typeof index === 'number' && index !== prevProps.index) {
      checkIndexBounds(index, children);
      const changed = this.indexCurrent !== index;
      this.setIndexCurrent(index);
      // Without an animation there is no event.
      if (changed && !this.props.animateTransitions) this.handleTransitionEnd();
    }
  }

  componentWillUnmount() {
    this.removeListeners?.();
    clearTimeout(this.firstRenderTimeout);
  }

  private setIndexCurrent(index: number) {
    this.indexCurrent = index;
    if (this.containerNode) this.containerNode.style.transform = getTransform(this.props.axis!, index);
  }

  private setRootNode = (node: HTMLDivElement | null) => {
    this.rootNode = node;
  };

  private setContainerNode = (node: HTMLDivElement | null) => {
    this.containerNode = node;
  };

  private setActiveSlide = (node: HTMLDivElement | null) => {
    this.activeSlide = node;
    this.updateHeight();
  };

  updateHeight = () => {
    const height = (this.activeSlide?.children[0] as HTMLElement | undefined)?.offsetHeight;
    if (height !== undefined && height !== this.state.heightLatest) this.setState({ heightLatest: height });
  };

  private contextValue = { slideUpdateHeight: this.updateHeight };

  private handleSwipeStart(event: SwipeEvent) {
    const axis = this.props.axis!;
    const touch = rotate(event.touches[0]!, axis);
    const rootRect = this.rootNode!.getBoundingClientRect();

    this.viewLength = isHorizontal(axis) ? rootRect.width : rootRect.height;
    this.startX = this.lastX = touch.pageX;
    this.startY = touch.pageY;
    this.vx = 0;
    this.isSwiping = undefined;
    this.started = true;

    // The animation of the last change can still be running.
    const { transform } = window.getComputedStyle(this.containerNode!);
    if (transform && transform !== 'none') {
      const values = transform.split('(')[1]!.split(')')[0]!.split(',');
      const rootStyle = window.getComputedStyle(this.rootNode!);
      const position = rotate({ pageX: parseFloat(values[4]!), pageY: parseFloat(values[5]!) }, axis);
      const padding = (parseFloat(rootStyle.paddingLeft) || 0) + (parseFloat(rootStyle.paddingRight) || 0);
      this.startIndex = -position.pageX / (this.viewLength - padding) || 0;
    }
  }

  private handleSwipeMove(event: SwipeEvent) {
    // The start is missing if something else stopped it.
    if (!this.started) {
      this.handleTouchStart(event as unknown as React.TouchEvent<HTMLDivElement>);
      return;
    }
    if (scrollOwner !== null && scrollOwner !== this.rootNode) return;

    const { children, ignoreNativeScroll, onSwitching, resistance } = this.props;
    const axis = this.props.axis!;
    const touch = rotate(event.touches[0]!, axis);

    if (this.isSwiping === undefined) {
      const dx = Math.abs(touch.pageX - this.startX);
      const dy = Math.abs(touch.pageY - this.startY);

      // Let the page scroll at both ends of a vertical view.
      if (
        !resistance &&
        !isHorizontal(axis) &&
        ((this.indexCurrent === 0 && this.startX < touch.pageX) ||
          (this.indexCurrent === React.Children.count(children) - 1 && this.startX > touch.pageX))
      ) {
        this.isSwiping = false;
        return;
      }

      if (dx > dy) event.preventDefault();

      const isSwiping = dx > dy && dx > UNCERTAINTY_THRESHOLD;
      if (isSwiping || dy > UNCERTAINTY_THRESHOLD) {
        this.isSwiping = isSwiping;
        this.startX = touch.pageX;
        return;
      }
    }
    if (this.isSwiping !== true) return;

    event.preventDefault();

    // Low pass filter.
    this.vx = this.vx * 0.5 + (touch.pageX - this.lastX) * 0.5;
    this.lastX = touch.pageX;

    const { index, startX } = computeIndex({
      children,
      resistance,
      pageX: touch.pageX,
      startIndex: this.startIndex,
      startX: this.startX,
      viewLength: this.viewLength,
    });

    if (scrollOwner === null && !ignoreNativeScroll) {
      const scrollable = getScrollableElements(event.target as Element | null, this.rootNode!).find(element =>
        canScroll(element, axis, touch.pageX, this.startX),
      );
      if (scrollable) {
        scrollOwner = scrollable;
        return;
      }
    }

    // At the edges, a view around this one can still take over.
    if (startX) this.startX = startX;
    else scrollOwner ??= this.rootNode;

    this.setIndexCurrent(index);

    if (this.state.displaySameSlide || !this.state.isDragging) {
      this.setState({ displaySameSlide: false, isDragging: true });
    }
    onSwitching?.(index, 'move');
  }

  private handleSwipeEnd() {
    scrollOwner = null;
    if (!this.started) return;
    this.started = false;
    if (this.isSwiping !== true) return;

    const { indexCurrent } = this;
    const { indexLatest } = this.state;
    const delta = indexLatest - indexCurrent;

    let index = indexLatest;
    if (Math.abs(this.vx) > this.props.threshold!) {
      index = this.vx > 0 ? Math.floor(indexCurrent) : Math.ceil(indexCurrent);
    } else if (Math.abs(delta) > this.props.hysteresis!) {
      index = delta > 0 ? Math.floor(indexCurrent) : Math.ceil(indexCurrent);
    }
    index = Math.max(0, Math.min(index, React.Children.count(this.props.children) - 1));

    this.setState({ indexLatest: index, isDragging: false }, () => {
      // The `index` prop can have changed at the same time.
      this.setIndexCurrent(this.state.indexLatest);
      this.props.onSwitching?.(index, 'end');
      if (index !== indexLatest) this.props.onChangeIndex?.(index, indexLatest, { reason: 'swipe' });
      // Nothing is animated, so there is no event.
      if (indexCurrent === indexLatest || !this.props.animateTransitions) this.handleTransitionEnd();
    });
  }

  private handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    this.props.onTouchStart?.(event);
    this.handleSwipeStart(event);
  };

  private handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    this.props.onTouchEnd?.(event);
    this.handleSwipeEnd();
  };

  private handleTouchCancel = (event: React.TouchEvent<HTMLDivElement>) => {
    this.props.onTouchCancel?.(event);
    this.handleSwipeEnd();
  };

  private toSwipeEvent = (event: React.MouseEvent<HTMLDivElement>): SwipeEvent => ({
    touches: [{ pageX: event.pageX, pageY: event.pageY }],
    target: event.target,
    preventDefault: () => event.preventDefault(),
  });

  private handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    this.props.onMouseDown?.(event);
    this.handleSwipeStart(this.toSwipeEvent(event));
  };

  private handleMouseUp = (event: React.MouseEvent<HTMLDivElement>) => {
    this.props.onMouseUp?.(event);
    this.handleSwipeEnd();
  };

  private handleMouseLeave = (event: React.MouseEvent<HTMLDivElement>) => {
    this.props.onMouseLeave?.(event);
    if (this.started) this.handleSwipeEnd();
  };

  private handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    this.props.onMouseMove?.(event);
    if (this.started) this.handleSwipeMove(this.toSwipeEvent(event));
  };

  /** The browser scrolls when the focus moves to another slide. */
  private handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    this.props.onScroll?.(event);
    const root = this.rootNode;
    if (!root || event.target !== root) return;
    if (this.ignoreNextScrollEvents) {
      this.ignoreNextScrollEvents = false;
      return;
    }
    const { indexLatest } = this.state;
    const index = Math.ceil(root.scrollLeft / root.clientWidth) + indexLatest;
    this.ignoreNextScrollEvents = true;
    root.scrollLeft = 0;
    if (index !== indexLatest) this.props.onChangeIndex?.(index, indexLatest, { reason: 'focus' });
  };

  private handleTransitionEnd() {
    if (!this.state.displaySameSlide && !this.state.isDragging) this.props.onTransitionEnd?.();
  }

  render() {
    const {
      action,
      animateHeight,
      animateTransitions,
      axis: axisProp,
      children,
      containerStyle,
      disabled,
      disableLazyLoading,
      enableMouseEvents,
      hysteresis,
      ignoreNativeScroll,
      index,
      onChangeIndex,
      onSwitching,
      onTransitionEnd,
      resistance,
      slideClassName,
      slideStyle,
      springConfig,
      style,
      threshold,
      // Used by `autoPlay`, `bindKeyboard` and `virtualize`.
      slideCount,
      ...other
    } = this.props as SwipeableViewsProps & { slideCount?: number };
    const { displaySameSlide, heightLatest, indexLatest, isDragging, renderOnlyActive } = this.state;
    const axis = axisProp!;

    warn(
      !animateHeight || !containerStyle?.height,
      'react-swipeable-view: animateHeight has no effect, because containerStyle sets a height.',
    );

    let transition = 'all 0s ease 0s';
    if (!isDragging && animateTransitions && !displaySameSlide) {
      const { duration, easeFunction, delay } = springConfig!;
      transition = `transform ${duration} ${easeFunction} ${delay}`;
      if (heightLatest !== 0) transition += `, height ${duration} ${easeFunction} ${delay}`;
    }

    const finalSlideStyle = { ...slideStyles, ...slideStyle };
    if (animateHeight) finalSlideStyle.overflowY = 'hidden';

    return (
      <SwipeableViewsContext.Provider value={this.contextValue}>
        <div
          ref={this.setRootNode}
          style={{ ...(isHorizontal(axis) ? { overflowX: 'hidden' } : { overflowY: 'hidden' }), ...style }}
          {...other}
          {...(!disabled && {
            onTouchStart: this.handleTouchStart,
            onTouchEnd: this.handleTouchEnd,
            onTouchCancel: this.handleTouchCancel,
          })}
          {...(!disabled &&
            enableMouseEvents && {
              onMouseDown: this.handleMouseDown,
              onMouseUp: this.handleMouseUp,
              onMouseLeave: this.handleMouseLeave,
              onMouseMove: this.handleMouseMove,
            })}
          onScroll={this.handleScroll}
        >
          <div
            ref={this.setContainerNode}
            style={{
              height: animateHeight ? heightLatest : undefined,
              flexDirection: flexDirection[axis],
              transition,
              // Only the current slide is there in the first render.
              transform: renderOnlyActive ? undefined : getTransform(axis, this.indexCurrent),
              ...containerStyles,
              ...containerStyle,
            }}
            className="react-swipeable-view-container"
          >
            {React.Children.map(children, (child, indexChild) => {
              if (renderOnlyActive && indexChild !== indexLatest) return null;
              warn(
                React.isValidElement(child),
                `react-swipeable-view: one of the children provided is invalid: ${child}. We are expecting a valid React Element`,
              );
              const active = indexChild === indexLatest;
              return (
                <div
                  ref={active && animateHeight ? this.setActiveSlide : undefined}
                  style={finalSlideStyle}
                  className={slideClassName}
                  aria-hidden={!active}
                  data-swipeable="true"
                >
                  {child}
                </div>
              );
            })}
          </div>
        </div>
      </SwipeableViewsContext.Provider>
    );
  }
}
