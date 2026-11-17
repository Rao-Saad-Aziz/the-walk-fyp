import uuid
from django.db import migrations, models


def give_each_order_its_own_code(apps, schema_editor):
    Order = apps.get_model("core", "Order")
    for order in Order.objects.all().only("id"):
        order.tracking_code = uuid.uuid4()
        order.save(update_fields=["tracking_code"])


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0003_restaurant_banner"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="tracking_code",
            field=models.UUIDField(null=True, editable=False),
        ),
        migrations.RunPython(give_each_order_its_own_code, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="order",
            name="tracking_code",
            field=models.UUIDField(default=uuid.uuid4, editable=False, db_index=True),
        ),
    ]
