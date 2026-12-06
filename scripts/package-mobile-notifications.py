#!/usr/bin/env python3
"""Update only the worker and release metadata in an existing hosting package.

This preserves newer frontend work that has shipped independently of this checkout.
Usage: python3 scripts/package-mobile-notifications.py BASE.zip OUTPUT.zip
"""
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile


def package(source: Path, destination: Path) -> None:
    template = (Path(__file__).resolve().parents[1] / "apps/web/scripts/service-worker.js").read_text()
    with zipfile.ZipFile(source) as original:
        previous = original.read("sw.js").decode()
        values = {}
        for name in ("BASE", "FILES", "PRECACHE"):
            match = re.search(rf"^const {name} = (.+);$", previous, re.M)
            if not match:
                raise ValueError(f"Missing worker build constant: {name}")
            values[name] = json.loads(match.group(1))
        digest = hashlib.sha256()
        digest.update(template.encode())
        digest.update(values["BASE"].encode())
        for path in values["FILES"]:
            digest.update(original.read(path.removeprefix(values["BASE"])))
        values["VERSION"] = digest.hexdigest()[:16]
        worker = template
        for name, value in values.items():
            worker = worker.replace(f"__{name}__", json.dumps(value, separators=(",", ":")))
        release = json.loads(original.read("release.json"))
        release.update(release="mobile-notification-details-0.15.17", notificationDetailsVersion=1, notificationDirectTargets=2, phonePushEventQueue=1)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_DEFLATED) as output:
            for entry in original.infolist():
                data = worker.encode() if entry.filename == "sw.js" else (json.dumps(release, indent=2) + "\n").encode() if entry.filename == "release.json" else original.read(entry.filename)
                output.writestr(entry, data)
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(destination) as output:
        assert original.namelist() == output.namelist()
        for name in original.namelist():
            if name not in ("sw.js", "release.json"):
                assert original.read(name) == output.read(name), name
        assert output.testzip() is None
    print(f"Created {destination} ({destination.stat().st_size} bytes); all existing app assets preserved.")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    package(Path(sys.argv[1]), Path(sys.argv[2]))
