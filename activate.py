"""Atomically select a verified release directory; pass the former name to roll back."""
import argparse
import os
from pathlib import Path
import uuid


def select_release(installation, name):
    releases = (installation / "releases").resolve()
    release = releases / name
    if Path(name).name != name or release.resolve().parent != releases:
        raise ValueError("Expected a release name underneath releases/")
    if not (release / "src/privacy_skeleton/motion_hosted.py").is_file():
        raise ValueError("The selected release does not have the motion entry point")
    current = installation / "current"
    if current.exists() and not current.is_symlink():
        raise ValueError("Refusing to overwrite a non-symlink current path")
    previous = Path(os.readlink(current)).name if current.is_symlink() else None
    temporary = installation / f".current-{uuid.uuid4().hex}"
    temporary.symlink_to(Path("releases") / name, target_is_directory=True)
    try:
        os.replace(temporary, current)
    finally:
        temporary.unlink(missing_ok=True)
    return previous


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("installation", type=Path)
    parser.add_argument("release")
    args = parser.parse_args()
    previous = select_release(args.installation, args.release)
    print(f"Current: {args.release}. Previous: {previous or 'none'}.")
