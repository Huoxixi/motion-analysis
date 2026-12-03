"""Exercise standalone HTTP inference, account isolation, and rollback on Linux."""
import argparse
from contextlib import contextmanager
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlencode

from activate import select_release

ORIGIN = "https://motion.test"
PORT = 18521
REVISION = "2579d4b3dbbf6d50"


class Client:
    def __init__(self):
        self.account = self.cookie = None

    def request(self, route, status=200, *, body=None, fields=None, content_type="application/json", **extra):
        headers = {"Host": "motion.test", "X-Forwarded-Proto": "https"}
        if self.cookie:
            headers["Cookie"] = self.cookie
        if self.account:
            headers["X-Motion-Account"] = self.account
        if fields is not None:
            body = urlencode(fields).encode()
            content_type = "application/x-www-form-urlencoded"
        if body is not None:
            headers.update({"Origin": ORIGIN, "Content-Type": content_type})
        headers.update(extra)
        conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=90)
        try:
            conn.request("GET" if body is None else "POST", route, body, headers)
            response = conn.getresponse()
            value = response.read()
            assert response.status == status, (route, status, response.status, value[:150] if route.startswith("/api/") else "")
            cookie = response.getheader("Set-Cookie")
            if cookie:
                self.cookie = cookie.split(";", 1)[0]
            return value
        finally:
            conn.close()

    def sign_in(self, username, password, invite=None):
        fields = {"username": username, "password": password}
        if invite:
            fields["invite"] = invite
        self.request("/register" if invite else "/login", 303, fields=fields)
        page = self.request("/")
        self.account = re.search(rb'data-motion-account="([a-f0-9]{32})"', page).group(1).decode()
        return self

    def json(self, route, value=None, **extra):
        body = None if value is None else json.dumps(value).encode()
        return json.loads(self.request(route, body=body, **extra))


