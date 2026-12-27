"""Exercise the real Android UI and inspect its saved data without injecting state."""
import json
from io import BytesIO
from pathlib import Path
import re
import shlex
import subprocess
import sys
import time
from xml.etree import ElementTree

import uiautomator2 as u2
from PIL import Image, ImageChops

sys.path.insert(0, str(Path(__file__).resolve().parent))
from notification_shade import find_notification_row, notification_titles

OUT = Path(sys.argv[1])
PROGRAM = json.loads((Path(__file__).resolve().parents[2] / "program.json").read_text())
PKG = "com.ashuky.gymcoachapp"
LOG = "Log set ✓"
SKIP = "Skip →"
GO = "Let's fucking go"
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
    path = OUT / f"{name}.png"
    path.write_bytes(adb("exec-out", "screencap", "-p"))
    return path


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


LOG_CONTROLS = ("Easy", "OK", "Hard", LOG)


def check_layout(tree, labels=LOG_CONTROLS):
    width, height = device.window_size()
    controls = {}
    for label in labels:
        node = find(label, tree)
        assert node, f"Missing layout control: {label}"
        x, y, r, b = bounds(node)
        assert 0 <= x < r <= width and 0 <= y < b <= height and b-y >= 40, (label, node)
        for other, (xx, yy, rr, bb) in controls.items():
            assert r <= xx or rr <= x or b <= yy or bb <= y, (label, other, controls)
        controls[label] = (x, y, r, b)


def wait_for_profile_picker():
    # A cold API 37 emulator can put an Android System UI dialog over Gymos.
    # Only wait for these Android processes. Never acknowledge a Gymos ANR.
    def ready():
        tree = nodes()
        title = find("System UI isn't responding", tree) or find("Pixel Launcher isn't responding", tree)
        if title and title.get("resource-id") == "android:id/alertTitle" and title["package"] == "android":
            button = find("Wait", tree)
            if button and button.get("resource-id") == "android:id/aerr_wait" and button["package"] == "android":
                return button
        return find("Profile 1", tree)

    for attempt in range(3):
        target = wait(ready, "Missing profile picker")
        if target.get("resource-id") != "android:id/aerr_wait":
            break
        snapshot(f"android-system-ui-busy-{attempt}")
        tap(target)
        time.sleep(.5)
    visible("Profile 1")
    dismiss_warning()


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


def shade_is_open():
    xml = shade_hierarchy()
    return "com.android.systemui:id/dismiss_text" in xml or ">Clear all<" in xml


def open_shade():
    # A second open_notification() swipe can dismiss an already-open shade
    # and send the next tap to the app instead of Skip rest.
    if shade_is_open():
        return
    device.open_notification()
    wait(shade_is_open, "Notification shade did not open", seconds=5)


def shade_hierarchy():
    return device.dump_hierarchy()


def notification(title, action):
    # The GO lookup used to assume Skip rest left the shade open. A missed
    # tap can close it, and the rest notification re-posts every second.
    open_shade()

    def action_button():
        # A countdown repost can collapse the row again. Re-read this notification
        # on every attempt and never toggle a row that is already expanding.
        items = find_notification_row(shade_hierarchy(), title)
        if not items:
            open_shade()
            return None
        button = find(action, items)
        if button:
            return button
        expand = next((n for n in items if n["resource-id"].endswith("expand_button")
                       and n["content-desc"] == "Expand"), None)
        if expand:
            tap(expand)

    missing = f"Missing {action} for {title}; shade shows {notification_titles(shade_hierarchy())}"
    wait(action_button, missing)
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

    def tap_action():
        tap(wait(action_button, missing))

    tap_action()

    def advanced():
        open_shade()
        return not find_notification_row(shade_hierarchy(), title)

    try:
        wait(advanced, f"Notification {title} still posted after {action}", seconds=8)
    except AssertionError:
        tap_action()
        wait(advanced, f"Notification {title} still posted after {action}", seconds=8)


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


def verify_bell():
    # The next exercise can render before the emulator finishes loading audio.
    def playback_events():
        events = [line for line in diagnostics().splitlines() if "gymos:play-bell]" in line]
        if any("sound created+playing" in line for line in events):
            return events

    events = wait(playback_events, "Rest bell did not start", seconds=3)
    # The timer and foreground notification can race. Each extra request
    # must be suppressed, and the audio engine must start exactly once.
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
            visible(GO)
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
            if final:
                # Finish opens the summary. The post-tap shade check leaves
                # the notification drawer covering that screen.
                adb("shell", "cmd", "statusbar", "collapse")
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
            visible(GO, seconds=70)
            assert time.monotonic() - started >= 44, "Rest ended early"
            snapshot("go")
            verify_bell()
        if day == "B" and index == 3:
            press(SKIP)
            wait(lambda: not find(SKIP), "Rest did not end")
            visible(GO)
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


