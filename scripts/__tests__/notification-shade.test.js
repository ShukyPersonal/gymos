const { spawnSync } = require('child_process');
const path = require('path');

function inspect(xml, title) {
  const script = `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(__dirname, '..', 'qa'))})
from notification_shade import find_notification_row, notification_titles, shade_is_open
xml = sys.stdin.read()
title = sys.argv[1]
row = find_notification_row(xml, title)
print(json.dumps({
  "found": bool(row),
  "titles": notification_titles(xml),
  "open": shade_is_open(xml),
  "action": None if not row else next((item.get("text") for item in row if item.get("text") == "Skip rest →" or (item.get("text") or "").endswith("Log") or (item.get("text") or "").endswith("Finish")), None),
}))
`;
  const result = spawnSync('python3', ['-c', script, title], {
    input: xml,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'python helper failed');
  }
  return JSON.parse(result.stdout);
}

const restShade = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node text="" resource-id="com.android.systemui:id/notification_stack_scroller">
    <node text="" resource-id="com.android.systemui:id/expandableNotificationRow">
      <node text="Rest for 55 seconds" resource-id="android:id/title" />
      <node text="Skip rest →" resource-id="android:id/action0" />
    </node>
  </node>
</hierarchy>`;

const goShade = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node text="" resource-id="com.android.systemui:id/expandableNotificationRow">
    <node text="Walking Lunges · Set 3/3" resource-id="android:id/title" />
    <node text="🟡 Finish" resource-id="android:id/action0" />
  </node>
</hierarchy>`;

const closedShade = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node text="Skip →" resource-id="" package="com.ashuky.gymcoachapp" />
</hierarchy>`;

test('finds a posted rest notification and its skip action', () => {
  expect(inspect(restShade, 'Rest for ')).toEqual({
    found: true,
    titles: ['Rest for 55 seconds'],
    open: true,
    action: 'Skip rest →',
  });
});

test('an open shade without a visible Clear all footer still counts as open', () => {
  const xml = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node text="" resource-id="com.android.systemui:id/scrim_notifications" />
  <node text="" resource-id="com.android.systemui:id/notification_stack_scroller">
    <node text="" resource-id="com.android.systemui:id/expandableNotificationRow">
      <node text="Notification cooldown is now on" resource-id="android:id/title" />
    </node>
    <node text="" resource-id="com.android.systemui:id/expandableNotificationRow">
      <node text="Assisted Pull-ups · Set 2/5" resource-id="android:id/title" />
    </node>
  </node>
</hierarchy>`;
  expect(inspect(xml, 'Assisted Pull-ups · Set 2/')).toEqual({
    found: true,
    titles: ['Notification cooldown is now on', 'Assisted Pull-ups · Set 2/5'],
    open: true,
    action: null,
  });
});

test('does not treat a still-posted rest notification as the next set', () => {
  expect(inspect(restShade, 'Walking Lunges · Set 3/')).toEqual({
    found: false,
    titles: ['Rest for 55 seconds'],
    open: true,
    action: null,
  });
});

test('finds the GO notification only after the app posts that title', () => {
  expect(inspect(goShade, 'Walking Lunges · Set 3/')).toEqual({
    found: true,
    titles: ['Walking Lunges · Set 3/3'],
    open: false,
    action: '🟡 Finish',
  });
});

test('a closed shade is not evidence that the workout notification exists', () => {
  expect(inspect(closedShade, 'Assisted Pull-ups · Set 2/')).toEqual({
    found: false,
    titles: [],
    open: false,
    action: null,
  });
});
