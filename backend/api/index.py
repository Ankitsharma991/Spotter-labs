"""Vercel serverless entry point: exposes the Django WSGI app as `app`.

vercel.json rewrites every request to this function as /api/index?__path=<original path>,
because after a rewrite the function only sees its own path. We put the original path
back before Django routes the request.
"""
import os
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlencode

# Make the project root (backend/) importable so `config` and `routing` resolve.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from django.core.wsgi import get_wsgi_application  # noqa: E402

PATH_PARAM = "__path"
django_app = get_wsgi_application()


def app(environ, start_response):
    params = parse_qsl(environ.get("QUERY_STRING", ""), keep_blank_values=True)
    original = [value for key, value in params if key == PATH_PARAM]
    if original:
        environ["PATH_INFO"] = "/" + original[0].lstrip("/")
        environ["QUERY_STRING"] = urlencode([(k, v) for k, v in params if k != PATH_PARAM])
    return django_app(environ, start_response)
