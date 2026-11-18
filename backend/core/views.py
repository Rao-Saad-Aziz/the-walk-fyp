import uuid
from decimal import Decimal

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import ProtectedError
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import MenuItem, Order, OrderItem, QuickFilter, Restaurant, Table
from .serializers import (MenuItemSerializer, OrderSerializer, QuickFilterSerializer, RestaurantSerializer,
                          TableSerializer)
from .reviews import with_item_ratings, with_restaurant_ratings
from .throttles import LoginThrottle, OrderCreateThrottle, OrderTrackThrottle

User = get_user_model()


# --- Helpers ------------------------------------------------------------------

def is_admin(user):
    return bool(user and user.is_authenticated and user.is_staff and user.is_superuser)


def restaurant_for(user):
    """The active restaurant this login belongs to, or None (admins and visitors have none)."""
    if not user or not user.is_authenticated:
        return None
    return Restaurant.objects.filter(user=user, active=True).first()


def parse_tracking_codes(raw):
    """Turn the customer's list of tracking codes into UUIDs (max 20, junk ignored), or None if it isn't a list."""
    if not isinstance(raw, list):
        return None
    valid = []
    for code in raw[:20]:
        try:
            valid.append(uuid.UUID(str(code)))
        except ValueError:
            pass
    return valid


def password_problems(password, user):
    """Run Django's password rules; return a readable message, or None if the password is fine."""
    try:
        validate_password(password, user)
    except DjangoValidationError as exc:
        return " ".join(exc.messages)
    return None


# --- Auth -----------------------------------------------------------------------

@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginThrottle])
def login_view(request):
    username = str(request.data.get("username", "")).strip()
    password = str(request.data.get("password", ""))
    user = authenticate(request, username=username, password=password)  # also rejects inactive users
    if user is None:
        return Response({"error": "Invalid username or password."}, status=401)

    if user.is_superuser:
        token, _ = Token.objects.get_or_create(user=user)
        return Response({"token": token.key, "role": "admin", "username": user.username})

    restaurant = restaurant_for(user)
    if restaurant:
        token, _ = Token.objects.get_or_create(user=user)
        return Response({
            "token": token.key, "role": "restaurant", "username": user.username,
            "restaurant_id": restaurant.id, "restaurant_name": restaurant.name,
        })
    # A valid account that is neither admin nor an active restaurant gets the same generic answer.
    return Response({"error": "Invalid username or password."}, status=401)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    old = str(request.data.get("old_password", ""))
    new = str(request.data.get("new_password", ""))
    if not request.user.check_password(old):
        return Response({"error": "Current password is incorrect."}, status=400)
    problem = password_problems(new, request.user)
    if problem:
        return Response({"error": problem}, status=400)
    request.user.set_password(new)
    request.user.save()
    # Sign out every other device by replacing the token.
    Token.objects.filter(user=request.user).delete()
    token = Token.objects.create(user=request.user)
    return Response({"token": token.key, "message": "Password changed successfully."})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_restaurant(request):
    if not is_admin(request.user):
        return Response({"error": "Admin access required."}, status=403)
    name = str(request.data.get("name", "")).strip()
    username = str(request.data.get("username", "")).strip()
    password = str(request.data.get("password", ""))
    if not name or not username or not password:
        return Response({"error": "Name, username and password are required."}, status=400)
    if User.objects.filter(username__iexact=username).exists():
        return Response({"error": "That username is already in use."}, status=400)
    problem = password_problems(password, User(username=username))
    if problem:
        return Response({"error": problem}, status=400)
    try:
        ranking = max(0, int(request.data.get("ranking", 0) or 0))
    except (TypeError, ValueError):
        return Response({"error": "Ranking must be a whole number."}, status=400)
    sponsored = str(request.data.get("sponsored", "")).lower() in ("1", "true", "yes", "on")

    with transaction.atomic():
        user = User.objects.create_user(username=username, password=password, is_staff=False, is_superuser=False)
        restaurant = Restaurant.objects.create(user=user, name=name, sponsored=sponsored, ranking=ranking)
    return Response(RestaurantSerializer(restaurant, context={"request": request}).data, status=201)


