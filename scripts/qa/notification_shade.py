"""Read workout notifications from an Android UI hierarchy dump."""
from xml.etree import ElementTree


def notification_rows(hierarchy):
    root = hierarchy if hasattr(hierarchy, "iter") else ElementTree.fromstring(hierarchy)
    rows = []
    for node in root.iter("node"):
        if node.get("resource-id", "").endswith("expandableNotificationRow"):
            rows.append([item.attrib for item in node.iter("node")])
    return rows


def find_notification_row(hierarchy, title):
    for items in notification_rows(hierarchy):
        if any((item.get("text") or "").startswith(title) for item in items):
            return items
    return None


def notification_titles(hierarchy):
    titles = []
    for items in notification_rows(hierarchy):
        for item in items:
            if item.get("resource-id") == "android:id/title" and item.get("text"):
                titles.append(item["text"])
                break
    return titles


def shade_is_open(hierarchy):
    # Clear all sits below the fold when System UI posts extra rows, so an
    # open shade can lack that footer. The stack scroller is the shade itself.
    xml = hierarchy if isinstance(hierarchy, str) else ElementTree.tostring(hierarchy, encoding="unicode")
    return (
        "com.android.systemui:id/notification_stack_scroller" in xml
        or "com.android.systemui:id/scrim_notifications" in xml
        or "com.android.systemui:id/dismiss_text" in xml
        or ">Clear all<" in xml
    )
