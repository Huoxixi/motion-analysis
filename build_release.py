"""Assemble a standalone motion release from the two wheels and locked resources."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheels", type=Path, required=True)
    parser.add_argument("--resources", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    out = args.out.resolve()
    external = json.loads((ROOT / "runtime-artifacts.json").read_bytes())
    for relative, evidence in external.items():
        asset = args.resources / relative
        if asset.stat().st_size != evidence["bytes"] or digest(asset) != evidence["sha256"]:
            raise ValueError(f"Resource digest mismatch: {relative}")
    out.mkdir(parents=True)
    subprocess.run([
        sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--no-index",
        "--find-links", str(args.wheels), "--no-compile", "--target", str(out / "src"),
        "skeleton-motion-analysis==0.1.2", "-r", str(ROOT / "deploy/motion/requirements-linux.txt"),
    ], check=True)
    shutil.copytree(out / "src/skeleton_pose_assets", out, dirs_exist_ok=True)
    for name in ("web", "configs", "licenses"):
        shutil.copytree(ROOT / name, out / name, dirs_exist_ok=True)
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
        shutil.copyfile(ROOT / name, out / name)
    for relative in external:
        asset = out / relative
        asset.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(args.resources / relative, asset)
    (out / "runtime-artifacts.json").write_bytes((ROOT / "runtime-artifacts.json").read_bytes())
    print(f"Motion release assembled at {out}", flush=True)


if __name__ == "__main__":
    main()
