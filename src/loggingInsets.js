// Gap between the Log set button and the navigation bar, on top of the inset.
export const SCROLL_BOTTOM_GAP = 12;

// Portrait navigation bar on Android (3-button, and the gesture inset zone).
// safe-area-context 5.6 reports bottom 0 on Pixel 10 / API 37 while the bar
// still covers the logging screen. 27dp of padding then leaves the button
// underneath both navigation modes.
export const ANDROID_NAV_FALLBACK = 48;

export function loggingScrollBottomPadding(bottomInset, android = false) {
  const reported = typeof bottomInset === 'number' && Number.isFinite(bottomInset) && bottomInset > 0
    ? bottomInset
    : 0;
  const inset = android && reported === 0 ? ANDROID_NAV_FALLBACK : reported;
  return inset + SCROLL_BOTTOM_GAP;
}
