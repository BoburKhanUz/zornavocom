import React from 'react';
import { Composition, registerRoot } from 'remotion';
import { STYLE_COUNT, StyleFrames } from './StyleFrames';

registerRoot(() => (
  <>
    <Composition id="style-16x9" component={StyleFrames} width={1920} height={1080} fps={30} durationInFrames={STYLE_COUNT} />
    <Composition id="style-9x16" component={StyleFrames} width={1080} height={1920} fps={30} durationInFrames={STYLE_COUNT} />
  </>
));