# --- Restaurants ------------------------------------------------------------------

class RestaurantViewSet(viewsets.ModelViewSet):
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    serializer_class = RestaurantSerializer

    def get_permissions(self):
        return [AllowAny()] if self.action in ["list", "retrieve"] else [IsAuthenticated()]

    def get_queryset(self):
        qs = with_restaurant_ratings(Restaurant.objects.select_related("user")).order_by("-sponsored", "-ranking", "name")
        if self.action in ["list", "retrieve"]:
            return qs.filter(active=True)
        if is_admin(self.request.user):
            return qs
        restaurant = restaurant_for(self.request.user)
        return qs.filter(id=restaurant.id) if restaurant else qs.none()

    def perform_update(self, serializer):
        if is_admin(self.request.user):
            serializer.save()
            return
        restaurant = restaurant_for(self.request.user)
        instance = self.get_object()
        if restaurant and instance.id == restaurant.id:
            # Restaurants may edit their own profile, but not their placement or status.
            serializer.save(sponsored=instance.sponsored, ranking=instance.ranking, active=instance.active)
            return
        raise PermissionDenied("You do not have permission to edit this restaurant.")

    def perform_destroy(self, instance):
        if not is_admin(self.request.user):
            raise PermissionDenied("Admin access required.")
        # Soft-deactivate so historical orders remain intact, and block the login.
        with transaction.atomic():
            instance.active = False
            instance.save(update_fields=["active"])
            instance.user.is_active = False
            instance.user.save(update_fields=["is_active"])
            Token.objects.filter(user=instance.user).delete()


# --- Tables --------------------------------------------------------------------------

class TableViewSet(viewsets.ModelViewSet):
    serializer_class = TableSerializer

    def get_permissions(self):
        return [AllowAny()] if self.action in ["list", "retrieve"] else [IsAuthenticated()]

    def get_queryset(self):
        if is_admin(self.request.user):
            return Table.objects.all().order_by("number")
        return Table.objects.filter(active=True).order_by("number")

    def _require_admin(self):
        if not is_admin(self.request.user):
            raise PermissionDenied()

    def perform_create(self, serializer):
        self._require_admin()
        serializer.save()

    def perform_update(self, serializer):
        self._require_admin()
        serializer.save()

    def perform_destroy(self, instance):
        self._require_admin()
        try:
            instance.delete()
        except ProtectedError:
            raise ValidationError({"error": "This table has past orders, so it can't be deleted. Untick 'Active' instead."})


# --- Quick filters (the food chips under the customer search bar) --------------------

class QuickFilterViewSet(viewsets.ModelViewSet):
    """Anyone can read the chips; only the admin can add, edit, reorder or delete them."""
    serializer_class = QuickFilterSerializer
    queryset = QuickFilter.objects.all()

    def get_permissions(self):
        return [AllowAny()] if self.action in ["list", "retrieve"] else [IsAuthenticated()]

    def check_permissions(self, request):
        super().check_permissions(request)
        if self.action not in ["list", "retrieve"] and not is_admin(request.user):
            raise PermissionDenied("Only the admin can change the quick filters.")

    def perform_create(self, serializer):
        # New chips go at the end unless a position was given.
        if "position" not in serializer.validated_data:
            last = QuickFilter.objects.order_by("-position").first()
            serializer.save(position=(last.position + 1) if last else 0)
        else:
            serializer.save()


# --- Menu items ------------------------------------------------------------------------

