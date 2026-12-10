"""WSGI config: used by gunicorn (Render/local), Vercel's Django runtime and api/index.py."""
import os
from urllib.parse import parse_qsl, urlencode

from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

PATH_PARAM = "__path"


class RestoreRewrittenPath:
    """vercel.json rewrites every request to /api/index?__path=<original path>, because
    after a rewrite the function only sees its own path. Put the original path back
    before Django routes the request. Requests without the parameter pass through untouched."""

    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app

    def __call__(self, environ, start_response):
        params = parse_qsl(environ.get("QUERY_STRING", ""), keep_blank_values=True)
        original = [value for key, value in params if key == PATH_PARAM]
        if original:
            environ["PATH_INFO"] = "/" + original[0].lstrip("/")
            environ["QUERY_STRING"] = urlencode([(k, v) for k, v in params if k != PATH_PARAM])
        return self.wsgi_app(environ, start_response)


application = RestoreRewrittenPath(get_wsgi_application())
app = application  # name Vercel's Python runtime looks for
