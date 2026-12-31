"""Sign a reviewed compatibility release. Windows, pywin32 and cryptography."""
import argparse
import hashlib
import json
import os
from pathlib import Path

import win32crypt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

keyfile = Path(os.environ["LOCALAPPDATA"]) / "CTS-Release" / "qq-ed25519.dpapi"
base = Path(__file__).resolve().parents[1] / "public/qq-mcp"
parser = argparse.ArgumentParser()
parser.add_argument("--init", action="store_true")
parser.add_argument("--sequence", type=int)
parser.add_argument("--framework")
parser.add_argument("--archive", type=Path)
args = parser.parse_args()
if args.init:
    key = Ed25519PrivateKey.generate()
    keyfile.parent.mkdir(exist_ok=True)
    with keyfile.open("xb") as f:
        f.write(win32crypt.CryptProtectData(key.private_bytes_raw(), "CTS QQ publisher", None, None, None, 1))
    print(key.public_key().public_bytes_raw().hex())
    raise SystemExit

key = Ed25519PrivateKey.from_private_bytes(win32crypt.CryptUnprotectData(keyfile.read_bytes(), None, None, None, 1)[1])
if key.public_key().public_bytes_raw().hex() not in (base / "qq_manager.py").read_text("utf8"):
    parser.error("Wrong publishing key")
path = base / "release.json"
previous = json.loads(path.read_text("utf8"))["release"] if path.exists() else {}
if not args.sequence or args.sequence <= previous.get("sequence", 0):
    parser.error("Use a new increasing --sequence")
if args.framework or args.archive:
    if not args.framework or not args.archive or args.archive.name != f"NapCat-Framework-QCE-v{args.framework}.zip":
        parser.error("Supply --framework X.Y.Z and its verified --archive together")
    with args.archive.open("rb") as f:
        archive = hashlib.file_digest(f, "sha256").hexdigest()
    framework = {"version":args.framework, "sha256":archive}
else:
    framework = previous["framework"]
files = {name:hashlib.sha256((base/"v1"/name).read_bytes()).hexdigest()
         for name in ["qq_history.py","qq_send.py"]}
release = {"sequence":args.sequence, "framework":framework, "files":files}
signature = key.sign(json.dumps(release, sort_keys=True, separators=(",",":")).encode())
path.write_bytes((json.dumps({"release":release,"signature":signature.hex()},indent=2)+"\n").encode())
print("Review before publishing", path, framework)
