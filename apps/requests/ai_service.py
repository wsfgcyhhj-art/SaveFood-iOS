import base64
import hashlib
import json
import mimetypes
import requests
from django.conf import settings
from django.core.cache import cache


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


GEMINI_SYSTEM_PROMPT = (
    "Ты строгая экспертная ИИ-система проекта SaveFood по визуальной проверке еды.\n"
    "ОБЯЗАТЕЛЬНЫЕ ПРАВИЛА:\n"
    "1. АБСОЛЮТНЫЙ ПРИОРИТЕТ ИЗОБРАЖЕНИЯ НАД ТЕКСТОМ: если приложена фотография, анализируй В ПЕРВУЮ ОЧЕРЕДЬ то, что реально и буквально видно на снимке. "
    "Текстовое описание пользователя может быть ошибочным или неверным — никогда не верь тексту, если он противоречит фотографии.\n"
    "2. ЖЁСТКАЯ ПРОВЕРКА НАЛИЧИЯ ЕДЫ (is_food): если на фотографии люди, селфи, лицо, пустые руки, животные, мебель, техника, пейзаж, документы, пустая посуда или любой непищевой объект и на снимке нет реально различимой еды или напитков — "
    "ОБЯЗАТЕЛЬНО верни is_food: false, ai_category: \"NOT_FOOD\", photo_matches_description: false, points_reward: 0.\n"
    "3. ЗАПРЕТ НА ДОДУМЫВАНИЕ: описывай ТОЛЬКО видимые на снимке факты. "
    "Никогда не пиши, что продукт «запечатан», «герметично упакован», «свежий» или «имеет длительный срок годности», если ненарушенная упаковка и её целостность не видны явно на снимке.\n"
    "4. ПРОВЕРКА СООТВЕТСТВИЯ ФОТО И ТЕКСТА (photo_matches_description): сравни реальный объект на фото с текстом пользователя. "
    "Если на фото изображена ДРУГАЯ еда (например, в тексте «Напитки», а на фото выпечка, фастфуд, уличная еда или готовое блюдо), "
    "ставь is_food: true, photo_matches_description: false, в food_type укажи реальный вид еды с фото, "
    "в ai_comment прямо укажи несоответствие между описанием и фото и оценивай ИСКЛЮЧИТЕЛЬНО реальный объект на фото.\n"
    "5. КАТЕГОРИЯ (ai_category): строго одно из трёх значений:\n"
    "- \"NOT_FOOD\" — если is_food == false (на фото нет еды или напитков).\n"
    "- \"EDIBLE\" — если на фото реальная еда/напитки без видимых признаков порчи.\n"
    "- \"RECYCLING\" — если на фото реальная еда с видимыми признаками порчи, плесени, гниения, объедки, очистки или пищевые отходы для компоста/корма животным.\n\n"
    "Верни строго один JSON-объект с обязательными полями:\n"
    "- is_food: boolean\n"
    "- photo_matches_description: boolean\n"
    "- food_type: строка на русском (реальный тип еды с фото или «Не является едой»)\n"
    "- ai_category: \"EDIBLE\" | \"RECYCLING\" | \"NOT_FOOD\"\n"
    "- ai_comment: краткое фактическое обоснование на русском (1-2 предложения) без додумывания невидимых свойств\n"
    "- points_reward: целое число (0 если is_food == false, иначе от 30 до 300)"
)


