"""
Extra test data on top of `seed_demo`: more restaurants and dishes, a month of order history
(for the Reports panel), live orders in every status, a requested bill, and customer reviews.

    python manage.py seed_demo        # run first: admin, tables, the 3 demo restaurants
    python manage.py seed_test_data   # then this (safe to run again: nothing is duplicated)
    python manage.py seed_test_data --clear   # remove the test orders/reviews it made

Test orders are recognised by their tracking code, which is built from a fixed name
("the-walk-test-<n>"), so running the command twice doesn't create them twice.
"""
import random
import uuid
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from core.models import DishRating, MenuItem, Order, OrderItem, Restaurant, Review, Table

from .seed_demo import add_demo_menu

TEST_NS = uuid.UUID("6f1c2a8e-3b4d-4e5f-9a10-112233445566")

# New restaurants: name, login, password, sponsored, ranking, is_open, [(item, category, price), ...]
NEW_RESTAURANTS = [
    ("Biryani House", "biryanihouse", "biryanihouse123", True, 9, True,
     [("Chicken Biryani", "Rice", 599), ("Beef Pulao", "Rice", 699), ("Chicken Karahi (Half)", "Karahi", 1399),
      ("Raita", "Sides", 99), ("Shami Kabab (2 pcs)", "Sides", 249)]),
    ("Sweet Tooth", "sweettooth", "sweettooth123", False, 5, False,  # closed: tests the "Closed now" rules
     [("Molten Lava Cake", "Desserts", 549), ("Kulfi Falooda", "Desserts", 399), ("Brownie Sundae", "Desserts", 599),
      ("Gulab Jamun (3 pcs)", "Desserts", 249)]),
]
NEW_DRINKS = {
    "biryanihouse": [("Lassi", "Sweet or salted", 249), ("Doodh Patti Chai", "Cup", 120)],
    "sweettooth": [("Cold Coffee", "With ice cream", 449), ("Hot Chocolate", "Mug", 399)],
}

# More dishes for restaurants that already exist (login -> [(name, category, price, description), ...]).
EXTRA_ITEMS = {
    "holihens": [("Zinger Wrap", "Wraps", 649, "Crispy chicken, garlic mayo, lettuce"),
                 ("Mighty Burger", "Burgers", 899, "Double fillet with cheese"),
                 ("Nuggets (6 pcs)", "Sides", 449, "With honey mustard")],
    "pizzamelts": [("Fajita Pizza", "Pizza", 1399, "Chicken fajita, peppers, onions"),
                   ("Pepperoni Pizza", "Pizza", 1499, "Beef pepperoni, mozzarella"),
                   ("Lasagna", "Pasta", 1099, "Layered beef lasagna"),
                   ("Cheesy Sticks", "Sides", 549, "With marinara dip")],
    "thegrill": [("Chicken Tikka", "Grill", 799, "Charcoal grilled leg piece"),
                 ("Seekh Kabab (4 pcs)", "Grill", 899, "Beef, with mint chutney"),
                 ("Malai Boti", "Grill", 949, "Creamy marinated chicken")],
    "redchilli": [("Chicken Chow Mein", "Chinese", 799, "Stir-fried noodles with vegetables"),
                  ("Kung Pao Chicken", "Chinese", 1099, "Spicy, with peanuts"),
                  ("Egg Fried Rice", "Rice", 599, ""),
                  ("Hot & Sour Soup", "Soups", 449, "Bowl"),
                  ("Spring Rolls (4 pcs)", "Sides", 399, "")],
}
# Items to put in special states so those rules can be tested.
SOLD_OUT = [("holihens", "Mighty Burger"), ("pizzamelts", "Lasagna")]
HIDDEN = [("thegrill", "Malai Boti")]

NAMES = ["Ali", "Sara", "Hamza", "Ayesha", "Usman", "Fatima", "Bilal", "Zainab", "", "", "Ahmed", "Hira"]
GOOD = ["Loved it, will come again!", "Fresh and hot, quick service.", "Best in the food street.",
        "Great taste, fair price.", "Portion size was generous.", ""]
OK = ["Good but took a while.", "Taste was fine, a bit too salty.", "Decent, nothing special."]
BAD = ["Food arrived cold.", "Waited 40 minutes, not happy."]
REPLIES = ["Thank you! See you again soon.", "Sorry about that — we've spoken to the kitchen."]
NOTES = ["", "", "", "no onions", "extra spicy", "less spicy", "extra sauce"]


def make_user(login, password):
    user, _ = get_user_model().objects.get_or_create(username=login)
    user.is_staff = user.is_superuser = False
    user.is_active = True
    user.set_password(password)
    user.save()
    return user


