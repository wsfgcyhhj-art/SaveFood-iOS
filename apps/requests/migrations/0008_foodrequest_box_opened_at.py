from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('requests', '0007_foodrequest_sender_liability_accepted_and_more')]

    operations = [
        migrations.AddField(
            model_name='foodrequest',
            name='sender_liability_version',
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name='foodrequest',
            name='box_opened_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
