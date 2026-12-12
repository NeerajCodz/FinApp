import { describe, expect, it } from 'vitest';
import {
  CHROME_SCROLL_SAFETY_MARGIN_PX,
  computeChromeScrollOffsets,
} from '../../packages/ui/src/finance/web/FinanceWorkspace';

describe('computeChromeScrollOffsets', () => {
  it('returns safety margin defaults when no chrome elements are visible', () => {
    expect(computeChromeScrollOffsets([], 800)).toEqual({
      top: CHROME_SCROLL_SAFETY_MARGIN_PX,
      bottom: CHROME_SCROLL_SAFETY_MARGIN_PX,
    });
  });

  it('ignores hidden elements with zero width or height', () => {
    expect(
      computeChromeScrollOffsets(
        [
          { region: 'top', rect: { top: 0, bottom: 0, width: 0, height: 0 } },
          { region: 'bottom', rect: { top: 800, bottom: 800, width: 0, height: 0 } },
        ],
        800,
      ),
    ).toEqual({
      top: CHROME_SCROLL_SAFETY_MARGIN_PX,
      bottom: CHROME_SCROLL_SAFETY_MARGIN_PX,
    });
  });

  it('measures desktop UpdateBanner, FinaiLauncher, and floating add button', () => {
    const offsets = computeChromeScrollOffsets(
      [
        // UpdateBanner fixed at top: 12px, height: 44px -> bottom: 56px
        { region: 'top', rect: { top: 12, bottom: 56, width: 340, height: 44 } },
        // .add button fixed at bottom: 30px, height: 68px -> top: 702px on 800px viewport
        { region: 'bottom', rect: { top: 702, bottom: 770, width: 68, height: 68 } },
        // FinaiLauncher fixed at bottom: 112px, height: 52px -> top: 636px on 800px viewport
        { region: 'bottom', rect: { top: 636, bottom: 688, width: 52, height: 52 } },
      ],
      800,
    );

    expect(offsets).toEqual({
      top: 56 + CHROME_SCROLL_SAFETY_MARGIN_PX,
      bottom: 800 - 636 + CHROME_SCROLL_SAFETY_MARGIN_PX,
    });
  });

  it('adapts when UpdateBanner wraps to multiple lines at 200% text zoom', () => {
    const offsets = computeChromeScrollOffsets(
      [{ region: 'top', rect: { top: 12, bottom: 118.4, width: 358, height: 106.4 } }],
      844,
    );

    expect(offsets.top).toBe(119 + CHROME_SCROLL_SAFETY_MARGIN_PX);
  });

  it('measures mobile nav and mobile FinaiLauncher on 390x844 viewport', () => {
    const offsets = computeChromeScrollOffsets(
      [
        // MobileFinanceNav fixed at bottom: 0, height: 64px -> top: 780px
        { region: 'bottom', rect: { top: 780, bottom: 844, width: 390, height: 64 } },
        // FinaiLauncher fixed at bottom: 80px, height: 48px -> top: 716px
        { region: 'bottom', rect: { top: 716, bottom: 764, width: 48, height: 48 } },
      ],
      844,
    );

    expect(offsets).toEqual({
      top: CHROME_SCROLL_SAFETY_MARGIN_PX,
      bottom: 844 - 716 + CHROME_SCROLL_SAFETY_MARGIN_PX,
    });
  });
});