class Command(BaseCommand):
    help = "Add extra restaurants, dishes, orders and reviews for testing (run seed_demo first)."

    def add_arguments(self, parser):
        parser.add_argument("--clear", action="store_true", help="Delete the test orders and reviews instead.")

    def code(self, n):
        return uuid.uuid5(TEST_NS, f"the-walk-test-{n}")

    def handle(self, *args, clear=False, **kwargs):
        if clear:
            orders = Order.objects.filter(tracking_code__in=[self.code(n) for n in range(500)])
            count = orders.count()
            orders.delete()  # reviews, dish ratings and order items go with them (CASCADE)
            self.stdout.write(self.style.SUCCESS(f"Removed {count} test orders."))
            return
        if not Table.objects.exists():
            self.stderr.write("No tables found — run `python manage.py seed_demo` first.")
            return
        with transaction.atomic():
            self.seed_menus()
            created = self.seed_orders()
        self.stdout.write(self.style.SUCCESS(
            f"Test data ready: {Restaurant.objects.count()} restaurants, {MenuItem.objects.count()} menu items, "
            f"{created} new test orders ({Order.objects.count()} orders total), {Review.objects.count()} reviews."))
        for _, login, password, *_ in NEW_RESTAURANTS:
            self.stdout.write(f"  login: {login} / {password}")

    def seed_menus(self):
        for name, login, password, sponsored, ranking, is_open, items in NEW_RESTAURANTS:
            restaurant, _ = Restaurant.objects.get_or_create(
                user=make_user(login, password),
                defaults={"name": name, "sponsored": sponsored, "ranking": ranking, "is_open": is_open})
            add_demo_menu(restaurant, login, items)
            for drink, description, price in NEW_DRINKS[login]:
                MenuItem.objects.get_or_create(restaurant=restaurant, name=drink, defaults={
                    "category": "Drinks", "kind": "drink", "description": description, "price": price})

        for login, items in EXTRA_ITEMS.items():
            restaurant = Restaurant.objects.filter(user__username=login).first()
            if restaurant is None:
                continue
            for i, (name, category, price, description) in enumerate(items):
                MenuItem.objects.get_or_create(restaurant=restaurant, name=name, defaults={
                    "category": category, "price": price, "description": description,
                    # a restaurant with no featured dishes yet gets its first two featured
                    "featured": i < 2 and not restaurant.items.filter(featured=True).exists()})

        for login, name in SOLD_OUT:
            MenuItem.objects.filter(restaurant__user__username=login, name=name).update(sold_out=True)
        for login, name in HIDDEN:
            MenuItem.objects.filter(restaurant__user__username=login, name=name).update(available=False)

    def make_order(self, n, restaurant, table, status, when, rng):
        """One test order with 1–4 random lines; returns None if it already exists."""
        if Order.objects.filter(tracking_code=self.code(n)).exists():
            return None
        menu = list(restaurant.items.filter(available=True, sold_out=False))
        order = Order.objects.create(table=table, restaurant=restaurant, status=status,
                                     tracking_code=self.code(n), note=rng.choice(["", "", "", "nut allergy"]))
        total = Decimal(0)
        for item in rng.sample(menu, k=min(len(menu), rng.randint(1, 4))):
            qty = rng.choice([1, 1, 1, 2, 3])
            OrderItem.objects.create(order=order, menu_item=item, quantity=qty, unit_price=item.price,
                                     note=rng.choice(NOTES) if item.kind == "food" else "")
            total += item.price * qty
        # created_at is auto_now_add, so back-date it with update() after creating
        Order.objects.filter(pk=order.pk).update(total=total, created_at=when)
        order.refresh_from_db()
        return order

    def seed_orders(self):
        rng = random.Random(42)  # fixed seed: the same data every time
        now = timezone.now()
        tables = list(Table.objects.filter(active=True))
        restaurants = list(Restaurant.objects.filter(active=True))
        created = 0

        # 1) History: ~4 orders a day for the last 30 days, mostly served and paid.
        n = 0
        for day in range(30, 0, -1):
            for _ in range(rng.randint(2, 6)):
                n += 1
                when = (now - timedelta(days=day)).replace(hour=rng.randint(12, 23), minute=rng.randint(0, 59))
                status = "CANCELLED" if rng.random() < 0.1 else "SERVED"
                order = self.make_order(n, rng.choice(restaurants), rng.choice(tables), status, when, rng)
                if order is None:
                    continue
                created += 1
                if status == "SERVED":
                    paid_at = when + timedelta(minutes=rng.randint(30, 70))
                    Order.objects.filter(pk=order.pk).update(paid=True, paid_at=paid_at,
                                                             bill_requested_at=paid_at - timedelta(minutes=5))
                    if rng.random() < 0.5:
                        self.add_review(order, when + timedelta(hours=1), rng)

        # 2) Live orders right now (n 300+), one per status, spread over a few tables.
        live = [("NEW", 2), ("NEW", 2), ("WAITER", 5), ("CONFIRMED", 5), ("PREPARING", 7),
                ("PREPARING", 7), ("READY", 9), ("SERVED", 12), ("SERVED", 12)]
        for i, (status, table_no) in enumerate(live):
            table = Table.objects.filter(number=table_no).first() or tables[0]
            when = now - timedelta(minutes=5 + i * 4)
            order = self.make_order(300 + i, restaurants[i % len(restaurants)], table, status, when, rng)
            if order is not None:
                created += 1
                if status == "SERVED":  # table 12 has asked for the bill
                    Order.objects.filter(pk=order.pk).update(bill_requested_at=now - timedelta(minutes=2))
        return created

    def add_review(self, order, when, rng):
        rating = rng.choices([5, 4, 3, 2, 1], weights=[45, 30, 13, 8, 4])[0]
        comment = rng.choice(GOOD if rating >= 4 else OK if rating == 3 else BAD)
        review = Review.objects.create(order=order, restaurant=order.restaurant, rating=rating, comment=comment,
                                       name=rng.choice(NAMES), hidden=rng.random() < 0.03)
        update = {"created_at": when}
        if rng.random() < 0.3:
            update.update(reply=REPLIES[0] if rating >= 4 else REPLIES[1], reply_at=when + timedelta(hours=3))
        Review.objects.filter(pk=review.pk).update(**update)
        for line in order.items.filter(menu_item__kind="food"):
            DishRating.objects.create(review=review, menu_item=line.menu_item,
                                      rating=max(1, min(5, rating + rng.choice([-1, 0, 0, 1]))))