class MenuItemViewSet(viewsets.ModelViewSet):
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    serializer_class = MenuItemSerializer

    def get_permissions(self):
        return [AllowAny()] if self.action in ["list", "retrieve"] else [IsAuthenticated()]

    def get_queryset(self):
        qs = with_item_ratings(MenuItem.objects.select_related("restaurant"))
        user = self.request.user
        if self.action in ["list", "retrieve"] and not user.is_authenticated:
            return qs.filter(available=True, restaurant__active=True)
        if is_admin(user):
            return qs
        restaurant = restaurant_for(user)
        return qs.filter(restaurant=restaurant) if restaurant else qs.none()

    def _check_owner(self, item):
        if not is_admin(self.request.user) and item.restaurant != restaurant_for(self.request.user):
            raise PermissionDenied()

    def perform_create(self, serializer):
        if is_admin(self.request.user):
            if not serializer.validated_data.get("restaurant"):
                raise ValidationError({"error": "Choose which restaurant this item belongs to."})
            serializer.save()
            return
        restaurant = restaurant_for(self.request.user)
        if not restaurant:
            raise PermissionDenied("Restaurant account required.")
        serializer.save(restaurant=restaurant)  # restaurants can only add to their own menu

    def perform_update(self, serializer):
        item = self.get_object()
        self._check_owner(item)
        if is_admin(self.request.user):
            serializer.save()
        else:
            serializer.save(restaurant=item.restaurant)  # can't move an item to another restaurant

    def perform_destroy(self, instance):
        self._check_owner(instance)
        try:
            instance.delete()
        except ProtectedError:
            raise ValidationError({"error": "This item appears in past orders, so it can't be deleted. "
                                            "Untick 'Available' to hide it from customers instead."})


# --- Orders ------------------------------------------------------------------------------