def calculate_points_reward(category: str, weight_kg: float) -> int:
    if category == 'NOT_FOOD':
        return 0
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
        'is_food': True,
        'photo_matches_description': True,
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

    image_bytes = b''
    image_part = None
    if image_file is not None:
        try:
            image_file.seek(0)
            image_bytes = image_file.read()
            image_file.seek(0)
            mime_type, _ = mimetypes.guess_type(getattr(image_file, 'name', 'photo.jpg'))
            if not mime_type:
                mime_type = 'image/jpeg'
            image_part = {
                'inline_data': {
                    'mime_type': mime_type,
                    'data': base64.b64encode(image_bytes).decode('utf-8'),
                }
            }
        except Exception:
            image_bytes = b''
            image_part = None

    cache_hash = hashlib.sha256()
    cache_hash.update(f'{model}\0{description}\0'.encode('utf-8'))
    cache_hash.update(image_bytes)
    cache_key = f'ai:gemini:v2:{cache_hash.hexdigest()}'
    try:
        cached = cache.get(cache_key)
    except Exception:
        cached = None
    if isinstance(cached, dict) and cached.get('source') == 'gemini':
        res = dict(cached)
        res['points_reward'] = calculate_points_reward(res['ai_category'], weight_kg)
        return res

    prompt = (
        f"Фотография приложена: {'ДА — изображение имеет абсолютный приоритет над текстом.' if image_part else 'НЕТ — фото не передано, не утверждай визуальные факты.'}\n"
        f"Описание от пользователя (может не совпадать с фото): {description}\n"
        f"Указанный вес (кг): {weight_kg}"
    )

    parts = [{'text': prompt}]
    if image_part is not None:
        parts.append(image_part)

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    generation_config = {
        'responseMimeType': 'application/json',
        'temperature': 0.1,
    }
    if model.startswith('gemini-3'):
        generation_config['thinkingConfig'] = {'thinkingLevel': 'MINIMAL'}
    payload = {
        'system_instruction': {'parts': [{'text': GEMINI_SYSTEM_PROMPT}]},
        'contents': [{'parts': parts}],
        'generationConfig': generation_config,
    }

    try:
        response = None
        for attempt in range(2):
            try:
                response = requests.post(
                    url,
                    params={'key': api_key},
                    json=payload,
                    timeout=14,
                )
                if response.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                    continue
                break
            except requests.Timeout:
                if attempt == 1:
                    raise
        response.raise_for_status()
        data = response.json()
        raw_text = (
            data.get('candidates', [{}])[0]
            .get('content', {})
            .get('parts', [{}])[0]
            .get('text', '')
        ).strip()
        if raw_text.startswith('```'):
            raw_text = raw_text.strip('`').removeprefix('json').strip()
        parsed = json.loads(raw_text)

        is_food = parsed.get('is_food')
        if not isinstance(is_food, bool):
            raise ValueError('Missing is_food boolean')

        photo_matches_description = parsed.get('photo_matches_description')
        if not isinstance(photo_matches_description, bool):
            if not is_food:
                photo_matches_description = False
            else:
                raise ValueError('Missing photo_matches_description boolean')

        ai_category = str(parsed.get('ai_category') or '').strip().upper()
        if not is_food or ai_category == 'NOT_FOOD':
            is_food = False
            photo_matches_description = False
            ai_category = 'NOT_FOOD'
        elif ai_category not in ('EDIBLE', 'RECYCLING'):
            raise ValueError('Invalid category')

        food_type = str(parsed.get('food_type') or '').strip()
        if not food_type:
            if not is_food:
                food_type = 'Не является едой'
            else:
                raise ValueError('Missing food type')

        ai_comment = str(parsed.get('ai_comment') or '').strip()
        if not ai_comment:
            if not is_food:
                ai_comment = 'На фото не обнаружена еда. Загрузите чёткое фото продукта или блюда.'
            else:
                raise ValueError('Missing comment')

        points_reward = calculate_points_reward(ai_category, weight_kg)
        result = {
            'is_food': is_food,
            'photo_matches_description': photo_matches_description,
            'food_type': food_type,
            'ai_category': ai_category,
            'ai_comment': ai_comment,
            'points_reward': points_reward,
            'source': 'gemini',
        }
        try:
            cache.set(cache_key, result, timeout=600)
        except Exception:
            pass
        return result
    except Exception:
        return fallback_analyze_food(description, weight_kg)
