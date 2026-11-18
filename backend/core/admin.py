from django.contrib import admin
from .models import Restaurant,Table,MenuItem,Order,OrderItem,QuickFilter
admin.site.register([Restaurant,Table,MenuItem,Order,OrderItem,QuickFilter])
