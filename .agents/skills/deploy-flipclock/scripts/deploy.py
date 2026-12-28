#!/usr/bin/env python3
"""Build locally and manage the single HTML file served by Caddy."""
import argparse
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[4]
HOST = "flipclock.chucc.cn"
IP = "39.105.206.48"
WINDOWS_SSH = Path("/mnt/c/Windows/System32/OpenSSH/ssh.exe")
SSH = str(WINDOWS_SSH) if WINDOWS_SSH.exists() else "ssh"
REMOTE = [SSH, "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
          "-o", "ConnectTimeout=10", "aliyun"]

# The staging directory is outside the document root and on the same filesystem.
SWITCH = r"""
set -euo pipefail
previous=$1
target=$2
backups=/var/backups/flipclock
cd /var/www/flipclock
exec 9>/run/lock/flipclock-deploy.lock
flock -n 9
[[ -f index.html && ! -L index.html ]]
check() { echo "$1  $2" | sha256sum -c -; }
check "$previous" index.html
install -d -m 0700 "$backups"
stage=$(mktemp /var/www/.flipclock.XXXXXXXX)
trap 'if [[ -f $stage ]]; then unlink "$stage"; fi' EXIT
if [[ $3 == publish ]]; then
    cat > "$stage"
else
    cp "$backups/$target.html" "$stage"
fi
check "$target" "$stage"
chmod 0644 "$stage"
if [[ ! -e $backups/$previous.html ]]; then
    install -m 0600 index.html "$backups/$previous.html"
fi
check "$previous" "$backups/$previous.html"
check "$previous" index.html
mv -T "$stage" index.html
check "$target" index.html
"""


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build(tmp):
    for directory in ["src", "tests"]:
        shutil.copytree(ROOT / directory, tmp / directory)
    for name in ["index.html", "package.json", "package-lock.json", "vite.config.js",
                 "finish.mjs", "artifact.cjs", "THREE-LICENSE.txt"]:
        shutil.copyfile(ROOT / name, tmp / name)
    for args in (["ci", "--prefer-offline", "--no-audit", "--no-fund"], ["test"], ["run", "build"]):
        subprocess.run(["npm", *args], cwd=tmp, check=True)
    page, = (tmp / "dist").glob("*.html")
    data = page.read_bytes()
    if not data:
        raise SystemExit("Empty build")
    print("Built", page.name, digest(data), flush=True)
    return data


def verify(tmp, expected):
    curl = ["curl", "--noproxy", "*", "-fsS", "--connect-timeout", "10", "--max-time", "90"]
    redirect = output(*curl, "-o", "/dev/null", "-w", "%{http_code} %{redirect_url}", f"http://{HOST}/")
    if redirect != f"308 https://{HOST}/":
        raise SystemExit(f"Unexpected HTTP redirect {redirect}")
    dest = tmp / "public.html"
    result = output(*curl, "--compressed", "-o", dest, "-w", "%{http_code} %{remote_ip}", f"https://{HOST}/")
    actual = digest(dest.read_bytes())
    if result != f"200 {IP}" or actual != expected:
        raise SystemExit(f"Unexpected HTTPS response {result}, got {actual}, expected {expected}")
    print(f"Verified https://{HOST}/ {actual}", flush=True)


def main(tmp):
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["build", "verify", "publish", "rollback"], nargs="?", default="verify")
    parser.add_argument("sha", nargs="?")
    args = parser.parse_args()
    if args.action == "rollback":
        if not re.fullmatch("[0-9a-f]{64}", args.sha or ""):
            parser.error("rollback requires a full SHA-256")
    elif args.sha is not None:
        parser.error("only rollback takes a SHA-256")

    data = None
    if args.action in ("build", "publish"):
        data = build(tmp)
        if args.action == "build":
            return

    if f"hostname {IP}" not in output(SSH, "-T", "-G", "aliyun").splitlines():
        raise SystemExit(f"Check the SSH alias aliyun (expected {IP})")
    current = output(*REMOTE, "systemctl is-active --quiet caddy && sha256sum /var/www/flipclock/index.html").split()[0]
    if not re.fullmatch("[0-9a-f]{64}", current):
        raise SystemExit("Invalid live digest")
    print("Current", current, flush=True)
    verify(tmp, current)
    if args.action == "verify":
        return
    target = digest(data) if data else args.sha
    if current == target:
        print("Already live. No changes.")
        return

    import shlex
    command = shlex.join(["bash", "-c", SWITCH, "flipclock", current, target, args.action])
    subprocess.run([*REMOTE, command], input=data or b"", check=True)
    print("Previous release", current, flush=True)
    verify(tmp, target)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="flipclock-") as work:
        main(Path(work))
