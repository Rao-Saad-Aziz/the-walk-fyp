from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from core.models import MenuItem, Restaurant, Table

# name, login, password, sponsored, ranking, [(item, category, price), ...]
DEMO_RESTAURANTS = [
    ("Holihens", "holihens", "holihens123", True, 10,
     [("Large Pizza", "Pizza", 1499), ("Chicken Burger", "Burgers", 699), ("Loaded Fries", "Sides", 499)]),
    ("Pizza Melts", "pizzamelts", "pizzamelts123", False, 8,
     [("Cheese Pizza", "Pizza", 1299), ("Pasta Alfredo", "Pasta", 899), ("Garlic Bread", "Sides", 399)]),
    ("The Grill", "thegrill", "thegrill123", False, 7,
     [("Grilled Chicken", "Grill", 1199), ("Steak Burger", "Burgers", 999), ("BBQ Platter", "Grill", 1599)]),
]


class Command(BaseCommand):
    help = "Create demo admin, tables, restaurants and menu items (safe to run more than once)."

    def handle(self, *args, **kwargs):
        User = get_user_model()

        admin, _ = User.objects.get_or_create(username="admin")
        admin.is_staff = True
        admin.is_superuser = True
        admin.set_password("admin123")
        admin.save()

        for number in range(1, 21):
            Table.objects.get_or_create(number=number)

        for name, login, password, sponsored, ranking, items in DEMO_RESTAURANTS:
            user, _ = User.objects.get_or_create(username=login)
            user.is_staff = False
            user.is_superuser = False
            user.is_active = True
            user.set_password(password)
            user.save()
            restaurant, _ = Restaurant.objects.get_or_create(
                user=user, defaults={"name": name, "sponsored": sponsored, "ranking": ranking})
            for i, (item_name, category, price) in enumerate(items):
                MenuItem.objects.get_or_create(restaurant=restaurant, name=item_name,
                                               defaults={"category": category, "price": price, "featured": i < 2})

        self.stdout.write(self.style.SUCCESS("Demo data created. Admin: admin/admin123"))
