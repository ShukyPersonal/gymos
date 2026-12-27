"""Prepare only a disposable QA copy. Refuse unexpected endpoint definitions."""
from pathlib import Path
import re
import sys

root = Path(sys.argv[1]).resolve()
if root.name != "gymos-qa" or (root / ".git").exists():
    sys.exit("Use a disposable gymos-qa source copy.")
for name, key, route in (("storage", "SHEETS", "workouts"), ("logger", "LOGS", "logs"), ("backup", "PARTNER", "partner/")):
    path = root / "src" / f"{name}.js"
    text, count = re.subn(
        rf"^export const {key}_WEBHOOK = [^;\n]+;$",
        f"export const {key}_WEBHOOK = 'http://127.0.0.1:18512/{route}';",
        path.read_text(), flags=re.M)
    if count != 1:
        sys.exit(f"Refusing to launch with unknown {key} configuration")
    path.write_text(text)
for path in [root / 'App.js', root / 'index.js', *(root / 'src').glob('*.js')]:
    if 'script.google.com' in path.read_text() or 'AKfycb' in path.read_text():
        sys.exit(f"Live webhook found in {path.name}")
