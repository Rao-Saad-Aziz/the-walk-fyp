"""Per-IP rate limits for endpoints that anonymous visitors can call."""
from rest_framework.settings import api_settings
from rest_framework.throttling import SimpleRateThrottle


class IPRateThrottle(SimpleRateThrottle):
    """Limit requests per client IP for one `scope` (rates live in settings.REST_FRAMEWORK)."""

    def get_rate(self):
        # Read the rate on each request (not once at import) so settings/tests can change it.
        return api_settings.DEFAULT_THROTTLE_RATES[self.scope]

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginThrottle(IPRateThrottle):
    scope = "login"  # slows down password guessing


class OrderCreateThrottle(IPRateThrottle):
    scope = "order_create"  # stops order spam / pranks


class OrderTrackThrottle(IPRateThrottle):
    scope = "order_track"  # tracking polls every 10s per device


class ReviewThrottle(IPRateThrottle):
    scope = "review"  # stops review spam
