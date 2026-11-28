'use client';

import React from 'react';
import { Avatar } from '@finapp/ui/web';
import { Illustration, illustrationScenes, type IllustrationScene } from '@finapp/ui/illustrations';
import { illustrationCssPalette } from '@finapp/ui/illustrations/scenes';
import { CodeBlock } from '@/components/docs/code-block';
import { Section } from '@/components/docs/section';
import { ThemedFrame } from '@/components/docs/themed-frame';
import { CoinCanvas } from './coin-canvas';

const SCENES = Object.keys(illustrationScenes) as IllustrationScene[];
const AVATARS = Array.from({ length: 101 }, (_, i) => `AV${i}`);

export function IllustrationsGallery() {
  const [size, setSize] = React.useState(168);
  const [backdrop, setBackdrop] = React.useState(true);
  const [compare, setCompare] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const scenes = SCENES.filter((scene) => scene.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
      <Section
        id="scenes"
        title="Scenes"
        description={`${SCENES.length} scenes. Every fill and stroke is a role mapped to a theme token, so the art follows light, dark and the accent without hardcoded colours.`}
      >
        <div className="sc-row">
          <input
            className="sc-input"
            style={{ maxWidth: 280 }}
            aria-label="Filter scenes"
            placeholder="Filter scenes"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <label className="sc-control" style={{ minWidth: 200 }}>
            <span>
              Size <output>{size}px</output>
            </span>
            <input
              type="range"
              min={96}
              max={260}
              step={4}
              value={size}
              onChange={(event) => setSize(Number(event.target.value))}
            />
          </label>
          <label className="sc-control sc-control--inline" style={{ gap: 8 }}>
            <span>Backdrop</span>
            <input
              type="checkbox"
              checked={backdrop}
              onChange={(event) => setBackdrop(event.target.checked)}
            />
          </label>
          <label className="sc-control sc-control--inline" style={{ gap: 8 }}>
            <span>Light and dark side by side</span>
            <input
              type="checkbox"
              checked={compare}
              onChange={(event) => setCompare(event.target.checked)}
            />
          </label>
        </div>
        <div
          className="sc-grid"
          style={{
            gridTemplateColumns: `repeat(auto-fill, minmax(${compare ? 2 * size + 60 : size + 40}px, 1fr))`,
          }}
        >
          {scenes.map((scene) => (
            <figure
              key={scene}
              id={`scene-${scene}`}
              className="sc-illustration"
              style={{ margin: 0, scrollMarginTop: 76 }}
            >
              {compare ? (
                <div className="sc-row" style={{ gap: 0, borderRadius: 14, overflow: 'hidden' }}>
                  {(['light', 'dark'] as const).map((mode) => (
                    <ThemedFrame key={mode} mode={mode}>
                      <div style={{ background: 'var(--finapp-background)', padding: 8 }}>
                        <Illustration scene={scene} size={size} backdrop={backdrop} />
                      </div>
                    </ThemedFrame>
                  ))}
                </div>
              ) : (
                <Illustration scene={scene} size={size} backdrop={backdrop} />
              )}
              <figcaption>
                <code>{scene}</code>
              </figcaption>
            </figure>
          ))}
        </div>
        <CodeBlock
          code={`import { Illustration } from '@finapp/ui/illustrations';

<Illustration scene="splitBill" size={160} />
// Native: the same import resolves to react-native-svg.`}
        />
      </Section>

      <Section
        id="roles"
        title="Colour roles"
        description="Scenes reference roles, never colours. On the web each role is a CSS variable from the ThemeProvider; native resolves the same roles from useTheme().tokens."
      >
        <div
          className="sc-grid"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}
        >
          {Object.entries(illustrationCssPalette)
            .filter(([, value]) => value !== 'none')
            .map(([role, value]) => (
              <div key={role} className="sc-swatch">
                <span className="sc-swatch__chip" style={{ background: value }} />
                <strong>{role}</strong>
                <code>{value}</code>
              </div>
            ))}
        </div>
      </Section>

      <Section
        id="coin"
        title="Brand coin"
        description="@finapp/ui/coin renders the engraved coin with WebGL (and Expo GLView on native). Drag to spin it."
      >
        <div className="sc-panel" style={{ display: 'grid', placeItems: 'center' }}>
          <CoinCanvas size={260} />
        </div>
        <CodeBlock
          code={`import { createCoinRenderer } from '@finapp/ui/coin';
import { advanceCoinSpin, applyCoinDrag, createCoinFloat } from '@finapp/ui/coin/motion';

const renderer = createCoinRenderer(canvas.getContext('webgl'));
renderer.render(float.sample(seconds), canvas.width, canvas.height, interaction);`}
        />
      </Section>

      <Section
        id="avatars"
        title="Avatar set"
        description={`${AVATARS.length} bundled avatars (AV0 to AV100). Avatar picks a low, medium or high resolution file from its size.`}
      >
        <div className="sc-avatar-grid">
          {AVATARS.map((id) => (
            <div key={id} className="sc-stack" style={{ gap: 4, justifyItems: 'center' }}>
              <Avatar initials={id} avatarId={id} size={48} label={`Avatar ${id}`} />
              <code className="sc-subtle" style={{ fontSize: 10.5 }}>
                {id}
              </code>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
