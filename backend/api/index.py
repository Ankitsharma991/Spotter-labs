"""Vercel serverless entry point. The path fix-up lives in config/wsgi.py."""
import sys
from pathlib import Path

# Make the project root (backend/) importable so `config` and `routing` resolve.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config.wsgi import app  # noqa: E402,F401
