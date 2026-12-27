"""Assemble the CPU service from the split wheels and digest-locked resources."""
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


def assemble_assets(out, resources):
    external = json.loads((ROOT / "runtime-artifacts.json").read_bytes())
    for relative, evidence in external.items():
        asset = resources / relative
        if asset.stat().st_size != evidence["bytes"] or digest(asset) != evidence["sha256"]:
            raise ValueError(f"Resource digest mismatch: {relative}")
    shutil.copytree(out / "src/skeleton_pose_assets", out, dirs_exist_ok=True)
    # Keep the path used by the hosted revision check as well as the package
    # layout installed by the original pose-core wheel.
    shutil.copytree(out / "src/rtmlib", out / "vendor/rtmlib")
    for name in ("web", "configs", "licenses", "docs", ".research/avatar-runtime/three"):
        shutil.copytree(ROOT / name, out / name, dirs_exist_ok=True)
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md", "runtime-artifacts.json", "SOURCE.json",
                 "deploy/motion/requirements-linux.txt"):
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, out / name)
    for relative in external:
        asset = out / relative
        asset.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(resources / relative, asset)
        if relative.startswith("vendor/rtmlib/"):
            shutil.copyfile(asset, out / "src" / relative.removeprefix("vendor/"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheels", type=Path, required=True)
    parser.add_argument("--resources", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True)
    version = json.loads((ROOT / "SOURCE.json").read_bytes())["version"]
    subprocess.run([
        sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--no-index",
        "--find-links", str(args.wheels), "--no-compile", "--target", str(out / "src"),
        f"skeleton-motion-analysis=={version}", "-r", str(ROOT / "deploy/motion/requirements-linux.txt"),
    ], check=True)
    assemble_assets(out, args.resources)
    print(f"Motion release assembled at {out}", flush=True)


if __name__ == "__main__":
    main()
