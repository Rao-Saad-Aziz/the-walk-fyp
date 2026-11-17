"""
Link every restaurant to a Django user account and drop the duplicate
username/password columns from Restaurant.

The restaurant's stored password is already a Django hash, so it is copied
straight onto the user: existing restaurant logins keep working unchanged.
"""
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def link_restaurants_to_users(apps, schema_editor):
    Restaurant = apps.get_model("core", "Restaurant")
    app_label, model_name = settings.AUTH_USER_MODEL.split(".")
    User = apps.get_model(app_label, model_name)
    for restaurant in Restaurant.objects.all():
        user = User.objects.filter(username=restaurant.username).first() or User(username=restaurant.username)
        if user.is_superuser:
            raise RuntimeError(f"Restaurant login '{restaurant.username}' clashes with an admin account; rename one first.")
        # Restaurant.password was what the old login checked, so it is the source of truth.
        user.password = restaurant.password
        user.is_staff = False
        user.is_active = restaurant.active
        user.save()
        restaurant.user = user
        restaurant.save(update_fields=["user"])


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("core", "0004_order_tracking_code"),
    ]

    operations = [
        migrations.AddField(
            model_name="restaurant",
            name="user",
            field=models.OneToOneField(null=True, on_delete=django.db.models.deletion.PROTECT,
                                       related_name="restaurant", to=settings.AUTH_USER_MODEL),
        ),
        # Not reversible: restore from a database backup to go back.
        migrations.RunPython(link_restaurants_to_users, migrations.RunPython.noop),
        migrations.RemoveField(model_name="restaurant", name="password"),
        migrations.RemoveField(model_name="restaurant", name="username"),
        migrations.AlterField(
            model_name="restaurant",
            name="user",
            field=models.OneToOneField(on_delete=django.db.models.deletion.PROTECT,
                                       related_name="restaurant", to=settings.AUTH_USER_MODEL),
        ),
    ]