class OrderViewSet(viewsets.ModelViewSet):
    serializer_class = OrderSerializer
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return [AllowAny()] if self.action in ["create", "track", "request_bill"] else [IsAuthenticated()]

    def get_throttles(self):
        if self.action == "create":
            return [OrderCreateThrottle()]
        if self.action in ("track", "request_bill"):
            return [OrderTrackThrottle()]
        return []

    def get_queryset(self):
        qs = (Order.objects.select_related("restaurant", "table", "review")
              .prefetch_related("items__menu_item").order_by("-created_at"))
        if is_admin(self.request.user):
            return qs
        restaurant = restaurant_for(self.request.user)
        return qs.filter(restaurant=restaurant) if restaurant else qs.none()

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        table_id = request.data.get("table")
        restaurant_id = request.data.get("restaurant")
        items = request.data.get("items", [])
        try:
            table = Table.objects.get(pk=table_id, active=True)
            restaurant = Restaurant.objects.get(pk=restaurant_id, active=True)
        except (Table.DoesNotExist, Restaurant.DoesNotExist, TypeError, ValueError):
            return Response({"error": "Select a valid active table and restaurant."}, status=400)
        if not isinstance(items, list) or not items:
            return Response({"error": "Cart is empty."}, status=400)
        if not restaurant.is_open:
            return Response({"error": f"{restaurant.name} isn't taking orders right now."}, status=400)
        order_note = str(request.data.get("note") or "").strip()
        if len(order_note) > Order._meta.get_field("note").max_length:
            return Response({"error": "The order note is too long (300 characters max)."}, status=400)

        # Validate every line before writing anything, so a bad line never leaves a half-created order behind.
        lines = []
        for entry in items:
            try:
                item = MenuItem.objects.get(pk=entry["menu_item"], restaurant=restaurant, available=True)
                qty = int(entry.get("quantity", 1))
            except (KeyError, MenuItem.DoesNotExist, TypeError, ValueError):
                return Response({"error": "One of the items is no longer available from this restaurant."}, status=400)
            if item.sold_out:
                return Response({"error": f"Sorry, {item.name} just sold out. Please remove it from your cart."}, status=400)
            if qty < 1 or qty > 50:
                return Response({"error": "Quantity must be between 1 and 50."}, status=400)
            note = str(entry.get("note") or "").strip()
            if len(note) > OrderItem._meta.get_field("note").max_length:
                return Response({"error": f"The note for {item.name} is too long (140 characters max)."}, status=400)
            lines.append((item, qty, note))

        order = Order.objects.create(table=table, restaurant=restaurant, note=order_note)
        OrderItem.objects.bulk_create([
            OrderItem(order=order, menu_item=item, quantity=qty, unit_price=item.price, note=note)
            for item, qty, note in lines
        ])
        order.total = sum((item.price * qty for item, qty, _ in lines), Decimal("0.00"))
        order.save(update_fields=["total"])

        data = OrderSerializer(order).data
        data["tracking_code"] = str(order.tracking_code)  # only ever shown to the customer who placed it
        return Response(data, status=201)

    @action(detail=False, methods=["post"])
    def track(self, request):
        """Customers look up their own orders by the secret tracking codes they received when ordering."""
        codes = parse_tracking_codes(request.data.get("codes", []))
        if codes is None:
            return Response({"error": "codes must be a list."}, status=400)
        return Response(self._customer_orders(codes))

    @staticmethod
    def _customer_orders(codes):
        """The customer's own orders (found by their secret codes), including the codes."""
        qs = (Order.objects.select_related("restaurant", "table", "review").prefetch_related("items__menu_item")
              .filter(tracking_code__in=codes).order_by("-created_at"))
        return [{**OrderSerializer(o).data, "tracking_code": str(o.tracking_code)} for o in qs]

    @action(detail=False, methods=["post"])
    def request_bill(self, request):
        """
        The customer asks for the bill. All of their unpaid, non-cancelled orders (from any restaurant)
        are flagged, so staff see one combined bill for the table. Asking again is harmless.
        """
        codes = parse_tracking_codes(request.data.get("codes", []))
        if codes is None:
            return Response({"error": "codes must be a list."}, status=400)
        to_bill = Order.objects.filter(tracking_code__in=codes, paid=False).exclude(status="CANCELLED")
        if not to_bill.exists():
            return Response({"error": "There's nothing left to pay on this device's orders."}, status=400)
        to_bill.filter(bill_requested_at__isnull=True).update(bill_requested_at=timezone.now())
        return Response(self._customer_orders(codes))

    @action(detail=False, methods=["post"])
    def mark_paid(self, request):
        """
        Staff mark orders as paid after collecting the money. The admin can settle a whole table's
        bill at once; a restaurant can only mark its own orders (get_queryset limits what it sees).
        """
        ids = request.data.get("ids", [])
        if not isinstance(ids, list) or not ids:
            return Response({"error": "Choose at least one order to mark as paid."}, status=400)
        try:
            ids = [int(i) for i in ids]
        except (TypeError, ValueError):
            return Response({"error": "Order ids must be numbers."}, status=400)
        orders = list(self.get_queryset().filter(id__in=ids))
        if len(orders) != len(set(ids)):
            return Response({"error": "Some of those orders don't exist or aren't yours."}, status=404)
        if any(o.status == "CANCELLED" for o in orders):
            return Response({"error": "A cancelled order can't be marked as paid."}, status=400)
        now = timezone.now()
        Order.objects.filter(id__in=[o.id for o in orders], paid=False).update(paid=True, paid_at=now)
        return Response(OrderSerializer(self.get_queryset().filter(id__in=ids), many=True).data)

    @action(detail=True, methods=["post"])
    def set_status(self, request, pk=None):
        order = self.get_object()
        new_status = request.data.get("status")
        labels = dict(Order.STATUS)
        if new_status not in labels:
            return Response({"error": "Invalid status"}, status=400)
        if new_status not in order.next_statuses():
            allowed = ", ".join(labels[s] for s in order.next_statuses()) or "none (this order is finished)"
            return Response({"error": f"Order #{order.id} is {labels[order.status]}; it can't move to "
                                      f"{labels[new_status]}. Allowed next: {allowed}."}, status=400)
        order.status = new_status
        order.save(update_fields=["status"])
        return Response(OrderSerializer(order).data)
