import React from 'react';
import { Composition, registerRoot } from 'remotion';
import tl from '../storyboard/timeline.json';
import { Promo } from './Promo';

const base = { component: Promo, fps: tl.fps, durationInFrames: tl.fps * tl.duration, defaultProps: { music: true } };
registerRoot(() => (
  <>
    <Composition id="promo-16x9" width={1920} height={1080} {...base} />
    <Composition id="promo-9x16" width={1080} height={1920} {...base} />
  </>
));
