export type Side = 'top' | 'bottom';

export type ScreenMode = 'portrait_up' | 'portrait_down';

export type TopEditStrategy =
  { kind: 'invert_screen' } | { kind: 'upright_sheet' };

export function resolveTopEditStrategy(
  supportsPortraitDown: boolean,
): TopEditStrategy {
  return supportsPortraitDown
    ? { kind: 'invert_screen' }
    : { kind: 'upright_sheet' };
}

export function panelRotationDeg(side: Side, screenMode: ScreenMode): 0 | 180 {
  if (screenMode === 'portrait_down') {
    return side === 'top' ? 0 : 180;
  }
  return side === 'top' ? 180 : 0;
}

export function overlayRotationDeg(
  openedFrom: Side,
  screenMode: ScreenMode,
): 0 | 180 {
  return panelRotationDeg(openedFrom, screenMode);
}

/**
 * Closes the top-half inline editor whenever the screen returns from
 * `portrait_down` to `portrait_up` (for example, on app backgrounding), so a
 * 180-degree rotated input cannot remain open above an upright system keyboard.
 */
export function shouldCloseTopInlineEditor(
  side: Side,
  prevMode: ScreenMode,
  nextMode: ScreenMode,
): boolean {
  return (
    side === 'top' && prevMode === 'portrait_down' && nextMode === 'portrait_up'
  );
}
