const { loggingScrollBottomPadding } = require('../loggingInsets');

test('logging scroll padding keeps Log set above the nav bar', () => {
  expect(loggingScrollBottomPadding(48, true)).toBe(60);
  expect(loggingScrollBottomPadding(24, true)).toBe(36);
  expect(loggingScrollBottomPadding(0, true)).toBe(60);
  expect(loggingScrollBottomPadding(undefined, true)).toBe(60);
  expect(loggingScrollBottomPadding(0, false)).toBe(12);
  expect(loggingScrollBottomPadding(34, false)).toBe(46);
});
