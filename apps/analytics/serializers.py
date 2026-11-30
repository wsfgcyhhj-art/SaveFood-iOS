from rest_framework import serializers


class StatsSummarySerializer(serializers.Serializer):
    total_requests = serializers.IntegerField()
    created_requests = serializers.IntegerField()
    accepted_requests = serializers.IntegerField()
    picked_up_requests = serializers.IntegerField()
    delivered_requests = serializers.IntegerField()
    saved_edible_weight_kg = serializers.FloatField()
    recycled_weight_kg = serializers.FloatField()
    total_processed_weight_kg = serializers.FloatField()
    active_volunteers_count = serializers.IntegerField()
    organizations_count = serializers.IntegerField()
    dropoff_points_count = serializers.IntegerField()
