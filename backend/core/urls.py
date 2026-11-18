from django.urls import path
from rest_framework.routers import DefaultRouter

from .reports import sales_report
from .reviews import ReviewViewSet
from .views import (MenuItemViewSet, OrderViewSet, QuickFilterViewSet, RestaurantViewSet, TableViewSet,
                    change_password, create_restaurant, login_view)

# The router creates the standard list/detail URLs for each model,
# e.g. /api/orders/ and /api/orders/5/, plus extra actions like /api/orders/track/.
router = DefaultRouter()
router.register("restaurants", RestaurantViewSet, basename="restaurant")
router.register("tables", TableViewSet, basename="table")
router.register("menu-items", MenuItemViewSet, basename="menu-item")
router.register("orders", OrderViewSet, basename="order")
router.register("reviews", ReviewViewSet, basename="review")
router.register("quick-filters", QuickFilterViewSet, basename="quick-filter")

urlpatterns = [
    path("auth/login/", login_view),
    path("auth/change-password/", change_password),
    path("auth/restaurants/", create_restaurant),
    path("reports/sales/", sales_report),
] + router.urls
