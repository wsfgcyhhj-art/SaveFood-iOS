from django.db import migrations, models
from django.db.models import Exists, OuterRef, Subquery


def copy_request_consent(apps, schema_editor):
    user = apps.get_model('users', 'CustomUser')
    request = apps.get_model('requests', 'FoodRequest')
    db = schema_editor.connection.alias
    accepted = request.objects.using(db).filter(
        donor_id=OuterRef('pk'),
        sender_liability_accepted=True,
        sender_liability_accepted_at__isnull=False,
    ).order_by('sender_liability_accepted_at')
    user.objects.using(db).filter(
        Exists(accepted),
        terms_accepted_at__isnull=True,
        liability_accepted_at__isnull=True,
    ).update(liability_accepted_at=Subquery(accepted.values('sender_liability_accepted_at')[:1]))


class Migration(migrations.Migration):
    dependencies = [
        ('users', '0003_customuser_google_subject_and_more'),
        ('requests', '0007_foodrequest_sender_liability_accepted_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='customuser',
            name='liability_accepted_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(copy_request_consent, migrations.RunPython.noop),
    ]
