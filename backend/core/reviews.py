"""
Customer reviews.

- A customer reviews one SERVED order, proving it's theirs with the order's secret tracking code
  (no login needed, one review per order, so every review is a "Verified order").
- Anyone can read a restaurant's visible reviews, with a summary (average, count, stars breakdown),
  sorting, a star filter and paging.
- A restaurant can reply publicly to its own reviews; the admin can hide abusive ones.
  Hidden reviews don't count towards any average.
"""
import json
import uuid

from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Q
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import DishRating, Order, Review
from .serializers import validate_upload_image
from .throttles import ReviewThrottle

PAGE_SIZE = 5
SORTS = {
    "newest": ["-created_at"],
    "highest": ["-rating", "-created_at"],
    "lowest": ["rating", "-created_at"],
    "photos": ["-created_at"],  # newest first, only reviews with a photo
}


# --- Ratings shown on restaurant cards and dish cards ---------------------------------

def with_restaurant_ratings(queryset):
    """Add avg_rating and rating_count (visible reviews only) to a Restaurant queryset."""
    visible = Q(reviews__hidden=False)
    return queryset.annotate(avg_rating=Avg("reviews__rating", filter=visible),
                             rating_count=Count("reviews", filter=visible))


def with_item_ratings(queryset):
    """Add avg_rating and rating_count (dish stars from visible reviews) to a MenuItem queryset."""
    visible = Q(dish_ratings__review__hidden=False)
    return queryset.annotate(avg_rating=Avg("dish_ratings__rating", filter=visible),
                             rating_count=Count("dish_ratings", filter=visible))



# --- Helpers ---------------------------------------------------------------------------

def summary_for(reviews):
    """Average, count and how many reviews gave each number of stars."""
    visible = reviews.filter(hidden=False)
    totals = visible.aggregate(average=Avg("rating"), count=Count("id"))
    per_star = dict(visible.values_list("rating").annotate(n=Count("id")))
    return {
        "average": round(totals["average"], 1) if totals["average"] is not None else None,
        "count": totals["count"],
        "distribution": {str(star): per_star.get(star, 0) for star in range(5, 0, -1)},
    }


def review_data(review, request, staff=False):
    data = {
        "id": review.id,
        "rating": review.rating,
        "comment": review.comment,
        "name": review.name or "Guest",
        "photo": request.build_absolute_uri(review.photo.url) if review.photo else None,
        "created_at": review.created_at,
        "verified": True,  # every review is tied to a real, served order
        "dishes": [{"name": d.menu_item.name, "rating": d.rating} for d in review.dish_ratings.all()],
        "reply": review.reply,
        "reply_at": review.reply_at,
    }
    if staff:  # extra details only staff see
        data.update({"hidden": review.hidden, "order": review.order_id,
                     "restaurant": review.restaurant_id, "restaurant_name": review.restaurant.name})
    return data


def is_admin(user):
    return bool(user and user.is_authenticated and user.is_staff and user.is_superuser)


def own_restaurant(user):
    from .views import restaurant_for  # local import: views.py imports this module
    return restaurant_for(user)


class ReviewInput(serializers.Serializer):
    """Checks a new review before anything is saved."""
    code = serializers.UUIDField()
    rating = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    name = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    photo = serializers.ImageField(required=False, allow_null=True)
    dishes = serializers.JSONField(required=False, default=dict)  # {"<menu item id>": stars}

    def validate_photo(self, value):
        return validate_upload_image(value)

    def validate_dishes(self, value):
        if isinstance(value, str):  # multipart forms send it as text
            try:
                value = json.loads(value or "{}")
            except ValueError:
                raise serializers.ValidationError("Dish ratings are not valid.")
        if not isinstance(value, dict):
            raise serializers.ValidationError("Dish ratings are not valid.")
        cleaned = {}
        for item_id, stars in value.items():
            try:
                item_id, stars = int(item_id), int(stars)
            except (TypeError, ValueError):
                raise serializers.ValidationError("Dish ratings are not valid.")
            if not 1 <= stars <= 5:
                raise serializers.ValidationError("Dish ratings must be 1 to 5 stars.")
            cleaned[item_id] = stars
        return cleaned


# --- API ---------------------------------------------------------------------------------