@contextmanager
def service(root, state, *, fallback_vendor=False):
    env = {
        **os.environ, "PYTHONPATH": str(root / "src"),
        "MOTION_PUBLIC_ORIGIN": ORIGIN, "MOTION_ACCOUNT_FILE": str(state / "admin.json"),
        "MOTION_HISTORY_DIR": str(state / "history"),
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    if fallback_vendor:
        env["PYTHONPATH"] += ":" + str(root / "vendor") + ":" + str(root.parent / "candidate/src")
    command = [sys.executable, "-m", "privacy_skeleton.motion_hosted"]
    process = subprocess.Popen(command + ["--port", str(PORT)], cwd="/tmp", env=env)
    try:
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError("Motion service exited")
            try:
                Client().request("/login")
                break
            except OSError:
                time.sleep(.15)
        else:
            raise RuntimeError("Motion service did not become ready")
        yield
    finally:
        process.terminate()
        try:
            process.wait(timeout=20)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def start_observation(client, image):
    config = dict(task="bodyweight_squat", view="side", side="auto", source_fps=15,
                  duration_seconds=6, subject_mode="single_person")
    session = client.json("/api/app/session", {"action": "start", "motion": config})["session_id"]
    headers = {"X-App-Session": session, "X-Frame-Id": "0", "X-Captured-At": "1000", "X-Source-Seconds": "0"}
    result = json.loads(client.request("/api/app/frame", body=image, content_type="image/jpeg", **headers))
    client.json("/api/app/session", {"action": "stop", "session_id": session})
    assert result["info"]["contains_source_pixels"] is False
    assert result["motion_sample"]["source_seconds"] == 0
    return result["motion_sample"]


def save_revision(client, label, sample):
    report = {"config": {"task": "bodyweight_squat"}, "samples": [sample]}
    value = {"report": report, "presentation": {"contains_source_pixels": False},
             "source_identity": {"test_fixture": label},
             "frames": [{"frame_id": sample["frame_id"], "source_seconds": sample["source_seconds"], "jpeg": None}]}
    payload = json.dumps(value, separators=(",", ":"), allow_nan=False).encode()
    review_id = hashlib.sha256(payload).hexdigest()
    client.request("/api/app/motion/history/save", body=payload,
                   **{"X-Review-Id": review_id, "X-Review-Title": label})
    return review_id


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--candidate", type=Path, required=True)
    p.add_argument("--baseline", type=Path, required=True)
    p.add_argument("--image", type=Path, required=True)
    args = p.parse_args()
    image = args.image.read_bytes()
    password = secrets.token_urlsafe(24)
    salt = secrets.token_bytes(24)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**16, r=8, p=2,
                            maxmem=96 * 1024**2, dklen=32)
    with TemporaryDirectory() as directory:
        install = Path(directory)
        state = install / "state"
        state.mkdir()
        (state / "admin.json").write_text(json.dumps(
            {"username": "release-admin", "salt": salt.hex(), "digest": digest.hex()}))
        releases = install / "releases"
        releases.mkdir()
        previous = releases / "previous"
        candidate = releases / "candidate"
        # Keep legacy source and models separate. Share only the candidate's installed
        # CPU dependencies through PYTHONPATH for the historical program.
        shutil.copytree(args.baseline, previous, ignore=shutil.ignore_patterns("__pycache__"))
        # select_release restricts links to this installation, so the candidate itself
        # is a release directory with immutable resource children from the test build.
        candidate.mkdir()
        for child in args.candidate.iterdir():
            (candidate / child.name).symlink_to(child, target_is_directory=child.is_dir())
        current = install / "current"
        select_release(install, "previous")
        with service(current.resolve(), state, fallback_vendor=True):
            old = Client().sign_in("release-admin", password)
            assert old.json("/api/app/motion/version")["app_revision"] == REVISION
            baseline = start_observation(old, image)
            old_id = save_revision(old, "Previous release", baseline)
        assert select_release(install, "candidate") == "previous"
        with service(current.resolve(), state):
            admin = Client().sign_in("release-admin", password)
            revision = admin.json("/api/app/motion/version")["app_revision"]
            assert revision != REVISION
            assert admin.json("/api/app/motion/history/" + old_id)["sha256"] == old_id
            Client().request("/api/app/motion/history", 401)
            for route in ("/study/", "/ai41/", "/?project=climbing", "/api/app/video-models", "/privacy.html"):
                admin.request(route, 404)
            invite_page = admin.request("/invites", fields={"action": "create"})
            code = re.search(rb'id="new-code" value="([^"]+)"', invite_page).group(1).decode()
            member = Client().sign_in("release-member", password, code)
            Client().request("/register", 401, fields={"username": "second-member", "password": password, "invite": code})
            member.request("/api/app/motion/history/" + old_id, 404)
            actual = start_observation(member, image)
            assert actual == baseline, "Motion observations changed after extraction"
            new_id = save_revision(member, "Split release", actual)
            admin.request("/api/app/motion/history/" + new_id, 404)
            member.request("/logout", 303, body=b"")
            member.request("/api/app/motion/history", 401)
        try:
            select_release(install, "invalid-release")
        except ValueError:
            assert current.resolve() == candidate
        else:
            raise AssertionError("An invalid release was selected")
        assert select_release(install, "previous") == "candidate"
        with service(current.resolve(), state, fallback_vendor=True):
            member = Client().sign_in("release-member", password)
            assert member.json("/api/app/motion/version")["app_revision"] == REVISION
            assert member.json("/api/app/motion/history/" + new_id)["sha256"] == new_id
            admin = Client().sign_in("release-admin", password)
            assert admin.json("/api/app/motion/history/" + old_id)["sha256"] == old_id
            for file in state.rglob("*.sqlite3"):
                with sqlite3.connect(file) as db:
                    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        print(json.dumps({"baseline_revision": REVISION, "candidate_revision": revision,
                          "rolled_back_revision": REVISION, "identical_inference": True,
                          "invite_single_use": True, "account_isolation": True,
                          "old_and_new_records_readable": True, "invalid_activation_rejected": True,
                          "database_integrity": "ok", "production_data_used": False}), flush=True)


if __name__ == "__main__":
    main()
