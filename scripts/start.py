"""Start the local SwapNexus stack without Docker (Python 3.12, Node 22+)."""
import argparse
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
ML = ROOT / "ml-service"
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
VENV = ML / ".venv"
PYTHON = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
VITE = FRONTEND / "node_modules" / "vite" / "bin" / "vite.js"
MODEL = ML / "models" / "demand_model.joblib"
DATA = ML / "data" / "demand_history.csv"
HOST = "127.0.0.1"
PORTS = (8001, 8000, 5173)


def run(args, cwd):
    subprocess.run([str(arg) for arg in args], cwd=cwd, check=True)


def check_tools():
    if sys.version_info[:2] != (3, 12):
        raise RuntimeError("Use Python 3.12 to match the project's ML environment.")
    node = shutil.which("node")
    npm = shutil.which("npm")
    if not node or not npm:
        raise RuntimeError("Install Node.js 22 LTS (or newer) with npm first.")
    version = subprocess.check_output([node, "--version"], text=True).strip()
    major, minor = map(int, version.lstrip("v").split(".")[:2])
    if major < 22 or (major == 22 and minor < 5):
        raise RuntimeError("Node.js >=22.5 is required for SQLite.")
    return node, npm


def prepare(npm, setup, retrain):
    if setup:
        if not PYTHON.is_file():
            run([sys.executable, "-m", "venv", VENV], ML)
        run([PYTHON, "-m", "pip", "install", "-r", "requirements.txt"], ML)
        run([npm, "ci"], FRONTEND)
    if not PYTHON.is_file() or not VITE.is_file():
        raise RuntimeError("First run: python scripts/start.py --setup")
    if retrain or (setup and not MODEL.is_file()):
        if not DATA.is_file() or retrain:
            run([PYTHON, "generate_data.py"], ML)
        run([PYTHON, "train.py"], ML)
    if not MODEL.is_file():
        raise RuntimeError("Model missing. Run with --setup or --retrain.")


def check_ports():
    for port in PORTS:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            try:
                sock.bind((HOST, port))
            except OSError as exc:
                raise RuntimeError(f"Port {port} is already in use; stop the existing local service.") from exc


def await_ready(name, url, processes, timeout=60):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for label, process in processes:
            if process.poll() is not None:
                raise RuntimeError(f"{label} exited ({process.returncode}). See its output above.")
        try:
            # Ignore system HTTP proxies for this loopback-only launcher.
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(url, timeout=2) as response:
                if response.status == 200:
                    print(f"{name} ready.", flush=True)
                    return
        except (OSError, urllib.error.URLError):
            time.sleep(0.5)
    raise RuntimeError(f"{name} did not become ready within {timeout} seconds.")


def start(node):
    processes = []
    local = dict(os.environ)
    local.update({"HOST": HOST, "PORT": "8000", "ML_SERVICE_URL": "http://127.0.0.1:8001",
                  "NODE_ENV": "development", "AUTH_REQUIRED": "true", "AUTH_SECURE_COOKIE": "false",
                  "AUTH_ALLOWED_ORIGINS": "http://127.0.0.1:5173,http://localhost:5173"})
    frontend = dict(os.environ, NODE_ENV="development", VITE_API_BASE_URL="/api",
                    VITE_DATA_MODE="api", SWAPNEXUS_BACKEND_URL="http://127.0.0.1:8000")

    def launch(name, command, cwd, env, url):
        print(f"Starting {name}...", flush=True)
        process = subprocess.Popen([str(arg) for arg in command], cwd=cwd, env=env)
        processes.append((name, process))
        await_ready(name, url, processes)

    try:
        launch("ML", [PYTHON, "-m", "uvicorn", "main:app", "--host", HOST, "--port", "8001"],
               ML, os.environ.copy(), "http://127.0.0.1:8001/health")
        launch("Backend", [node, "src/index.js"], BACKEND, local, "http://127.0.0.1:8000/health")
        launch("Frontend", [node, VITE, "--host", HOST, "--port", "5173", "--strictPort"],
               FRONTEND, frontend, "http://127.0.0.1:5173/api/health")
        print("\nSwapNexus: http://127.0.0.1:5173 — Ctrl+C stops the three services.\n", flush=True)
        while True:
            for name, process in processes:
                if process.poll() is not None:
                    raise RuntimeError(f"{name} stopped ({process.returncode}).")
            time.sleep(1)
    finally:
        for _, process in reversed(processes):
            if process.poll() is None:
                process.terminate()
        for _, process in reversed(processes):
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--setup", action="store_true", help="Install dependencies and train the initial model if missing.")
    parser.add_argument("--retrain", action="store_true", help="Regenerate synthetic data and retrain the model before starting.")
    args = parser.parse_args()
    try:
        node, npm = check_tools()
        check_ports()
        prepare(npm, args.setup, args.retrain)
        check_ports()
        start(node)
    except KeyboardInterrupt:
        print("\nStack stopped.")
    except (OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"Startup failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