class ReviewViewSet(viewsets.GenericViewSet):
    """
    GET  /api/reviews/?restaurant=ID&sort=newest|highest|lowest|photos&stars=1-5&page=N   public
    GET  /api/reviews/?manage=1&page=N     staff: admin sees all, a restaurant its own (incl. hidden)
    POST /api/reviews/                     customer writes a review (tracking code + stars ...)
    POST /api/reviews/ID/reply/            restaurant replies to one of its reviews
    POST /api/reviews/ID/hide/             admin hides / un-hides a review
    """
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    queryset = Review.objects.all()

    def get_permissions(self):
        return [AllowAny()] if self.action in ["list", "create"] else [IsAuthenticated()]

    def get_throttles(self):
        return [ReviewThrottle()] if self.action == "create" else []

    def _base(self):
        return Review.objects.select_related("restaurant").prefetch_related("dish_ratings__menu_item")

    def list(self, request):
        params = request.query_params
        staff = params.get("manage") == "1"
        if staff:
            user = request.user
            if is_admin(user):
                reviews = self._base()
            elif own_restaurant(user):
                reviews = self._base().filter(restaurant=own_restaurant(user))
            else:
                return Response({"error": "Staff login required."}, status=401 if not user.is_authenticated else 403)
            summary = summary_for(reviews)
        else:
            try:
                restaurant_id = int(params.get("restaurant", ""))
            except ValueError:
                return Response({"error": "Choose a restaurant."}, status=400)
            reviews = self._base().filter(restaurant_id=restaurant_id, restaurant__active=True)
            summary = summary_for(reviews)
            reviews = reviews.filter(hidden=False)

        sort = params.get("sort", "newest")
        if sort not in SORTS:
            return Response({"error": "Unknown sort."}, status=400)
        if sort == "photos":
            reviews = reviews.exclude(photo="").exclude(photo__isnull=True)
        stars = params.get("stars")
        if stars:
            if stars not in {"1", "2", "3", "4", "5"}:
                return Response({"error": "stars must be 1 to 5."}, status=400)
            reviews = reviews.filter(rating=int(stars))
        try:
            page = max(1, int(params.get("page", 1)))
        except ValueError:
            page = 1

        start = (page - 1) * PAGE_SIZE
        chunk = list(reviews.order_by(*SORTS[sort])[start:start + PAGE_SIZE + 1])  # one extra = "is there more?"
        return Response({
            "summary": summary,
            "results": [review_data(r, request, staff) for r in chunk[:PAGE_SIZE]],
            "has_more": len(chunk) > PAGE_SIZE,
            "page": page,
        })

    def create(self, request):
        form = ReviewInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        try:
            order = Order.objects.select_related("restaurant").get(tracking_code=data["code"])
        except Order.DoesNotExist:
            return Response({"error": "We couldn't find that order."}, status=404)
        if order.status != "SERVED":
            return Response({"error": "You can review your order once it has been served."}, status=400)
        ordered_items = set(order.items.values_list("menu_item_id", flat=True))
        if not set(data["dishes"]) <= ordered_items:
            return Response({"error": "You can only rate dishes that were in this order."}, status=400)

        try:
            with transaction.atomic():
                review = Review.objects.create(
                    order=order, restaurant=order.restaurant, rating=data["rating"],
                    comment=data["comment"].strip(), name=data["name"].strip(), photo=data.get("photo"),
                )
                DishRating.objects.bulk_create([
                    DishRating(review=review, menu_item_id=item_id, rating=stars) for item_id, stars in data["dishes"].items()
                ])
        except IntegrityError:  # the OneToOne on order: this order already has a review
            return Response({"error": "You've already reviewed this order. Thank you!"}, status=400)
        return Response(review_data(review, request), status=201)

    @action(detail=True, methods=["post"])
    def reply(self, request, pk=None):
        review = self.get_object()
        restaurant = own_restaurant(request.user)
        if not restaurant or review.restaurant_id != restaurant.id:
            raise PermissionDenied("Only the restaurant that was reviewed can reply.")
        text = str(request.data.get("reply") or "").strip()
        if len(text) > 500:
            return Response({"error": "Replies can be up to 500 characters."}, status=400)
        review.reply = text
        review.reply_at = timezone.now() if text else None  # an empty reply removes it
        review.save(update_fields=["reply", "reply_at"])
        return Response(review_data(review, request, staff=True))

    @action(detail=True, methods=["post"])
    def hide(self, request, pk=None):
        if not is_admin(request.user):
            raise PermissionDenied("Admin access required.")
        review = self.get_object()
        review.hidden = str(request.data.get("hidden", "true")).lower() in ("1", "true", "yes")
        review.save(update_fields=["hidden"])
        return Response(review_data(review, request, staff=True))
