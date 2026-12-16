"""Exercise the real Android UI and inspect its saved data without injecting state."""
import json
from pathlib import Path
import re
import shlex
import subprocess
import sys
import time
from xml.etree import ElementTree

import uiautomator2 as u2

OUT = Path(sys.argv[1])
PROGRAM = json.loads((Path(__file__).resolve().parents[2] / "program.json").read_text())
PKG = "com.ashuky.gymcoachapp"
LOG = "Log set ✓"
SKIP = "Skip →"
OUTAGE = OUT / "outage"
REQUESTS = OUT / "requests.jsonl"


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=15)


def wait(read, message, seconds=18):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = read()
        if result:
            return result
        time.sleep(.25)
    raise AssertionError(message)


def saved(key="gym_state"):
    # Let SQLite hold a read lock. Copying a live DB file can mix two writes.
    query = f"SELECT value FROM catalystLocalStorage WHERE key='{key}'"
    raw = adb("shell", "run-as", PKG, "sqlite3", "-readonly", "-cmd",
              shlex.quote(".timeout 3000"), "databases/RKStorage", shlex.quote(query))
    return json.loads(raw) if raw.strip() else None


def snapshot(name):
    print("Checkpoint", name, flush=True)
    (OUT / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def nodes():
    return [n.attrib for n in ElementTree.fromstring(device.dump_hierarchy()).iter("node")]


def bounds(node):
    return tuple(map(int, re.findall(r"-?\d+", node["bounds"])))


def find(label, tree=None):
    for n in tree if tree is not None else nodes():
        if label in (n["text"], n["content-desc"]):
            return n


def visible(label, seconds=18):
    # On short screens, history and the countdown can push Log below the fold.
    # Scroll the real view, then require the same controls and bounds as usual.
    def locate():
        tree = nodes()
        item = find(label, tree)
        if label in (LOG, "Done") and any(n["scrollable"] == "true" for n in tree):
            if not item or bounds(item)[3] - bounds(item)[1] < 70:
                device.swipe(.5, .72, .5, .27, duration=.32)
                return None
        return item
    return wait(locate, f"Missing {label}", seconds)


def tap(node, twice=False):
    x, y, right, bottom = bounds(node)
    # The debug build can show a Metro warning across the bottom edge.
    point = ((x + right) // 2, y + (bottom-y) // (4 if LOG in node.values() else 2))
    if twice:
        device.double_click(*point)
    else:
        device.click(*point)


def press(label):
    tap(visible(label))


def check_layout(tree):
    controls = [bounds(find(k, tree)) for k in ("Easy", "OK", "Hard", LOG)]
    width, height = device.window_size()
    for i, (x, y, r, b) in enumerate(controls):
        assert 0 <= x < r <= width and 0 <= y < b <= height and b-y >= 40, controls
        for xx, yy, rr, bb in controls[:i]:
            assert r <= xx or rr <= x or b <= yy or bb <= y, controls


def dismiss_warning():
    # Only the React Native debug APK has this overlay.
    banner = find("Open debugger to view warnings.")
    if banner:
        _, top, _, bottom = bounds(banner)
        device.click(int(device.window_size()[0] * .925), (top + bottom)//2)
        wait(lambda: not find("Open debugger to view warnings."), "Metro overlay still present")


def start(day):
    visible("Start Workout")
    dismiss_warning()
    if not device(textStartsWith=f"Day {day} ·").exists:
        press("switch")
    assert device(textStartsWith=f"Day {day} ·").wait(timeout=5)
    press("Start Workout")
    visible(LOG)
    dismiss_warning()
    assert saved()["day"] == day


def reps():
    tree = nodes()
    fields = [n for n in tree if n["class"].endswith("EditText")]
    if fields[-1]["text"] in ("", "0"):
        tap([n for n in tree if n["content-desc"] == "+"][-1])
        wait(lambda: device(className="android.widget.EditText", text="1").exists,
             "Rep input did not increment")


def expect_count(count):
    def enough():
        state = saved()
        if state and len(state["sets"]) >= count:
            return state["sets"]
    rows = wait(enough, f"Expected {count} logged sets")
    assert len(rows) == count, rows
    return rows


def notification(title, action):
    if title == "Rest for ":
        device.open_notification()
        time.sleep(.8)

    def row():
        for n in ElementTree.fromstring(device.dump_hierarchy()).iter("node"):
            if n.get("resource-id", "").endswith("expandableNotificationRow"):
                items = [item.attrib for item in n.iter("node")]
                if any(i["text"].startswith(title) for i in items):
                    return items

    items = wait(row, f"Missing notification {title}")
    if not find(action, items):
        tap(next(n for n in items if n["resource-id"].endswith("expand_button")))
    button = visible(action)
    snapshot("notification-" + action.split()[-1].replace("→", "skip"))
    if title == "Rest for ":
        # Android replaces the action views on each countdown tick. Use the
        # middle of a stable second so the tap cannot hit the row beneath.
        counter = device(textStartsWith=title, resourceId="android:id/title")
        previous = counter.get_text(timeout=3)
        deadline = time.monotonic() + 6
        while counter.get_text(timeout=3) == previous:
            assert time.monotonic() < deadline, "Countdown stalled"
            time.sleep(.03)
        time.sleep(.27)
    # Send one touchscreen event without another slow hierarchy read.
    x, y, right, bottom = bounds(button)
    device.shell(f"input tap {(x+right)//2} {(y+bottom)//2}")


def collapse():
    adb("shell", "cmd", "statusbar", "collapse")
    visible(LOG)


def plan(day):
    blocks = {b["id"]: b for b in PROGRAM["blocks"]}
    for key in next(d["block_order"] for d in PROGRAM["days"] if d["id"] == day):
        block = blocks[key]
        items = [(ex, num) for ex in block["exercises"] for num in range(1, ex["sets"]+1)]
        if block["type"] == "superset":
            items.sort(key=lambda pair: pair[1])
        yield from items


def relaunch():
    adb("shell", "am", "force-stop", PKG)
    adb("shell", "am", "start", "-n", PKG + "/.MainActivity")


def diagnostics():
    log = adb("logcat", "-d", "-s", "ReactNativeJS").decode(errors="replace")
    assert not re.search(r"gymos:(watchdog|rest-stuck|crash)\]", log), "App reported a failure"
    return log


def verify_bell(log):
    # The timer and foreground notification can race. Each extra request
    # must be suppressed, and the audio engine must start exactly once.
    events = [line for line in log.splitlines() if "gymos:play-bell]" in line]
    requests = sum("invoked" in line for line in events)
    blocked = sum("already playing, skip duplicate" in line for line in events)
    started = sum("sound created+playing" in line for line in events)
    assert started == 1 and requests == 1 + blocked, (requests, blocked, started)


def requests():
    if not REQUESTS.exists():
        return []
    return [json.loads(line) for line in REQUESTS.read_text().splitlines()]


def summary(day, expected):
    visible("Session Complete")
    snapshot(day + "-summary")
    history = saved("gym_history")
    assert len(history) == (1 if day == "A" else 2)
    session = history[-1]
    assert session["day"] == day and not saved()
    verify_sets(session["sets"], expected)
    uid = session["date"]
    if day == "A":
        wait(lambda: any(r["failed"] for r in requests()), "Missing failed upload")
        assert uid not in (saved("gym_synced_dates") or [])
        OUTAGE.unlink()
        press("Sync to Google Sheets")
        visible("Synced!")
        press("OK")
    wait(lambda: uid in (saved("gym_synced_dates") or []), "Sync did not complete")
    press("Sync to Google Sheets")
    visible("Already synced")
    press("OK")
    successes = [r["payload"] for r in requests() if not r["failed"]]
    assert len(successes) == len(history)
    rows = successes[-1]["rows"]
    assert [(r[1], r[2], r[9]) for r in rows] == expected
    assert all(r[4] == 1 and r[7] == "No" and r[8] == day for r in rows)
    assert successes[-1]["sessions"] == [{"id": uid, "rows": [r+[uid] for r in rows]}]
    press("Done")
    visible("Start Workout")


def verify_sets(rows, expected):
    actual = [(s["exercise_id"], s["set_num"], s["feel"]) for s in rows]
    assert actual == expected, (actual, expected)
    assert all(s["reps"] == 1 and not s["skipped"] for s in rows)


def exercise_title(name):
    # Logging and undo can leave the viewport at the bottom of the form.
    if not find(name) and device(scrollable=True).exists:
        device.swipe(.5, .27, .5, .72, duration=.32)
    visible(name)


def workout(day):
    start(day)
    steps = list(plan(day))
    assert len(steps) == 29
    expected = []
    for index, (exercise, num) in enumerate(steps):
        name = exercise["name"]
        print(day, index+1, name, num, flush=True)
        exercise_title(name)
        if day == "A" and exercise["id"] == "assisted_pullups" and num == 3:
            # Switch away and back without logging. The next iteration must
            # still present bench set 3 after this pull-up set.
            press(SKIP)
            wait(lambda: not find(SKIP), "Rest did not end")
            press("Incline Bench")
            exercise_title("Incline Bench Press 30°")
            press("Pull-ups")
            exercise_title(name)
            verify_sets(saved()["sets"], expected)
            snapshot("switch-back")
        visible(LOG)
        check_layout(nodes())
        if index == 0:
            snapshot(day + "-first")
            press(LOG)
            visible("Rating required — choose Easy, OK, or Hard.")
            assert not saved()["sets"]
        reps()
        final = index == len(steps)-1
        if day == "A" and final:
            OUTAGE.touch()
        if day == "A" and (index == 2 or final):
            notification("Rest for ", "Skip rest →")
            notification(f"{name} · Set {num}/", "🟡 Finish" if final else "🟡 Log")
            rating = "OK"
        else:
            rating = ("Easy", "OK", "Hard")[index % 3]
            press(rating)
            started = time.monotonic()
            tap(visible(LOG), twice=index == 0)
        expected.append((exercise["id"], num, rating.lower()))
        if final:
            summary(day, expected)
            return
        verify_sets(expect_count(index+1), expected)
        if day == "A" and index == 2:
            assert device(textStartsWith="Rest for ").wait(timeout=8), "Log closed the drawer"
            collapse()
        visible(SKIP)
        if day == "A" and index == 0:
            snapshot("rest")
            visible("Let's fucking go", seconds=70)
            assert time.monotonic() - started >= 44, "Rest ended early"
            snapshot("go")
            verify_bell(diagnostics())
        if day == "B" and index == 3:
            press(SKIP)
            wait(lambda: not find(SKIP), "Rest did not end")
            previous = saved()
            relaunch()
            visible(LOG, seconds=40)
            dismiss_warning()
            assert saved() == previous, "Workout changed on restart"
            snapshot("restored")


def alternatives():
    start("A")
    press("Come back later" if find("Come back later") else "Come back later →")
    snapshot("picker")
    press("Just come back later")
    press("Resume Assisted Pull-ups, 5 sets left")
    exercise_title("Assisted Pull-ups")
    reps()
    press("Easy")
    press(LOG)
    expect_count(1)
    visible(SKIP)
    press(SKIP)
    press("Undo set" if find("Undo set") else "↩ Undo set")
    exercise_title("Assisted Pull-ups")
    wait(lambda: not saved()["sets"], "Undo did not remove the set")
    press("Incline Bench")
    exercise_title("Incline Bench Press 30°")
    press("Pull-ups")
    exercise_title("Assisted Pull-ups")
    state = saved()
    assert not state.get("waiting_exercises") and not state.get("return_cursor")
    press("Come back later" if find("Come back later") else "Come back later →")
    device(descriptionStartsWith="Swap in Lateral Raises").click(timeout=10)
    exercise_title("Lateral Raises (standing)")
    snapshot("swapped")
    press("Skip exercise")
    exercise_title("Incline Bench Press 30°")
    rows = expect_count(1)
    assert all(s["skipped"] and s["exercise_id"] == "lateral_raises" for s in rows)


if __name__ == "__main__":
    serial = adb("get-serialno").decode().strip()
    if not serial.startswith("emulator-") or not __debug__:
        sys.exit("Requires a disposable emulator and enabled assertions")
    assert adb("shell", "getprop", "ro.build.version.sdk").strip() == b"37"
    device = u2.connect(serial)
    try:
        for day in ("A", "B"):
            workout(day)
        alternatives()
        diagnostics()
        print("PASS Android workout QA")
    except Exception:
        snapshot("failure")
        (OUT / "failure.xml").write_text(device.dump_hierarchy())
        raise
    finally:
        OUTAGE.unlink(missing_ok=True)
