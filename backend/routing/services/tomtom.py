from django.conf import settings

from routing.exceptions import ConfigurationError


def api_key():
    if not settings.TOMTOM_API_KEY:
        raise ConfigurationError("TOMTOM_API_KEY is not configured on the server.")
    return settings.TOMTOM_API_KEY
