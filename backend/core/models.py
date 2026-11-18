import uuid

from django.conf import settings
from django.db import models


class Restaurant(models.Model):
    # Each restaurant logs in with its own Django user account. The password lives
    # only on that user (Django hashes it); the restaurant never stores a copy.
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="restaurant")
    name = models.CharField(max_length=120)
    banner = models.ImageField(upload_to="restaurant_banners/", blank=True, null=True)
    sponsored = models.BooleanField(default=False)
    ranking = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)  # False = removed by the admin
    is_open = models.BooleanField(default=True)  # the restaurant's own "taking orders right now" switch

    @property
    def username(self):
        return self.user.username

    def __str__(self):
        return self.name


class Table(models.Model):
    number = models.PositiveIntegerField(unique=True)
    active = models.BooleanField(default=True)

    def __str__(self):
        return f"Table {self.number}"


class MenuItem(models.Model):
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name="items")
    name = models.CharField(max_length=120)
    category = models.CharField(max_length=80, default="Main")
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    image = models.ImageField(upload_to="menu_items/", blank=True, null=True)
    featured = models.BooleanField(default=False)
    available = models.BooleanField(default=True)  # False = hidden from the customer menu
    sold_out = models.BooleanField(default=False)  # still shown, but can't be ordered right now
    # Drinks get their own section in the customer's menu ("Drinks & extras") and their own panel
    # for the restaurant, so the type is stored instead of guessed from the category name.
    KINDS = [("food", "Food"), ("drink", "Drink")]
    kind = models.CharField(max_length=10, choices=KINDS, default="food")

    def __str__(self):
        return self.name


class Order(models.Model):
    STATUS = [
        ("NEW", "New"),
        ("WAITER", "Waiter Sent"),
        ("CONFIRMED", "Confirmed"),
        ("PREPARING", "Preparing"),
        ("READY", "Ready"),
        ("SERVED", "Served"),
        ("CANCELLED", "Cancelled"),
    ]
    # Allowed next steps for each status. Served and Cancelled are final;
    # cancelling is only allowed before cooking starts.
    TRANSITIONS = {
        "NEW": ["WAITER", "CONFIRMED", "CANCELLED"],
        "WAITER": ["CONFIRMED", "CANCELLED"],
        "CONFIRMED": ["PREPARING", "CANCELLED"],
        "PREPARING": ["READY"],
        "READY": ["SERVED"],
        "SERVED": [],
        "CANCELLED": [],
    }

    table = models.ForeignKey(Table, on_delete=models.PROTECT)
    restaurant = models.ForeignKey(Restaurant, on_delete=models.PROTECT)
    status = models.CharField(max_length=20, choices=STATUS, default="NEW")
    total = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    note = models.TextField(blank=True, max_length=300)  # e.g. "nut allergy", applies to the whole order
    created_at = models.DateTimeField(auto_now_add=True)
    # Secret code handed to the customer who placed the order, so they (and only they) can track it.
    tracking_code = models.UUIDField(default=uuid.uuid4, editable=False, db_index=True)
    # Paying the bill. The customer asks for the bill (bill_requested_at is set on all their unpaid
    # orders, across restaurants); staff collect the money and mark the orders paid.
    bill_requested_at = models.DateTimeField(null=True, blank=True)
    paid = models.BooleanField(default=False)
    paid_at = models.DateTimeField(null=True, blank=True)

    def next_statuses(self):
        allowed = list(self.TRANSITIONS.get(self.status, []))
        if self.paid and "CANCELLED" in allowed:
            allowed.remove("CANCELLED")  # money has been taken, so the order can't be cancelled any more
        return allowed


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    menu_item = models.ForeignKey(MenuItem, on_delete=models.PROTECT)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=140, blank=True)  # e.g. "no onions"


class Review(models.Model):
    """
    A customer's review of one served order. Only someone holding the order's secret tracking
    code can write it, so every review comes from a real order ("Verified order").
    """
    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="review")  # one review per order
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name="reviews")
    rating = models.PositiveSmallIntegerField()  # 1–5 stars
    comment = models.TextField(blank=True, max_length=500)
    name = models.CharField(max_length=40, blank=True)  # shown as "Guest" when empty
    photo = models.ImageField(upload_to="review_photos/", blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    hidden = models.BooleanField(default=False)  # hidden by the admin (abusive); doesn't count in averages
    reply = models.TextField(blank=True, max_length=500)  # the restaurant's public answer
    reply_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class DishRating(models.Model):
    """Optional stars for individual dishes in a reviewed order (shown as "★ 4.9" on dish cards)."""
    review = models.ForeignKey(Review, on_delete=models.CASCADE, related_name="dish_ratings")
    menu_item = models.ForeignKey(MenuItem, on_delete=models.CASCADE, related_name="dish_ratings")
    rating = models.PositiveSmallIntegerField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["review", "menu_item"], name="one_rating_per_dish_per_review")]


class QuickFilter(models.Model):
    """
    One quick-filter chip under the customer search bar (e.g. "🍔 Burgers"), managed by the admin.
    A dish belongs to a chip when its name or category contains one of the chip's keywords;
    the Drinks chip instead matches every item marked as a drink. A chip with no matching dish
    isn't shown to customers.
    """
    label = models.CharField(max_length=30, unique=True)  # "Burgers"
    emoji = models.CharField(max_length=8, blank=True)  # "🍔"
    keywords = models.CharField(max_length=200, blank=True)  # "burger, zinger" — comma separated, lower case
    drinks = models.BooleanField(default=False)  # True = match every drink instead of keywords
    position = models.PositiveIntegerField(default=0)  # chips are shown left to right by position

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return self.label