def check_status_icons(path, dpi):
    # Check both ends of the status bar, away from the camera and app content.
    # Count dark pixels instead of matching a particular time or signal level.
    with Image.open(path) as image:
        width, _ = image.size
        edge = width // 5
        for side, x in (("clock", 0), ("indicators", width - edge)):
            strip = image.crop((x, 0, x + edge, round(28 * dpi / 160))).convert("L")
            histogram = strip.histogram()
            assert sum(histogram[:100]) >= 80, f"{path.name}: faint or missing {side}"
            assert sum(histogram[200:]) > strip.width * strip.height / 2, path.name


def partner_setup(dpi=None):
    # Only clear the package on this job's disposable emulator.
    assert adb("shell", "pm", "clear", PKG).strip() == b"Success"
    adb("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
    relaunch()
    visible("Partner", seconds=40)
    dismiss_warning()
    if dpi:
        check_layout(nodes(), ("Profile 1", "Partner"))
        check_status_icons(snapshot(f"s25-{dpi}-profiles"), dpi)
    press("Partner")
    press("Continue as Partner")
    if dpi:
        visible("Keep on this phone for now")
        check_layout(nodes(), ("Backup code", "Connect Google Sheet", "Keep on this phone for now"))
        check_status_icons(snapshot(f"s25-{dpi}-setup"), dpi)
    press("Keep on this phone for now")
    visible("Start Workout", seconds=40)
    dismiss_warning()


def check_log_button(dpi):
    # Inspect before visible(LOG) has a chance to scroll the button into view.
    tree = nodes()
    check_layout(tree)
    button = next(n for n in tree if n["resource-id"].endswith("log-result"))
    _, y, _, bottom = bounds(button)
    assert bottom <= 2340 - round(48 * dpi / 160) and bottom - y >= 42 * dpi / 160, button


def check_demo_motion():
    # Sample only the movement, excluding the pulsing text and the border.
    demo = next(n for n in nodes() if n["resource-id"].endswith("exercise-demo"))
    x, y, right, bottom = bounds(demo)
    def frame():
        return Image.open(BytesIO(adb("exec-out", "screencap", "-p"))).convert("RGB").crop(
            (x+70, y+20, right-70, bottom-20))
    def moving():
        before = frame()
        time.sleep(.45)
        diff = ImageChops.difference(before, frame()).convert("L")
        return sum(diff.histogram()[40:]) > 500
    wait(moving, "Static exercise demonstration", seconds=15)


def second_profile(dpi=None):
    partner_setup(dpi)
    if dpi:
        check_layout(nodes(), ("Start Workout", "Connect Google Sheet"))
        snapshot(f"s25-{dpi}-home")
    press("Start Workout")
    visible(LOG)
    exercise_title("Incline Chest Press 15°")
    if dpi:
        check_layout(nodes(), ("Kg each", "Reps", *LOG_CONTROLS))
        check_demo_motion()
    snapshot(f"s25-{dpi}-press" if dpi else "second-profile")
    if dpi:
        # Return to the runner's reduced-motion mode after verifying video.
        # Continuous frame changes slow down UI Automator's idle detection.
        adb("shell", "settings", "put", "global", "transition_animation_scale", "0")
    press("OK")
    press(LOG)
    exercise_title("Goblet Squat")
    visible(SKIP)
    first = saved("partner:gym_state")["sets"][0]
    assert first["weight"] == 14 and first["reps"] == 8
    assert saved("gym_state") is None and saved("gym_history") is None
    if dpi:
        check_layout(nodes(), ("Rest", SKIP, "Total (kg)", "Reps", *LOG_CONTROLS))
        snapshot(f"s25-{dpi}-rest")
        press(SKIP)
        visible(GO)
        check_layout(nodes(), ("Total (kg)", "Reps", *LOG_CONTROLS))
        snapshot(f"s25-{dpi}-squat")
        press("OK")
        press(LOG)
        exercise_title("Incline Chest Press 15°")
        visible("Rest")
        check_log_button(dpi)
        press(SKIP)
        visible(GO)
        check_log_button(dpi)
        snapshot(f"s25-{dpi}-set2")
    relaunch()
    visible(LOG, seconds=40)
    exercise_title("Incline Chest Press 15°" if dpi else "Goblet Squat")
    if dpi:
        dismiss_warning()
        check_layout(nodes())


def skip_to(name):
    press("Skip exercise")
    exercise_title(name)


def check_running_timer(max_seconds):
    visible("Timer running")
    dismiss_warning()
    tree = nodes()
    # Exclude Android's own clock, which can also have an m:ss label.
    clocks = [n["text"] for n in tree if n["package"] == PKG and re.fullmatch(r"\d+:\d\d", n["text"])]
    assert len(clocks) == 1, clocks
    assert not find("Rest", tree)
    minutes, seconds = map(int, clocks[0].split(":"))
    assert 0 < 60 * minutes + seconds <= max_seconds and seconds < 60, clocks
    check_layout(tree, (clocks[0], "Reset timer", "Timer running"))


def s25_day_b(dpi):
    partner_setup()
    press("switch")
    visible("Day B · Lunges")
    press("Start Workout")
    exercise_title("Incline Chest Press 15°")
    skip_to("Lunges")
    check_layout(nodes(), ("Total (kg)", "Reps per leg", *LOG_CONTROLS))
    snapshot(f"s25-{dpi}-lunges")
    # Skip advances a single set in a superset and the full exercise for solos.
    for _ in range(2):
        skip_to("Incline Chest Press 15°")
        skip_to("Lunges")
    for name, tag in (("Machine Hip Thrust", "hip-thrust"), ("Lat Pulldown", "pulldown")):
        skip_to(name)
        check_layout(nodes(), ("Weight (kg)", "Reps", *LOG_CONTROLS))
        snapshot(f"s25-{dpi}-{tag}")
    skip_to("Mat Abs")
    press("Start 1:00")
    check_running_timer(60)
    deadline = saved("partner:gym_state")["timed_until"]
    snapshot(f"s25-{dpi}-abs")
    relaunch()
    visible("Reset timer", seconds=40)
    check_running_timer(60)
    assert saved("partner:gym_state")["timed_until"] == deadline
    snapshot(f"s25-{dpi}-resumed")
    press("Reset timer")
    visible("Start 1:00")
    skip_to("Skull Crushers")
    check_layout(nodes(), ("Kg each", "Reps", *LOG_CONTROLS))
    snapshot(f"s25-{dpi}-skull")
    for _ in range(2):
        skip_to("Mat Abs")
        skip_to("Skull Crushers")
    skip_to("Walking")
    log_walk(dpi)


def log_walk(dpi):
    visible("Log walk ✓")
    assert not find("Start 20:00") and not saved("partner:gym_state").get("timed_until")
    for label, value in (("Minutes", "22"), ("Seconds", "34"), ("Km", "1.85")):
        field = device(className="android.widget.EditText", description=label)
        field.click(timeout=10)
        wait(lambda: field.exists and field.info["focused"], f"Cannot enter {label}")
        field.set_text(value, timeout=10)
        wait(lambda: field.get_text() == value, f"Cannot save {label}")
    snapshot(f"s25-{dpi}-entry")
    if "mInputShown=true" in adb("shell", "dumpsys", "input_method").decode():
        device.press("back")
    visible("Log walk ✓")
    snapshot(f"s25-{dpi}-walk")
    press("Log walk ✓")
    visible("• Walking: 22:34 · 1.85 km")
    snapshot(f"s25-{dpi}-summary")


def check_display(width, height, dpi):
    size = adb("shell", "wm", "size").decode().strip()
    density = adb("shell", "wm", "density").decode().splitlines()
    print(f"Checking display: {size}, {density}", flush=True)
    wait(lambda: tuple(device.window_size()) == (width, height), f"Expected {width}x{height}")
    # Android omits the override line when the requested density is native.
    assert density[-1] in (f"Physical density: {dpi}", f"Override density: {dpi}"), density


def s25_layouts():
    # Last on this disposable emulator. Keep the original short-screen journey.
    adb("shell", "am", "force-stop", PKG)
    adb("shell", "wm", "size", "1080x2340")
    adb("shell", "cmd", "overlay", "enable-exclusive", "--category",
        "com.android.internal.systemui.navbar.threebutton")
    for dpi in (480, 420):
        adb("shell", "am", "force-stop", PKG)
        adb("shell", "settings", "put", "global", "transition_animation_scale", "1")
        adb("shell", "wm", "density", str(dpi))
        check_display(1080, 2340, dpi)
        second_profile(dpi)
        s25_day_b(dpi)
        print(f"PASS S25 layout at {dpi} dpi", flush=True)


if __name__ == "__main__":
    serial = adb("get-serialno").decode().strip()
    if not serial.startswith("emulator-") or not __debug__:
        sys.exit("Requires a disposable emulator and enabled assertions")
    assert adb("shell", "getprop", "ro.build.version.sdk").strip() == b"37"
    device = u2.connect(serial)
    try:
        check_display(1080, 1920, 400)
        wait_for_profile_picker()
        press("Profile 1")
        press("Continue as Profile 1")
        for day in ("A", "B"):
            workout(day)
        alternatives()
        second_profile()
        s25_layouts()
        diagnostics()
        print("PASS Android workout QA")
    except Exception:
        snapshot("failure")
        (OUT / "failure.xml").write_text(device.dump_hierarchy())
        raise
    finally:
        OUTAGE.unlink(missing_ok=True)
