"""Domain errors raised by the services layer and how they map to HTTP responses."""
import logging

from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


class RoutingAppError(Exception):
    """Base class for expected, user-facing errors."""

    status_code = 500
    code = "error"

    def __init__(self, message):
        super().__init__(message)
        self.message = message


class LocationNotFound(RoutingAppError):
    status_code = 400
    code = "location_not_found"


class NoRouteFound(RoutingAppError):
    status_code = 422
    code = "no_route_found"


class ExternalServiceError(RoutingAppError):
    status_code = 502
    code = "external_service_error"


class ConfigurationError(RoutingAppError):
    status_code = 503
    code = "configuration_error"


def api_exception_handler(exc, context):
    """Return DRF's default response, plus a consistent JSON body for our domain errors."""
    if isinstance(exc, RoutingAppError):
        from rest_framework.response import Response

        if exc.status_code >= 500:
            logger.warning("%s: %s", exc.__class__.__name__, exc.message)
        return Response({"error": exc.code, "detail": exc.message}, status=exc.status_code)
    return exception_handler(exc, context)
