from django.conf import settings
from rest_framework import serializers

from .models import MenuItem, Order, OrderItem, QuickFilter, Restaurant, Review, Table

ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP", "GIF"}


def validate_upload_image(upload):
    """Reject images that are too large or not a common web format.
    (DRF's ImageField has already checked the file really is an image.)"""
    if upload is None:
        return upload
    max_mb = settings.MAX_UPLOAD_MB
    if upload.size > max_mb * 1024 * 1024:
        raise serializers.ValidationError(f"Image must be {max_mb} MB or smaller.")
    image_format = getattr(getattr(upload, "image", None), "format", None)
    if image_format and image_format.upper() not in ALLOWED_IMAGE_FORMATS:
        raise serializers.ValidationError("Only JPEG, PNG, WebP or GIF images are allowed.")
    return upload


def rating_fields(obj):
    """{avg_rating: 4.8 | None, rating_count: 23}, from the avg_rating/rating_count annotations
    added in core/reviews.py (with_restaurant_ratings / with_item_ratings)."""
    avg = getattr(obj, "avg_rating", None)
    return {"avg_rating": round(avg, 1) if avg is not None else None, "rating_count": getattr(obj, "rating_count", 0) or 0}


def _drop_empty_file_field(data, field):
    """Multipart forms send "" / "null" for an empty file input; treat that as 'not provided'."""
    if hasattr(data, "copy"):
        data = data.copy()
    if field in data and data[field] in ("", "null"):
        data.pop(field)
    return data


class RestaurantSerializer(serializers.ModelSerializer):
    # The login name comes from the linked user account and can't be changed here.
    username = serializers.CharField(source="user.username", read_only=True)
    banner = serializers.ImageField(required=False, allow_null=True)
    avg_rating = serializers.SerializerMethodField()  # from customer reviews, e.g. 4.8
    rating_count = serializers.SerializerMethodField()

    class Meta:
        model = Restaurant
        fields = ["id", "name", "username", "banner", "sponsored", "ranking", "active", "is_open",
                  "avg_rating", "rating_count"]

    def get_avg_rating(self, obj):
        return rating_fields(obj)["avg_rating"]

    def get_rating_count(self, obj):
        return rating_fields(obj)["rating_count"]

    def validate_banner(self, value):
        return validate_upload_image(value)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Only admins need to see login usernames; never expose them on the public listing.
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not (user and user.is_authenticated and user.is_superuser):
            data.pop("username", None)
        return data

    def to_internal_value(self, data):
        return super().to_internal_value(_drop_empty_file_field(data, "banner"))


class TableSerializer(serializers.ModelSerializer):
    class Meta:
        model = Table
        fields = "__all__"


class QuickFilterSerializer(serializers.ModelSerializer):
    class Meta:
        model = QuickFilter
        fields = ["id", "label", "emoji", "keywords", "drinks", "position"]

    def validate_label(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give the chip a name.")
        clash = QuickFilter.objects.filter(label__iexact=value).exclude(pk=getattr(self.instance, "pk", None))
        if clash.exists():
            raise serializers.ValidationError(f"There is already a “{value}” chip.")
        return value

    def validate_keywords(self, value):
        # "Burger,  ZINGER ,," -> "burger, zinger"
        words = [w.strip().lower() for w in value.split(",")]
        return ", ".join(dict.fromkeys(w for w in words if w))

    def validate(self, data):
        drinks = data.get("drinks", getattr(self.instance, "drinks", False))
        keywords = data.get("keywords", getattr(self.instance, "keywords", ""))
        if not drinks and not keywords:
            raise serializers.ValidationError({"keywords": "Add at least one word to match dishes, e.g. burger."})
        return data


class MenuItemSerializer(serializers.ModelSerializer):
    restaurant = serializers.PrimaryKeyRelatedField(queryset=Restaurant.objects.all(), required=False)
    image = serializers.ImageField(required=False, allow_null=True)
    available = serializers.BooleanField(default=True, required=False)
    featured = serializers.BooleanField(default=False, required=False)
    description = serializers.CharField(allow_blank=True, required=False, default="")
    avg_rating = serializers.SerializerMethodField()  # from dish stars in reviews
    rating_count = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = "__all__"

    def get_avg_rating(self, obj):
        return rating_fields(obj)["avg_rating"]

    def get_rating_count(self, obj):
        return rating_fields(obj)["rating_count"]

    def validate_image(self, value):
        return validate_upload_image(value)

    def validate_price(self, value):
        if value <= 0:
            raise serializers.ValidationError("Price must be more than 0.")
        return value

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name can't be empty.")
        return value

    def validate_category(self, value):
        return value.strip() or "Main"

    def validate(self, attrs):
        # Drinks always live in the "Drinks" category, so they group together on every menu.
        kind = attrs.get("kind", getattr(self.instance, "kind", "food"))  # editing keeps the item's type
        if kind == "drink":
            attrs["category"] = "Drinks"
        return attrs

    def to_internal_value(self, data):
        return super().to_internal_value(_drop_empty_file_field(data, "image"))


class OrderItemSerializer(serializers.ModelSerializer):
    menu_item_name = serializers.CharField(source="menu_item.name", read_only=True)

    class Meta:
        model = OrderItem
        fields = ["id", "menu_item", "menu_item_name", "quantity", "unit_price", "note"]


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    table_number = serializers.IntegerField(source="table.number", read_only=True)
    next_statuses = serializers.SerializerMethodField()
    review_rating = serializers.SerializerMethodField()  # stars the customer gave, or None if not reviewed

    class Meta:
        model = Order
        fields = ["id", "table", "table_number", "restaurant", "restaurant_name", "status",
                  "next_statuses", "total", "note", "created_at", "items",
                  "bill_requested_at", "paid", "paid_at", "review_rating"]
        read_only_fields = ["bill_requested_at", "paid", "paid_at"]

    def get_next_statuses(self, obj):
        return obj.next_statuses()

    def get_review_rating(self, obj):
        try:
            return obj.review.rating
        except Review.DoesNotExist:
            return None
