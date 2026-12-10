"""Shared HTTP session with timeouts and retries for third-party APIs."""
import logging

import requests
from django.conf import settings
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from routing.exceptions import ExternalServiceError

logger = logging.getLogger(__name__)

_session = None


def _get_session():
    global _session
    if _session is None:
        retry = Retry(
            total=2,
            backoff_factor=0.5,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=("GET",),
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry, pool_maxsize=10)
        session = requests.Session()
        session.mount("https://", adapter)
        session.mount("http://", adapter)
        _session = session
    return _session


class HttpErrorResponse(ExternalServiceError):
    """Non-2xx response; keeps status and body so callers can inspect it."""

    def __init__(self, message, status, body):
        super().__init__(message)
        self.status = status
        self.body = body


def get_json(url, params=None, service="external API"):
    """GET a JSON document. Never includes the URL in errors (it may carry an API key)."""
    return _request_json("GET", url, params=params, service=service)


def post_json(url, params=None, body=None, service="external API"):
    """POST a JSON body and return the JSON response (no automatic retries: POST may not be idempotent)."""
    return _request_json("POST", url, params=params, body=body, service=service)


def _request_json(method, url, params=None, body=None, service="external API"):
    try:
        response = _get_session().request(
            method, url, params=params, json=body, timeout=settings.HTTP_TIMEOUT_SECONDS
        )
    except requests.Timeout:
        raise ExternalServiceError(f"{service} timed out. Please try again.")
    except requests.RequestException as exc:
        logger.warning("%s request failed: %s", service, exc.__class__.__name__)
        raise ExternalServiceError(f"Could not reach {service}. Please try again.")

    if response.status_code >= 400:
        try:
            body = response.json()
        except ValueError:
            body = {}
        raise HttpErrorResponse(
            f"{service} returned an error (HTTP {response.status_code}).", response.status_code, body
        )

    try:
        return response.json()
    except ValueError:
        raise ExternalServiceError(f"{service} returned an invalid response.")
