"""
NexovAI Voice AI Doctor Appointment Assistant
Unified Application Launcher
Starts the backend server and opens the frontend dashboard in your browser.
"""

import os
import sys
import time
import webbrowser
import subprocess
from pathlib import Path

def print_banner():
    banner = """
======================================================================
               NEXOVAI - SDE INTERNSHIP ASSIGNMENT
               Voice AI Doctor Appointment Assistant
               (Pipecat 1.17 + ElevenLabs + Google Gemini)
======================================================================
    * Real-time Voice AI Receptionist (Clara)
    * Silero VAD (Voice Activity Detection)
    * ElevenLabs Speech-to-Text & Text-to-Speech
    * Google Gemini Multiturn LLM with Function Calling
    * Live Professional Clinical Dashboard (React + Tailwind)
    * Real-Time Slot & Appointment Bidirectional Sync
======================================================================
"""
    print(banner)

def main():
    print_banner()
    root_dir = Path(__file__).resolve().parent
    backend_dir = root_dir / "backend"
    frontend_dir = root_dir / "frontend"
    dist_dir = frontend_dir / "dist"

    # 1. Check virtual environment python
    venv_py = root_dir / "venv" / "Scripts" / "python.exe"
    if not venv_py.exists():
        venv_py = Path(sys.executable)

    print(f"[Launcher] Using Python: {venv_py}")

    # 2. Check if frontend is built
    if not dist_dir.exists():
        print("[Launcher] Building frontend dashboard (Vite)...")
        subprocess.run(["npm", "run", "build"], cwd=frontend_dir, shell=True, check=True)
    else:
        print("[Launcher] Frontend production build found in frontend/dist.")

    # 3. Launch FastAPI server via Uvicorn
    port = int(os.getenv("PORT", "8000"))
    host = os.getenv("HOST", "127.0.0.1")
    url = f"http://{host}:{port}"

    print(f"\n[Launcher] Starting backend server at {url}...")
    print("[Launcher] Press CTRL+C to stop the server.\n")

    # Open browser after a brief delay
    def open_browser():
        time.sleep(1.5)
        print(f"[Launcher] Opening dashboard in browser: {url}")
        webbrowser.open(url)

    import threading
    threading.Thread(target=open_browser, daemon=True).start()

    # Run Uvicorn
    cmd = [
        str(venv_py),
        "-m", "uvicorn",
        "main:app",
        "--host", host,
        "--port", str(port),
        "--reload"
    ]
    try:
        subprocess.run(cmd, cwd=backend_dir, check=True)
    except KeyboardInterrupt:
        print("\n[Launcher] Server stopped cleanly. Goodbye!")

if __name__ == "__main__":
    main()
