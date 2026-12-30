# react-swipeable-views-next

[react-swipeable-views](https://github.com/oliviertassinari/react-swipeable-views) for React 18 and 19, with the same props.

The original supports React up to version 17 and [is no longer maintained](https://github.com/oliviertassinari/react-swipeable-views/issues/676). This is a port of it to TypeScript. It includes the helpers of `react-swipeable-views-utils`, brings its own types and has no dependencies.

## Install

Not on npm yet, the first release follows soon.

```bash
npm install react-swipeable-views-next
```

## Use

```tsx
import { useState } from 'react';
import SwipeableViews from 'react-swipeable-views-next';

export function Tabs() {
  const [index, setIndex] = useState(0);
  return (
    <SwipeableViews index={index} onChangeIndex={setIndex} enableMouseEvents>
      <div>Slide 1</div>
      <div>Slide 2</div>
      <div>Slide 3</div>
    </SwipeableViews>
  );
}
```

## Move from react-swipeable-views

Change the imports:

```diff
-import SwipeableViews from 'react-swipeable-views';
-import { autoPlay, virtualize } from 'react-swipeable-views-utils';
+import SwipeableViews, { autoPlay, virtualize } from 'react-swipeable-views-next';
```

Then remove `react-swipeable-views`, `react-swipeable-views-utils`, `react-swipeable-views-core` and their `@types` packages.

If a library in your project imports the old packages, replace them in `package.json` instead (`resolutions` instead of `overrides` for Yarn; with pnpm, put `overrides` in `pnpm-workspace.yaml`):

```json
{
  "overrides": {
    "react-swipeable-views": "npm:react-swipeable-views-next@^0.1.0",
    "react-swipeable-views-utils": "npm:react-swipeable-views-next@^0.1.0"
  }
}
```

What is different:

- There are no warnings about `componentWillReceiveProps` and legacy context, also in strict mode.
- A swipe that the browser cancels, for example because of a system gesture, goes on to the nearest slide. The original stays between two slides.
- With `animateTransitions={false}`, `onTransitionEnd` is also called after a swipe and after the first change of `index`.
- `propTypes` are gone, because React 19 ignores them.

## Props

All other props go to the root element.

| Prop | Default | |
| --- | --- | --- |
| `index` | `0` | The slide to show. |
| `onChangeIndex` | | `(index, indexLatest, meta) => void`, called when the user changes the slide. `meta.reason` is `swipe` or `focus`. |
| `onSwitching` | | `(index, type) => void`, called while swiping with a fractional index. `type` is `move` or `end`. |
| `onTransitionEnd` | | Called when the animation comes to a rest. |
| `axis` | `x` | `x`, `x-reverse`, `y` or `y-reverse`. For `y`, set a height with `containerStyle`. |
| `enableMouseEvents` | `false` | Allows to swipe with a mouse. |
| `disabled` | `false` | Turns swiping off. |
| `resistance` | `false` | Allows to swipe a little over the edges. |
| `animateHeight` | `false` | Animates the height to the height of the current slide. If the content of the slide changes, call `updateHeight()` (see `action`). |
| `animateTransitions` | `true` | If `false`, a change of `index` is not animated. |
| `hysteresis` | `0.6` | How far (0 to 1) to swipe to get to the next slide. |
| `threshold` | `5` | The speed above which a swipe always changes the slide. |
| `ignoreNativeScroll` | `false` | Swipes even if the touch starts on an element that can scroll in that direction. |
| `disableLazyLoading` | `false` | Renders all slides in the first render, and not only the current one. |
| `springConfig` | | `{ duration: '0.35s', easeFunction: 'cubic-bezier(0.15, 0.3, 0.25, 1)', delay: '0s' }` |
| `action` | | Called on mount with `{ updateHeight }`. The slides can also get it as `slideUpdateHeight` from `SwipeableViewsContext`. |
| `containerStyle`, `slideStyle`, `slideClassName` | | Styles of the container and the slides. |

## Helpers

You can combine them, for example `autoPlay(virtualize(SwipeableViews))`. Call them outside of your component.

**`autoPlay`** changes the slide on its own. It stops during a swipe and in a hidden tab. Props: `interval` (`3000`), `direction` (`incremental` or `decremental`), `autoplay` (`true`), `slideCount`.

**`bindKeyboard`** changes the slide with the arrow keys. Props: `slideCount`.

**`virtualize`** only renders the slides around the current one, for long or endless lists. Props: `slideRenderer`, `slideCount`, `overscanSlideBefore` (`3`), `overscanSlideAfter` (`2`).

```tsx
const VirtualViews = virtualize(SwipeableViews);

<VirtualViews slideCount={1000} slideRenderer={({ index, key }) => <div key={key}>Slide {index + 1}</div>} />;
```

## License

MIT. The original is by [Olivier Tassinari](https://github.com/oliviertassinari) and its contributors.
