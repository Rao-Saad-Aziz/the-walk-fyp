"""
API tests for THE WALK.  Run with:   python manage.py test core
They use a throwaway test database, never db.sqlite3.
"""
import io
import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from .models import MenuItem, Order, QuickFilter, Restaurant, Table

User = get_user_model()
TEMP_MEDIA = tempfile.mkdtemp(prefix="thewalk-test-media-")
GOOD_PW = "Tandoor!Night42"


def make_restaurant(name, login, password=GOOD_PW, active=True):
    user = User.objects.create_user(username=login, password=password, is_active=active)
    return Restaurant.objects.create(user=user, name=name, active=active)


def png_bytes(size=(20, 20), fmt="PNG"):
    buffer = io.BytesIO()
    Image.new("RGB", size, "orange").save(buffer, fmt)
    return buffer.getvalue()


# A fast password hasher keeps the suite quick; real logins still use Django's strong default.
@override_settings(MEDIA_ROOT=TEMP_MEDIA, PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class BaseTest(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()  # reset rate-limit counters between tests
        self.admin = User.objects.create_superuser("boss", password=GOOD_PW)
        self.alpha = make_restaurant("Alpha Grill", "alpha")
        self.beta = make_restaurant("Beta Bites", "beta")
        self.table = Table.objects.create(number=1)
        self.burger = MenuItem.objects.create(restaurant=self.alpha, name="Burger", category="Burgers", price=500)
        self.fries = MenuItem.objects.create(restaurant=self.alpha, name="Fries", category="Sides", price=200)
        self.pasta = MenuItem.objects.create(restaurant=self.beta, name="Pasta", category="Pasta", price=900)

    # helpers
    def login(self, username, password=GOOD_PW):
        return self.client.post("/api/auth/login/", {"username": username, "password": password}, format="json")

    def auth_as(self, username, password=GOOD_PW):
        token = self.login(username, password).json()["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        return token

    def place_order(self, restaurant, lines, table=None):
        self.client.credentials()  # customers are anonymous
        return self.client.post("/api/orders/", {
            "table": (table or self.table).id, "restaurant": restaurant.id,
            "items": [{"menu_item": item.id, "quantity": qty} for item, qty in lines],
        }, format="json")


class AuthTests(BaseTest):
    def test_admin_and_restaurant_login_return_their_role(self):
        self.assertEqual(self.login("boss").json()["role"], "admin")
        body = self.login("alpha").json()
        self.assertEqual(body["role"], "restaurant")
        self.assertEqual(body["restaurant_id"], self.alpha.id)

    def test_wrong_password_rejected(self):
        self.assertEqual(self.login("alpha", "nope").status_code, 401)

    def test_deactivated_restaurant_cannot_log_in(self):
        self.auth_as("boss")
        self.client.delete(f"/api/restaurants/{self.alpha.id}/")
        self.client.credentials()
        self.assertEqual(self.login("alpha").status_code, 401)

    def test_change_password_rotates_token_and_enforces_rules(self):
        old_token = self.auth_as("alpha")
        weak = self.client.post("/api/auth/change-password/", {"old_password": GOOD_PW, "new_password": "12345678"}, format="json")
        self.assertEqual(weak.status_code, 400)
        ok = self.client.post("/api/auth/change-password/", {"old_password": GOOD_PW, "new_password": "Biryani#Plate77"}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertNotEqual(ok.json()["token"], old_token)
        self.client.credentials()
        self.assertEqual(self.login("alpha").status_code, 401)
        self.assertEqual(self.login("alpha", "Biryani#Plate77").status_code, 200)

    def test_login_is_rate_limited(self):
        for _ in range(10):
            self.login("alpha", "wrong")
        self.assertEqual(self.login("alpha", "wrong").status_code, 429)


class RestaurantAdminTests(BaseTest):
    def test_admin_creates_restaurant_with_working_login(self):
        self.auth_as("boss")
        res = self.client.post("/api/auth/restaurants/", {"name": "Chai Spot", "username": "chai", "password": GOOD_PW}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["username"], "chai")
        self.client.credentials()
        self.assertEqual(self.login("chai").json()["role"], "restaurant")

    def test_create_rejects_duplicates_weak_passwords_and_bad_ranking(self):
        self.auth_as("boss")
        url = "/api/auth/restaurants/"
        self.assertEqual(self.client.post(url, {"name": "X", "username": "ALPHA", "password": GOOD_PW}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"name": "X", "username": "newone", "password": "password"}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"name": "X", "username": "newtwo", "password": GOOD_PW, "ranking": "abc"}, format="json").status_code, 400)
        self.assertFalse(User.objects.filter(username__in=["newone", "newtwo"]).exists())

    def test_only_admin_can_create_restaurants(self):
        self.auth_as("alpha")
        res = self.client.post("/api/auth/restaurants/", {"name": "X", "username": "x1", "password": GOOD_PW}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_usernames_hidden_from_public_but_visible_to_admin(self):
        self.assertNotIn("username", self.client.get("/api/restaurants/").json()[0])
        self.auth_as("boss")
        self.assertIn("username", self.client.get("/api/restaurants/").json()[0])

    def test_restaurant_cannot_change_login_or_placement(self):
        self.auth_as("alpha")
        self.client.patch(f"/api/restaurants/{self.alpha.id}/", {"username": "hijack", "sponsored": True, "ranking": 99}, format="json")
        self.alpha.refresh_from_db()
        self.assertEqual(self.alpha.user.username, "alpha")
        self.assertFalse(self.alpha.sponsored)
        self.assertEqual(self.alpha.ranking, 0)


class IsolationTests(BaseTest):
    def test_restaurant_sees_only_its_own_items_and_orders(self):
        self.place_order(self.alpha, [(self.burger, 1)])
        self.place_order(self.beta, [(self.pasta, 1)])
        self.auth_as("alpha")
        items = self.client.get("/api/menu-items/").json()
        self.assertEqual({i["restaurant"] for i in items}, {self.alpha.id})
        orders = self.client.get("/api/orders/").json()
        self.assertEqual([o["restaurant"] for o in orders], [self.alpha.id])

    def test_restaurant_cannot_touch_another_restaurants_item(self):
        self.auth_as("alpha")
        self.assertEqual(self.client.patch(f"/api/menu-items/{self.pasta.id}/", {"price": 1}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/menu-items/{self.pasta.id}/").status_code, 404)

    def test_new_item_always_belongs_to_the_logged_in_restaurant(self):
        self.auth_as("alpha")
        res = self.client.post("/api/menu-items/", {"name": "Sneaky", "price": "10", "restaurant": self.beta.id}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["restaurant"], self.alpha.id)

    def test_orders_list_requires_login(self):
        self.assertEqual(self.client.get("/api/orders/").status_code, 401)


class OrderTests(BaseTest):
    def test_valid_order_totals_and_returns_tracking_code(self):
        res = self.place_order(self.alpha, [(self.burger, 2), (self.fries, 1)])
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["total"], "1200.00")
        self.assertIn("tracking_code", res.json())
        self.assertEqual(res.json()["items"][0]["menu_item_name"], "Burger")

    def test_bad_line_leaves_no_partial_order(self):
        res = self.place_order(self.alpha, [(self.burger, 1), (self.pasta, 1)])  # pasta is Beta's
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_quantity_limits_and_unavailable_items(self):
        self.assertEqual(self.place_order(self.alpha, [(self.burger, 0)]).status_code, 400)
        self.assertEqual(self.place_order(self.alpha, [(self.burger, 51)]).status_code, 400)
        self.burger.available = False
        self.burger.save()
        self.assertEqual(self.place_order(self.alpha, [(self.burger, 1)]).status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_status_must_follow_the_workflow(self):
        order_id = self.place_order(self.alpha, [(self.burger, 1)]).json()["id"]
        self.auth_as("alpha")
        url = f"/api/orders/{order_id}/set_status/"
        self.assertEqual(self.client.post(url, {"status": "SERVED"}, format="json").status_code, 400)
        for step in ["CONFIRMED", "PREPARING"]:
            self.assertEqual(self.client.post(url, {"status": step}, format="json").status_code, 200)
        self.assertEqual(self.client.post(url, {"status": "CANCELLED"}, format="json").status_code, 400)  # too late
        for step in ["READY", "SERVED"]:
            self.assertEqual(self.client.post(url, {"status": step}, format="json").status_code, 200)
        self.assertEqual(self.client.post(url, {"status": "NEW"}, format="json").status_code, 400)  # finished

    def test_other_restaurant_cannot_change_status(self):
        order_id = self.place_order(self.alpha, [(self.burger, 1)]).json()["id"]
        self.auth_as("beta")
        self.assertEqual(self.client.post(f"/api/orders/{order_id}/set_status/", {"status": "CONFIRMED"}, format="json").status_code, 404)

    def test_tracking_only_with_the_secret_code(self):
        code = self.place_order(self.alpha, [(self.burger, 1)]).json()["tracking_code"]
        mine = self.client.post("/api/orders/track/", {"codes": [code, "junk"]}, format="json").json()
        self.assertEqual(len(mine), 1)
        guess = self.client.post("/api/orders/track/", {"codes": ["00000000-0000-0000-0000-000000000000"]}, format="json").json()
        self.assertEqual(guess, [])

    @override_settings(REST_FRAMEWORK={
        "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.TokenAuthentication"],
        "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
        "DEFAULT_THROTTLE_RATES": {"login": "10/min", "order_create": "3/min", "order_track": "300/min"},
    })
    def test_order_placement_is_rate_limited(self):
        codes = [self.place_order(self.alpha, [(self.burger, 1)]).status_code for _ in range(4)]
        self.assertEqual(codes, [201, 201, 201, 429])

    def test_ordered_item_cannot_be_deleted(self):
        self.place_order(self.alpha, [(self.burger, 1)])
        self.auth_as("alpha")
        res = self.client.delete(f"/api/menu-items/{self.burger.id}/")
        self.assertEqual(res.status_code, 400)
        self.assertIn("past orders", str(res.json()))


class UploadTests(BaseTest):
    def upload(self, content, name, content_type):
        self.auth_as("alpha")
        return self.client.patch(f"/api/menu-items/{self.burger.id}/",
                                 {"image": SimpleUploadedFile(name, content, content_type=content_type)}, format="multipart")

    def test_valid_png_accepted(self):
        self.assertEqual(self.upload(png_bytes(), "pic.png", "image/png").status_code, 200)

    def test_non_image_rejected(self):
        self.assertEqual(self.upload(b"not an image", "pic.png", "image/png").status_code, 400)

    def test_disallowed_format_rejected(self):
        res = self.upload(png_bytes(fmt="BMP"), "pic.bmp", "image/bmp")
        self.assertEqual(res.status_code, 400)
        self.assertIn("JPEG, PNG, WebP or GIF", str(res.json()))

    @override_settings(MAX_UPLOAD_MB=0)
    def test_oversized_image_rejected(self):
        res = self.upload(png_bytes(), "pic.png", "image/png")
        self.assertEqual(res.status_code, 400)
        self.assertIn("MB or smaller", str(res.json()))


class MenuEditingTests(BaseTest):
    def test_restaurant_edits_its_own_item(self):
        self.auth_as("alpha")
        res = self.client.patch(f"/api/menu-items/{self.burger.id}/",
                                {"name": " Zinger Burger ", "price": "650", "category": "Burgers", "description": "Crispy"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.burger.refresh_from_db()
        self.assertEqual((self.burger.name, str(self.burger.price), self.burger.description), ("Zinger Burger", "650.00", "Crispy"))

    def test_price_and_name_are_validated(self):
        self.auth_as("alpha")
        url = f"/api/menu-items/{self.burger.id}/"
        self.assertEqual(self.client.patch(url, {"price": "0"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"price": "-5"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"name": "   "}, format="json").status_code, 400)

    def test_edit_cannot_move_item_to_another_restaurant(self):
        self.auth_as("alpha")
        self.client.patch(f"/api/menu-items/{self.burger.id}/", {"restaurant": self.beta.id}, format="json")
        self.burger.refresh_from_db()
        self.assertEqual(self.burger.restaurant, self.alpha)

    def test_edited_price_does_not_change_past_orders(self):
        self.place_order(self.alpha, [(self.burger, 1)])
        self.auth_as("alpha")
        self.client.patch(f"/api/menu-items/{self.burger.id}/", {"price": "999"}, format="json")
        order = self.client.get("/api/orders/").json()[0]
        self.assertEqual((order["total"], order["items"][0]["unit_price"]), ("500.00", "500.00"))


class OpenClosedAndSoldOutTests(BaseTest):
    def test_closed_restaurant_is_listed_but_takes_no_orders(self):
        self.auth_as("alpha")
        self.assertEqual(self.client.patch(f"/api/restaurants/{self.alpha.id}/", {"is_open": False}, format="json").status_code, 200)
        self.client.credentials()
        listed = {r["id"]: r for r in self.client.get("/api/restaurants/").json()}
        self.assertFalse(listed[self.alpha.id]["is_open"])
        res = self.place_order(self.alpha, [(self.burger, 1)])
        self.assertEqual(res.status_code, 400)
        self.assertIn("isn't taking orders", res.json()["error"])

    def test_restaurant_cannot_close_another_restaurant(self):
        self.auth_as("beta")
        self.assertEqual(self.client.patch(f"/api/restaurants/{self.alpha.id}/", {"is_open": False}, format="json").status_code, 404)
        self.alpha.refresh_from_db()
        self.assertTrue(self.alpha.is_open)

    def test_sold_out_item_is_shown_but_cannot_be_ordered(self):
        self.auth_as("alpha")
        self.client.patch(f"/api/menu-items/{self.fries.id}/", {"sold_out": True}, format="json")
        self.client.credentials()
        public = {i["id"]: i for i in self.client.get("/api/menu-items/").json()}
        self.assertTrue(public[self.fries.id]["sold_out"])
        res = self.place_order(self.alpha, [(self.burger, 1), (self.fries, 1)])
        self.assertEqual(res.status_code, 400)
        self.assertIn("sold out", res.json()["error"])
        self.assertEqual(Order.objects.count(), 0)


class NoteTests(BaseTest):
    def test_order_and_item_notes_are_saved_and_shown_to_the_restaurant(self):
        self.client.credentials()
        res = self.client.post("/api/orders/", {
            "table": self.table.id, "restaurant": self.alpha.id, "note": "  Nut allergy ",
            "items": [{"menu_item": self.burger.id, "quantity": 1, "note": "no onions"}, {"menu_item": self.fries.id, "quantity": 1}],
        }, format="json")
        self.assertEqual(res.status_code, 201)
        self.auth_as("alpha")
        order = self.client.get("/api/orders/").json()[0]
        self.assertEqual(order["note"], "Nut allergy")
        self.assertEqual([i["note"] for i in order["items"]], ["no onions", ""])

    def test_overlong_notes_rejected(self):
        self.client.credentials()
        base = {"table": self.table.id, "restaurant": self.alpha.id}
        long_item = self.client.post("/api/orders/", {**base, "items": [{"menu_item": self.burger.id, "note": "x" * 141}]}, format="json")
        long_order = self.client.post("/api/orders/", {**base, "note": "x" * 301, "items": [{"menu_item": self.burger.id}]}, format="json")
        self.assertEqual((long_item.status_code, long_order.status_code), (400, 400))
        self.assertEqual(Order.objects.count(), 0)


class BillTests(BaseTest):
    def place_two(self):
        """One customer orders from two restaurants; returns (alpha order, beta order) JSON."""
        a = self.place_order(self.alpha, [(self.burger, 2)]).json()
        b = self.place_order(self.beta, [(self.pasta, 1)]).json()
        return a, b

    def request_bill(self, codes):
        self.client.credentials()
        return self.client.post("/api/orders/request_bill/", {"codes": codes}, format="json")

    def test_bill_request_flags_all_of_the_customers_orders(self):
        a, b = self.place_two()
        res = self.request_bill([a["tracking_code"], b["tracking_code"]])
        self.assertEqual(res.status_code, 200)
        self.assertTrue(all(o["bill_requested_at"] for o in res.json()))
        # Combined bill across both restaurants: 2×500 + 900.
        self.assertEqual(sum(float(o["total"]) for o in res.json()), 1900)

    def test_bill_request_skips_cancelled_and_needs_something_to_pay(self):
        a, b = self.place_two()
        Order.objects.filter(id=b["id"]).update(status="CANCELLED")
        self.request_bill([a["tracking_code"], b["tracking_code"]])
        self.assertIsNone(Order.objects.get(id=b["id"]).bill_requested_at)
        self.assertEqual(self.request_bill([b["tracking_code"]]).status_code, 400)
        self.assertEqual(self.request_bill(["00000000-0000-0000-0000-000000000000"]).status_code, 400)

    def test_admin_settles_the_whole_table_bill(self):
        a, b = self.place_two()
        self.request_bill([a["tracking_code"], b["tracking_code"]])
        self.auth_as("boss")
        res = self.client.post("/api/orders/mark_paid/", {"ids": [a["id"], b["id"]]}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(all(o["paid"] and o["paid_at"] for o in res.json()))

    def test_restaurant_can_only_mark_its_own_orders_paid(self):
        a, b = self.place_two()
        self.auth_as("alpha")
        self.assertEqual(self.client.post("/api/orders/mark_paid/", {"ids": [a["id"], b["id"]]}, format="json").status_code, 404)
        self.assertFalse(Order.objects.get(id=a["id"]).paid)  # nothing changed
        self.assertEqual(self.client.post("/api/orders/mark_paid/", {"ids": [a["id"]]}, format="json").status_code, 200)
        self.assertTrue(Order.objects.get(id=a["id"]).paid)

    def test_customers_cannot_mark_orders_paid(self):
        a, _ = self.place_two()
        self.client.credentials()
        self.assertEqual(self.client.post("/api/orders/mark_paid/", {"ids": [a["id"]]}, format="json").status_code, 401)

    def test_paid_order_cannot_be_cancelled_and_cancelled_cannot_be_paid(self):
        a, b = self.place_two()
        self.auth_as("boss")
        self.client.post("/api/orders/mark_paid/", {"ids": [a["id"]]}, format="json")
        res = self.client.post(f"/api/orders/{a['id']}/set_status/", {"status": "CANCELLED"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.client.post(f"/api/orders/{b['id']}/set_status/", {"status": "CANCELLED"}, format="json")
        self.assertEqual(self.client.post("/api/orders/mark_paid/", {"ids": [b["id"]]}, format="json").status_code, 400)


class SalesReportTests(BaseTest):
    def setUp(self):
        super().setUp()
        from datetime import datetime, timedelta
        from django.utils import timezone
        tz = timezone.get_current_timezone()
        today_1pm = timezone.make_aware(datetime.combine(timezone.localdate(), datetime.min.time()), tz) + timedelta(hours=13)

        a = self.place_order(self.alpha, [(self.burger, 2)]).json()["id"]          # 1000
        b = self.place_order(self.beta, [(self.pasta, 1)]).json()["id"]            # 900, paid
        c = self.place_order(self.alpha, [(self.fries, 1)]).json()["id"]           # 200, cancelled
        old = self.place_order(self.alpha, [(self.burger, 1), (self.fries, 1)]).json()["id"]  # 700, 10 days ago
        Order.objects.filter(id__in=[a, b, c]).update(created_at=today_1pm)
        Order.objects.filter(id=old).update(created_at=today_1pm - timedelta(days=10))
        Order.objects.filter(id=b).update(paid=True)
        Order.objects.filter(id=c).update(status="CANCELLED")

    def report(self, days="7"):
        return self.client.get(f"/api/reports/sales/?days={days}")

    def test_only_admin_can_see_reports(self):
        self.client.credentials()
        self.assertEqual(self.report().status_code, 401)
        self.auth_as("alpha")
        self.assertEqual(self.report().status_code, 403)
        self.auth_as("boss")
        self.assertEqual(self.report().status_code, 200)
        self.assertEqual(self.report("12").status_code, 400)

    def test_last_7_days_totals_exclude_cancelled_and_older_orders(self):
        self.auth_as("boss")
        data = self.report("7").json()
        s = data["summary"]
        self.assertEqual((s["orders"], s["revenue"], s["collected"], s["outstanding"], s["cancelled"]),
                         (2, "1900.00", "900.00", "1000.00", 1))
        self.assertEqual(s["average_order"], "950.00")
        self.assertEqual(len(data["by_day"]), 7)  # every day present, even empty ones
        self.assertEqual(data["by_day"][-1]["revenue"], "1900.00")
        self.assertEqual(data["by_restaurant"][0], {"restaurant": "Alpha Grill", "orders": 1, "revenue": "1000.00"})

    def test_best_sellers_and_busy_hours(self):
        self.auth_as("boss")
        data = self.report("0").json()  # all time, includes the old order
        self.assertEqual(data["summary"]["revenue"], "2600.00")
        top = data["best_sellers"][0]
        self.assertEqual((top["item"], top["quantity"], top["revenue"]), ("Burger", 3, "1500.00"))
        self.assertNotIn("Fries", [b["item"] for b in data["best_sellers"] if b["quantity"] > 1])
        hours = {h["hour"]: h["orders"] for h in data["busy_hours"]}
        self.assertEqual(len(hours), 24)
        self.assertEqual(hours[13], 3)  # grouped in local time, not UTC
        self.assertEqual(len(data["by_day"]), 11)  # from the first order day to today


class ReviewTests(BaseTest):
    def served_order(self, restaurant=None, lines=None):
        """Place an order and move it to Served; returns the order JSON (with tracking code)."""
        order = self.place_order(restaurant or self.alpha, lines or [(self.burger, 1), (self.fries, 1)]).json()
        Order.objects.filter(id=order["id"]).update(status="SERVED")
        return order

    def review(self, code, rating=5, **extra):
        self.client.credentials()
        return self.client.post("/api/reviews/", {"code": code, "rating": rating, **extra}, format="json")

    def test_customer_reviews_a_served_order_once(self):
        order = self.served_order()
        res = self.review(order["tracking_code"], 4, comment="Great burger", name="Ali",
                          dishes={str(self.burger.id): 5, str(self.fries.id): 3})
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.json()["verified"])
        self.assertEqual(self.review(order["tracking_code"], 1).status_code, 400)  # only one per order
        # The customer's tracking shows the stars they gave.
        tracked = self.client.post("/api/orders/track/", {"codes": [order["tracking_code"]]}, format="json").json()
        self.assertEqual(tracked[0]["review_rating"], 4)

    def test_only_served_orders_and_real_codes_can_be_reviewed(self):
        order = self.place_order(self.alpha, [(self.burger, 1)]).json()  # still NEW
        self.assertEqual(self.review(order["tracking_code"]).status_code, 400)
        self.assertEqual(self.review("00000000-0000-0000-0000-000000000000").status_code, 404)
        served = self.served_order()
        self.assertEqual(self.review(served["tracking_code"], 6).status_code, 400)  # stars 1–5 only
        # Can't rate a dish that wasn't in the order.
        self.assertEqual(self.review(served["tracking_code"], 5, dishes={str(self.pasta.id): 5}).status_code, 400)

    def test_ratings_and_summary_shown_publicly(self):
        for stars in (5, 4, 4):
            self.review(self.served_order()["tracking_code"], stars, dishes={str(self.burger.id): stars})
        self.client.credentials()
        alpha = next(r for r in self.client.get("/api/restaurants/").json() if r["id"] == self.alpha.id)
        self.assertEqual((alpha["avg_rating"], alpha["rating_count"]), (4.3, 3))
        burger = next(i for i in self.client.get("/api/menu-items/").json() if i["id"] == self.burger.id)
        self.assertEqual((burger["avg_rating"], burger["rating_count"]), (4.3, 3))
        data = self.client.get(f"/api/reviews/?restaurant={self.alpha.id}&sort=lowest").json()
        self.assertEqual(data["summary"]["distribution"], {"5": 1, "4": 2, "3": 0, "2": 0, "1": 0})
        self.assertEqual(data["results"][0]["rating"], 4)
        self.assertNotIn("order", data["results"][0])  # staff-only details stay private
        only_fives = self.client.get(f"/api/reviews/?restaurant={self.alpha.id}&stars=5").json()["results"]
        self.assertEqual([r["rating"] for r in only_fives], [5])

    def test_paging(self):
        for _ in range(7):
            self.review(self.served_order()["tracking_code"], 5)
        first = self.client.get(f"/api/reviews/?restaurant={self.alpha.id}").json()
        second = self.client.get(f"/api/reviews/?restaurant={self.alpha.id}&page=2").json()
        self.assertEqual((len(first["results"]), first["has_more"]), (5, True))
        self.assertEqual((len(second["results"]), second["has_more"]), (2, False))

    def test_restaurant_replies_only_to_its_own_reviews(self):
        review_id = self.review(self.served_order()["tracking_code"], 5).json()["id"]
        self.auth_as("beta")
        self.assertEqual(self.client.post(f"/api/reviews/{review_id}/reply/", {"reply": "Hi"}, format="json").status_code, 403)
        self.auth_as("alpha")
        res = self.client.post(f"/api/reviews/{review_id}/reply/", {"reply": "Thanks for visiting!"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.client.credentials()
        public = self.client.get(f"/api/reviews/?restaurant={self.alpha.id}").json()["results"][0]
        self.assertEqual(public["reply"], "Thanks for visiting!")

    def test_admin_hides_reviews_and_they_stop_counting(self):
        keep = self.review(self.served_order()["tracking_code"], 5).json()["id"]
        rude = self.review(self.served_order()["tracking_code"], 1, comment="rude words").json()["id"]
        self.auth_as("alpha")
        self.assertEqual(self.client.post(f"/api/reviews/{rude}/hide/", format="json").status_code, 403)
        self.auth_as("boss")
        self.assertEqual(self.client.post(f"/api/reviews/{rude}/hide/", {"hidden": True}, format="json").status_code, 200)
        self.client.credentials()
        data = self.client.get(f"/api/reviews/?restaurant={self.alpha.id}").json()
        self.assertEqual(([r["id"] for r in data["results"]], data["summary"]["average"]), ([keep], 5.0))
        # Staff still see it, marked hidden; a restaurant only sees its own reviews.
        self.auth_as("alpha")
        staff = self.client.get("/api/reviews/?manage=1").json()["results"]
        self.assertTrue(any(r["id"] == rude and r["hidden"] for r in staff))
        self.auth_as("beta")
        self.assertEqual(self.client.get("/api/reviews/?manage=1").json()["results"], [])
        self.client.credentials()
        self.assertEqual(self.client.get("/api/reviews/?manage=1").status_code, 401)

    def test_review_photo_uses_upload_checks(self):
        code = self.served_order()["tracking_code"]
        self.client.credentials()
        bad = SimpleUploadedFile("x.png", b"not an image", content_type="image/png")
        self.assertEqual(self.client.post("/api/reviews/", {"code": code, "rating": 5, "photo": bad}).status_code, 400)
        good = SimpleUploadedFile("meal.png", png_bytes(), content_type="image/png")
        res = self.client.post("/api/reviews/", {"code": code, "rating": 5, "photo": good,
                                                 "dishes": f'{{"{self.burger.id}": 4}}'})
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.json()["photo"])
        self.assertEqual(res.json()["dishes"], [{"name": "Burger", "rating": 4}])


class DrinkTests(BaseTest):
    def test_items_are_food_unless_marked_as_drinks(self):
        self.auth_as("alpha")
        food = self.client.post("/api/menu-items/", {"name": "Wrap", "price": "300", "category": "Wraps"}, format="json").json()
        drink = self.client.post("/api/menu-items/", {"name": "Lassi", "price": "250", "kind": "drink",
                                                      "category": "Whatever", "description": "Sweet"}, format="json").json()
        self.assertEqual(food["kind"], "food")
        self.assertEqual((drink["kind"], drink["category"]), ("drink", "Drinks"))  # drinks always group together
        bad = self.client.post("/api/menu-items/", {"name": "X", "price": "1", "kind": "snack"}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_drinks_order_like_any_item(self):
        lassi = MenuItem.objects.create(restaurant=self.alpha, name="Lassi", category="Drinks", kind="drink", price=250)
        res = self.place_order(self.alpha, [(self.burger, 1), (lassi, 2)])
        self.assertEqual((res.status_code, res.json()["total"]), (201, "1000.00"))

    def test_seed_demo_adds_drinks_and_shawarma_without_duplicates(self):
        from django.core.management import call_command
        call_command("seed_demo", stdout=io.StringIO())
        call_command("seed_demo", stdout=io.StringIO())  # safe to run twice
        self.assertEqual(MenuItem.objects.filter(kind="drink", restaurant__name="Holihens").count(), 2)
        self.assertEqual(MenuItem.objects.filter(name="Chicken Shawarma").count(), 1)


class QuickFilterTests(BaseTest):
    URL = "/api/quick-filters/"

    def test_starting_chips_are_there_and_public(self):
        self.client.credentials()
        labels = [c["label"] for c in self.client.get(self.URL).json()]
        self.assertEqual(labels[:4], ["Burgers", "Shawarma", "Fries", "Pizza"])  # the old hard-coded chips, in order
        self.assertIn("Biryani", labels)
        self.assertEqual(labels[-1], "Drinks")

    def test_only_admin_can_change_chips(self):
        chip = {"label": "Karahi", "emoji": "🥘", "keywords": "karahi"}
        self.client.credentials()
        self.assertEqual(self.client.post(self.URL, chip, format="json").status_code, 401)
        self.auth_as("alpha")
        self.assertEqual(self.client.post(self.URL, chip, format="json").status_code, 403)
        burgers = QuickFilter.objects.get(label="Burgers")
        self.assertEqual(self.client.delete(f"{self.URL}{burgers.id}/").status_code, 403)
        self.assertTrue(QuickFilter.objects.filter(label="Burgers").exists())

    def test_admin_adds_edits_and_deletes_a_chip(self):
        self.auth_as("boss")
        res = self.client.post(self.URL, {"label": " Karahi ", "emoji": "🥘", "keywords": "Karahi,  HANDI ,,"}, format="json")
        self.assertEqual(res.status_code, 201)
        chip = res.json()
        self.assertEqual((chip["label"], chip["keywords"]), ("Karahi", "karahi, handi"))  # tidied up
        self.assertEqual(chip["position"], QuickFilter.objects.order_by("-position").first().position)  # added last
        res = self.client.patch(f"{self.URL}{chip['id']}/", {"label": "Karahi & Handi"}, format="json")
        self.assertEqual(res.json()["label"], "Karahi & Handi")
        self.assertEqual(self.client.delete(f"{self.URL}{chip['id']}/").status_code, 204)

    def test_chip_rules(self):
        self.auth_as("boss")
        dup = self.client.post(self.URL, {"label": "burgers", "keywords": "x"}, format="json")
        self.assertEqual(dup.status_code, 400)  # same name, any case
        no_words = self.client.post(self.URL, {"label": "Soup", "keywords": " , "}, format="json")
        self.assertEqual(no_words.status_code, 400)
        drinks_only = self.client.post(self.URL, {"label": "Shakes", "drinks": True}, format="json")
        self.assertEqual(drinks_only.status_code, 201)  # a drinks chip needs no words
