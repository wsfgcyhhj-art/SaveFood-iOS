from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('requests', '0002_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='foodrequest',
            name='contact_phone',
            field=models.CharField(blank=True, default='', max_length=30, verbose_name='Контактный телефон'),
        ),
    ]
