"""
Sales reports for the admin. All the adding-up happens in the database (one query per chart),
and times are grouped in the local time zone (settings.TIME_ZONE), so "busy hours" means
hours on the food street's clock, not UTC.

Revenue counts every order that wasn't cancelled (the same rule as "Recorded sales" on the
admin dashboard). "Collected" is the part already marked paid.
"""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import ExtractHour, TruncDate
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Order, OrderItem

RANGES = {"7": 7, "30": 30, "90": 90, "0": None}  # 0 = all time
ZERO = Decimal("0.00")


def money(value):
    return str((value or ZERO).quantize(Decimal("0.01")))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def sales_report(request):
    user = request.user
    if not (user.is_staff and user.is_superuser):
        return Response({"error": "Admin access required."}, status=403)
    key = str(request.query_params.get("days", "7"))
    if key not in RANGES:
        return Response({"error": "days must be 7, 30, 90 or 0 (all time)."}, status=400)

    tz = timezone.get_current_timezone()
    today = timezone.localdate()
    orders = Order.objects.all()
    if RANGES[key]:
        start_day = today - timedelta(days=RANGES[key] - 1)  # e.g. last 7 days = today and the 6 before
        orders = orders.filter(created_at__date__gte=start_day)
    sold = orders.exclude(status="CANCELLED")

    totals = sold.aggregate(revenue=Sum("total"), count=Count("id"),
                            collected=Sum("total", filter=Q(paid=True)))
    count = totals["count"]
    summary = {
        "orders": count,
        "revenue": money(totals["revenue"]),
        "collected": money(totals["collected"]),
        "outstanding": money((totals["revenue"] or ZERO) - (totals["collected"] or ZERO)),
        "average_order": money((totals["revenue"] or ZERO) / count if count else ZERO),
        "cancelled": orders.filter(status="CANCELLED").count(),
    }

    # Revenue by day, with empty days filled in so the chart has no gaps.
    per_day = {row["day"]: row for row in sold.annotate(day=TruncDate("created_at", tzinfo=tz))
               .values("day").annotate(orders=Count("id"), revenue=Sum("total"))}
    if RANGES[key]:
        first_day = start_day
    else:
        first_day = min(per_day) if per_day else today
    by_day = []
    day = first_day
    while day <= today:
        row = per_day.get(day, {})
        by_day.append({"date": day.isoformat(), "orders": row.get("orders", 0), "revenue": money(row.get("revenue"))})
        day += timedelta(days=1)

    by_restaurant = [
        {"restaurant": row["restaurant__name"], "orders": row["orders"], "revenue": money(row["revenue"])}
        for row in sold.values("restaurant__name").annotate(orders=Count("id"), revenue=Sum("total")).order_by("-revenue")
    ]

    line_total = ExpressionWrapper(F("quantity") * F("unit_price"), output_field=DecimalField(max_digits=12, decimal_places=2))
    best_sellers = [
        {"item": row["menu_item__name"], "restaurant": row["menu_item__restaurant__name"],
         "quantity": row["units"], "revenue": money(row["revenue"])}
        for row in OrderItem.objects.filter(order__in=sold)
        .values("menu_item__name", "menu_item__restaurant__name")
        .annotate(units=Sum("quantity"), revenue=Sum(line_total))  # "units", not "quantity": that's the field name
        .order_by("-units", "-revenue")[:10]
    ]

    # Orders per hour of the day (0–23), all 24 hours present.
    per_hour = dict(sold.annotate(hour=ExtractHour("created_at", tzinfo=tz)).values("hour")
                    .annotate(n=Count("id")).values_list("hour", "n"))
    busy_hours = [{"hour": h, "orders": per_hour.get(h, 0)} for h in range(24)]

    return Response({
        "range_days": RANGES[key] or 0,
        "time_zone": str(tz),
        "summary": summary,
        "by_day": by_day,
        "by_restaurant": by_restaurant,
        "best_sellers": best_sellers,
        "busy_hours": busy_hours,
    })
