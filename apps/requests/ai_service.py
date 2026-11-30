import base64
import json
import mimetypes
import requests
from django.conf import settings


RECYCLING_KEYWORDS = (
    'испорч', 'гнил', 'плесен', 'прокис', 'просроч', 'отход',
    'компост', 'корм', 'очистк', 'объедк', 'черств', 'несъедоб',
    'spoiled', 'rotten', 'mold', 'expired', 'waste', 'compost',
)

FOOD_TYPE_KEYWORDS = {
    'Выпечка и хлебобулочные изделия': ('хлеб', 'булоч', 'выпечк', 'пирог', 'торт', 'лепешк', 'самс', 'боорсок'),
    'Горячие блюда и кулинария': ('плов', 'суп', 'мяс', 'куриц', 'котлет', 'лагман', 'манты', 'гарнир', 'рис', 'гречк', 'макарон'),
    'Свежие овощи и фрукты': ('яблок', 'банан', 'овощ', 'фрукт', 'помидор', 'огур', 'картоф', 'морков', 'зелень', 'салат'),
    'Молочные продукты': ('молок', 'кефир', 'сыр', 'творог', 'йогурт', 'сметан', 'айран'),
}


def calculate_points_reward(category: str, weight_kg: float) -> int:
    weight = max(float(weight_kg or 1.0), 0.5)
    base = 40 if category == 'EDIBLE' else 25
    per_kg = 20 if category == 'EDIBLE' else 12
    return int(round(base + weight * per_kg))


def fallback_analyze_food(description: str, weight_kg: float = 1.0) -> dict:
    text = (description or '').lower()
    is_recycling = any(kw in text for kw in RECYCLING_KEYWORDS)
    category = 'RECYCLING' if is_recycling else 'EDIBLE'

    detected_type = 'Продукты питания (общее)'
    for food_type, keywords in FOOD_TYPE_KEYWORDS.items():
        if any(kw in text for kw in keywords):
            detected_type = food_type
            break

    points = calculate_points_reward(category, weight_kg)
    if category == 'EDIBLE':
        comment = (
            f'Определена категория "{detected_type}". '
            'Локальная оценка только по описанию; фото не проверено. Волонтёр должен осмотреть еду.'
        )
    else:
        comment = (
            f'Определена категория "{detected_type}". '
            'Обнаружены признаки непригодности в пищу человеку; рекомендуется направить на переработку (компост или корм животным).'
        )

    return {
        'food_type': detected_type,
        'ai_category': category,
        'ai_comment': comment,
        'points_reward': points,
        'source': 'fallback',
    }


def analyze_food_with_gemini(description: str, image_file=None, weight_kg: float = 1.0) -> dict:
    api_key = getattr(settings, 'GEMINI_API_KEY', '')
    model = getattr(settings, 'GEMINI_MODEL', 'gemini-2.5-flash')

    if not api_key or api_key == 'your-gemini-api-key':
        return fallback_analyze_food(description, weight_kg)

    prompt = (
        "Ты экспертная ИИ-система проекта SaveFood по оценке состояния еды. "
        "Проанализируй описание и фото еды (если передано) и верни строго JSON-объект со следующими полями:\n"
        "- food_type: строка на русском (категория еды, например: Выпечка, Горячие блюда, Овощи и фрукты, Молочные продукты и т.д.)\n"
        "- ai_category: строго одно из двух значений: \"EDIBLE\" (если еда съедобна для людей) или \"RECYCLING\" (если еда испорчена, черствая, обрезки, на компост или корм животным)\n"
        "- ai_comment: краткое обоснование на русском языке (1-2 предложения)\n"
        "- points_reward: целое число бонусных баллов (от 30 до 300 в зависимости от объёма и состояния)\n\n"
        f"Описание от пользователя: {description}\n"
        f"Указанный вес (кг): {weight_kg}"
    )

    parts = [{'text': prompt}]

    if image_file is not None:
        try:
            image_file.seek(0)
            image_bytes = image_file.read()
            image_file.seek(0)
            mime_type, _ = mimetypes.guess_type(getattr(image_file, 'name', 'photo.jpg'))
            if not mime_type:
                mime_type = 'image/jpeg'
            parts.append({
                'inline_data': {
                    'mime_type': mime_type,
                    'data': base64.b64encode(image_bytes).decode('utf-8'),
                }
            })
        except Exception:
            pass

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        'contents': [{'parts': parts}],
        'generationConfig': {
            'responseMimeType': 'application/json',
            'temperature': 0.2,
        },
    }

    try:
        response = requests.post(
            url,
            params={'key': api_key},
            json=payload,
            timeout=15,
        )
        response.raise_for_status()
        data = response.json()
        raw_text = (
            data.get('candidates', [{}])[0]
            .get('content', {})
            .get('parts', [{}])[0]
            .get('text', '')
        )
        parsed = json.loads(raw_text)
        ai_category = str(parsed['ai_category']).upper()
        if ai_category not in ('EDIBLE', 'RECYCLING'):
            raise ValueError('Invalid category')
        if not isinstance(parsed.get('food_type'), str) or not parsed['food_type'].strip():
            raise ValueError('Missing food type')
        if not isinstance(parsed.get('ai_comment'), str) or not parsed['ai_comment'].strip():
            raise ValueError('Missing comment')

        points_reward = calculate_points_reward(ai_category, weight_kg)
        return {
            'food_type': str(parsed.get('food_type') or 'Продукты питания'),
            'ai_category': ai_category,
            'ai_comment': str(parsed.get('ai_comment') or 'Оценка выполнена успешно.'),
            'points_reward': points_reward,
            'source': 'gemini',
        }
    except Exception:
        return fallback_analyze_food(description, weight_kg)
