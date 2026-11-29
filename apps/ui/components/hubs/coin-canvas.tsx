'use client';

import React from 'react';
import { createCoinRenderer, type CoinInteraction } from '@finapp/ui/coin';
import {
  advanceCoinSpin,
  applyCoinDrag,
  createCoinFloat,
  releaseCoinMomentum,
  stopCoinMomentum,
  type CoinAngularVelocity,
} from '@finapp/ui/coin/motion';

/**
 * The brand coin from @finapp/ui/coin: WebGL, drag to spin with momentum, arrow keys to turn.
 * A trimmed version of the web app's CoinLogo (no WebGPU path or image fallback).
 */
export function CoinCanvas({ size = 240 }: { size?: number }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [supported, setSupported] = React.useState(true);
  const interaction = React.useRef<CoinInteraction>({
    rotationX: -0.2,
    rotationY: 0.5,
    lightX: 0,
    lightY: 0,
  });
  const velocity = React.useRef<CoinAngularVelocity>({ x: 0, y: 0.9 });
  const drag = React.useRef<{ id: number; x: number; y: number; time: number } | null>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl', { antialias: true, alpha: true });
    if (!canvas || !gl) {
      setSupported(false);
      return;
    }
    const renderer = createCoinRenderer(gl);
    const float = createCoinFloat();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let frame = 0;
    let last = performance.now();
    const start = last;
    const loop = (now: number) => {
      const ratio = window.devicePixelRatio || 1;
      const width = Math.round(canvas.clientWidth * ratio);
      const height = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (!drag.current && !reduced) {
        advanceCoinSpin(interaction.current, velocity.current, (now - last) / 1000);
      }
      last = now;
      renderer.render(
        reduced ? 0 : float.sample((now - start) / 1000),
        width,
        height,
        interaction.current,
      );
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      renderer.dispose();
    };
  }, []);

  if (!supported) {
    return <p className="sc-muted">WebGL is unavailable in this browser.</p>;
  }

  return (
    <div
      role="img"
      aria-label="FinApp coin. Drag or use the arrow keys to spin it."
      tabIndex={0}
      style={{ width: size, height: size, cursor: 'grab', touchAction: 'none' }}
      onPointerDown={(event) => {
        stopCoinMomentum(velocity.current);
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
        };
      }}
      onPointerMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        interaction.current.lightX = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
        interaction.current.lightY = 1 - ((event.clientY - bounds.top) / bounds.height) * 2;
        const current = drag.current;
        if (current?.id !== event.pointerId) return;
        applyCoinDrag(
          interaction.current,
          velocity.current,
          event.clientX - current.x,
          event.clientY - current.y,
          (event.timeStamp - current.time) / 1000,
        );
        drag.current = { ...current, x: event.clientX, y: event.clientY, time: event.timeStamp };
      }}
      onPointerUp={(event) => {
        const current = drag.current;
        if (current?.id !== event.pointerId) return;
        releaseCoinMomentum(velocity.current, (event.timeStamp - current.time) / 1000);
        drag.current = null;
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.25 : 0.1;
        if (event.key === 'ArrowLeft') interaction.current.rotationY -= step;
        else if (event.key === 'ArrowRight') interaction.current.rotationY += step;
        else if (event.key === 'ArrowUp') interaction.current.rotationX -= step;
        else if (event.key === 'ArrowDown') interaction.current.rotationX += step;
        else return;
        event.preventDefault();
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
