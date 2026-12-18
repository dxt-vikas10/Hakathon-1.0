"""Privately provision an operator/admin on the local or Docker backend."""
import argparse
import getpass
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=("operator", "admin"))
    parser.add_argument("username")
    parser.add_argument("name")
    parser.add_argument("--docker", action="store_true", help="Provision in the running Docker backend volume.")
    parser.add_argument("--production", action="store_true", help="Use the production Compose overlay (requires --docker).")
    args = parser.parse_args()
    if args.production and not args.docker:
        parser.error("--production requires --docker")
    if not sys.stdin.isatty():
        parser.error("Run interactively in a terminal. Do not pipe a password.")
    binary = shutil.which("docker" if args.docker else "node")
    if not binary:
        parser.error("Docker or Node.js executable not found.")
    password = getpass.getpass("New account password (12+ characters): ")
    if len(password) < 12 or len(password.encode("utf-8")) > 256:
        parser.error("Password must contain at least 12 characters and at most 256 bytes.")
    if password != getpass.getpass("Confirm password: "):
        parser.error("Passwords do not match.")
    env = dict(os.environ, AUTH_ACCOUNT_PASSWORD=password)
    if args.docker:
        command = [binary, "compose", "-f", "compose.yaml"]
        if args.production:
            command += ["-f", "compose.production.yaml"]
        # Pass the name of the env var, not its value in the command line.
        command += ["exec", "-T", "-e", "AUTH_ACCOUNT_PASSWORD", "backend",
                    "node", "src/auth/provision.js", args.role, args.username, args.name]
        cwd = ROOT
    else:
        command = [binary, "src/auth/provision.js", args.role, args.username, args.name]
        cwd = ROOT / "backend"
    return subprocess.run(command, env=env, cwd=cwd).returncode


if __name__ == "__main__":
    sys.exit(main())
