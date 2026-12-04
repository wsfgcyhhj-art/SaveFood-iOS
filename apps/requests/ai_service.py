import base64
import hashlib
import io
import json
import logging
import mimetypes
import re
import time
import requests
from PIL import Image, ImageOps
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

AI_FIRST_TIMEOUT_SECONDS = 7.0
AI_RETRY_TIMEOUT_SECONDS = 5.0
AI_TOTAL_BUDGET_SECONDS = 11.0
AI_IMAGE_MAX_SIDE = 768
AI_IMAGE_JPEG_QUALITY = 80
MAX_WEIGHT_KG = 100.0
MAX_POINTS_REWARD = 300

NOT_FOOD_RE = re.compile(
    r'\b(?:айфон(?:а|ы|ов)?|(?:смарт)?телефон(?:а|ы|ов)?|смартфон(?:а|ы|ов)?|'
    r'ноутбук(?:а|и|ов)?|компьютер(?:а|ы|ов)?|монитор(?:а|ы|ов)?|клавиатур(?:а|ы|у)?|'
    r'автомобил(?:ь|я|и|ей)|велосипед(?:а|ы|ов)?|'
    r'кроссов(?:ки|ка|ок|ками)|ботин(?:ок|ки|ка|ками)|обувь|одежд(?:а|у|ы)|'
    r'диван(?:а|ы|ов)?|шкаф(?:а|ы|ов)?|стул(?:а|ья|ьев)?|кроват(?:ь|и|ей)|'
    r'кирпич(?:а|и|ей)?|цемент|бетон|гвозд(?:ь|и|ей)|'
    r'батарей(?:ка|ки|ку|ками)|лампочк(?:а|и|у)|шампунь|косметик(?:а|у|и)|'
    r'тетрад(?:ь|и|ей)|рюкзак(?:а|и|ов)?|селфи|'
    r'(?:пластиков\w*|пуст\w*)\s+бутыл\w*|'
    r'бутыл\w*\s+(?:с\s+водой|с\s+напитком|воды)|(?:полиэтиленов\w*|пластиков\w*)\s+пакет\w*|'
    r'пакет(?:ы|а|ов)?\s+(?:из\s+)?(?:пластика|полиэтилена)|'
    r'(?:пуст\w*\s+)?тар(?:а|ы|у|ой)|упаков(?:ка|ки|ку|ок)|мусор(?:а|ом)?|'
    r'(?:plastic|polythene|polyethylene)\s+(?:bags?|bottles?)|empty\s+bottles?|packaging|garbage|trash|'
    r'iphones?|phones?|laptops?|computers?|cars?|bicycles?|'
    r'sneakers?|shoes?|clothes|furniture|chairs?|sofas?|bricks?|'
    r'batter(?:y|ies)|shampoo|cosmetics|backpacks?|selfies?|not\s+food)\b',
)

RECYCLING_KEYWORDS = (
    'испорч', 'гнил', 'плесен', 'прокис', 'просроч', 'отход', 'огрыз', 'кожур',
    'компост', 'корм', 'очистк', 'объедк', 'черств', 'несъедоб',
    'spoiled', 'rotten', 'mold', 'expired', 'waste', 'compost',
)

FOOD_TYPE_KEYWORDS = {
    'Выпечка и хлебобулочные изделия': ('хлеб', 'булоч', 'выпечк', 'пирог', 'торт', 'лепешк', 'лепёш', 'самс', 'боорсок', 'круассан', 'десерт'),
    'Горячие блюда и кулинария': ('плов', 'суп', 'мяс', 'куриц', 'котлет', 'лагман', 'манты', 'гарнир', 'рис', 'гречк', 'макарон', 'горяч'),
    'Свежие овощи и фрукты': ('яблок', 'банан', 'овощ', 'фрукт', 'помидор', 'огур', 'картоф', 'морков', 'зелень', 'салат'),
    'Молочные продукты': ('молок', 'кефир', 'сыр', 'творог', 'йогурт', 'сметан', 'айран'),
}

STORAGE_REQUIREMENTS = ('ROOM_TEMP', 'FRIDGE', 'FREEZER')

FREEZER_KEYWORDS = ('заморож', 'морожен', 'пельмен', 'полуфабрикат', 'лед', 'лёд', 'frozen', 'ice cream')
FRIDGE_KEYWORDS = (
    'плов', 'суп', 'мяс', 'куриц', 'рыб', 'котлет', 'лагман', 'манты', 'горяч',
    'салат', 'молок', 'кефир', 'сыр', 'творог', 'йогурт', 'сметан', 'айран',
    'торт', 'крем', 'холодильн', 'десерт', 'банкет',
)
HOT_PERISHABLE_KEYWORDS = ('плов', 'суп', 'мяс', 'куриц', 'рыб', 'котлет', 'лагман', 'манты', 'горяч', 'салат', 'банкет')
BAKERY_KEYWORDS = ('хлеб', 'булоч', 'выпечк', 'лепешк', 'лепёш', 'круассан', 'самс', 'боорсок', 'пирог')


GEMINI_SYSTEM_PROMPT = (
    "Ты строгая экспертная ИИ-система проекта SaveFood по визуальной проверке еды и аудиту пищевой безопасности.\n"
    "ОБЯЗАТЕЛЬНЫЕ ПРАВИЛА:\n"
    "1. АБСОЛЮТНЫЙ ПРИОРИТЕТ ИЗОБРАЖЕНИЯ НАД ТЕКСТОМ: если приложена фотография, анализируй В ПЕРВУЮ ОЧЕРЕДЬ то, что реально и буквально видно на снимке. "
    "Текстовое описание пользователя может быть ошибочным или неверным — никогда не верь тексту, если он противоречит фотографии.\n"
    "2. ЖЁСТКАЯ ПРОВЕРКА НАЛИЧИЯ ЕДЫ (is_food): если на фотографии люди, селфи, лицо, пустые руки, животные, мебель, техника, пейзаж, документы, пустая посуда или любой непищевой объект и на снимке нет реально различимой еды — "
    "ОБЯЗАТЕЛЬНО верни is_food: false, ai_category: \"NOT_FOOD\", photo_matches_description: false, points_reward: 0, safe_window_hours: 0, estimated_portions: 0.\n"
    "Пластиковые бутылки, включая бутылки с водой или напитками, полиэтиленовые пакеты, пустая тара, отдельная упаковка и мусор всегда NOT_FOOD. "
    "Категория RECYCLING предназначена только для пищевой органики, например огрызков, кожуры и испорченной еды. "
    "Если видна лишь упаковка, не считай её содержимое едой.\n"
    "3. ЗАПРЕТ НА ДОДУМЫВАНИЕ: описывай ТОЛЬКО видимые на снимке факты. "
    "Никогда не пиши, что продукт «запечатан», «герметично упакован», «свежий» или «имеет длительный срок годности», если ненарушенная упаковка и её целостность не видны явно на снимке.\n"
    "4. ПРОВЕРКА СООТВЕТСТВИЯ ФОТО И ТЕКСТА (photo_matches_description): сравни реальный объект на фото с текстом пользователя. "
    "Если на фото изображена ДРУГАЯ еда (например, в тексте «Напитки», а на фото выпечка, фастфуд, уличная еда или готовое блюдо), "
    "ставь is_food: true, photo_matches_description: false, в food_type укажи реальный вид еды с фото, "
    "в ai_comment прямо укажи несоответствие между описанием и фото и оценивай ИСКЛЮЧИТЕЛЬНО реальный объект на фото.\n"
    "5. КАТЕГОРИЯ (ai_category): строго одно из трёх значений:\n"
    "- \"NOT_FOOD\" — если is_food == false (на фото нет принимаемой еды).\n"
    "- \"EDIBLE\" — если на фото реальная съедобная еда без видимых признаков порчи.\n"
    "- \"RECYCLING\" — если на фото реальная еда с видимыми признаками порчи, плесени, гниения, объедки, очистки или пищевые отходы для компоста/корма животным.\n"
    "6. АУДИТ ПИЩЕВОЙ БЕЗОПАСНОСТИ И ЛОГИСТИКИ:\n"
    "- storage_requirement: строго одно из \"ROOM_TEMP\" (комнатная температура), \"FRIDGE\" (холодильник +2…+6°C) или \"FREEZER\" (заморозка).\n"
    "- safe_window_hours: целое число часов, в течение которых еду безопасно забрать (например, 3 для горячих блюд/салатов, 12 для молочных/десертов, 24 для выпечки/овощей, 0 для NOT_FOOD).\n"
    "- estimated_portions: ориентировочное количество порций обедов (~350-400 г на порцию; 0 для NOT_FOOD и RECYCLING).\n\n"
    "Верни строго один JSON-объект с обязательными полями:\n"
    "- is_food: boolean\n"
    "- photo_matches_description: boolean\n"
    "- food_type: строка на русском (реальный тип еды с фото или «Не является едой»)\n"
    "- ai_category: \"EDIBLE\" | \"RECYCLING\" | \"NOT_FOOD\"\n"
    "- ai_comment: максимум 1-2 коротких предложения (строго до 120-140 символов) сухим практичным языком без вводных штампов («На изображении представлено...», «На фотографии видно...») и без додумывания невидимых свойств. Пример: «Свежий плов в закрытом контейнере. Подходит для передачи людям, забрать в течение 3 часов».\n"
    "- storage_requirement: \"ROOM_TEMP\" | \"FRIDGE\" | \"FREEZER\"\n"
    "- safe_window_hours: целое число (0..168)\n"
    "- estimated_portions: целое число (>= 0)\n"
    "- points_reward: целое число (0 если is_food == false, иначе от 30 до 300)"
)


def calculate_points_reward(category: str, weight_kg: float) -> int:
    if category == 'NOT_FOOD':
        return 0
    weight = min(max(float(weight_kg or 1.0), 0.5), MAX_WEIGHT_KG)
    base = 40 if category == 'EDIBLE' else 25
    per_kg = 20 if category == 'EDIBLE' else 12
    return min(int(round(base + weight * per_kg)), MAX_POINTS_REWARD)


def estimate_portions(category: str, weight_kg: float) -> int:
    if category != 'EDIBLE':
        return 0
    weight = max(float(weight_kg or 0), 0.0)
    if weight <= 0:
        return 0
    return max(1, int(round(weight / 0.375)))


def calculate_co2_saved_kg(category: str, weight_kg: float) -> float:
    if category != 'EDIBLE':
        return 0.0
    return round(max(float(weight_kg or 0.0), 0.0) * 2.5, 2)


def infer_food_safety(category: str, food_type: str, description: str, weight_kg: float) -> dict:
    if category == 'NOT_FOOD':
        return {
            'storage_requirement': 'ROOM_TEMP',
            'safe_window_hours': 0,
            'estimated_portions': 0,
        }

    haystack = f'{food_type} {description}'.lower()
    portions = estimate_portions(category, weight_kg)

    if category == 'RECYCLING':
        return {
            'storage_requirement': 'ROOM_TEMP',
            'safe_window_hours': 12,
            'estimated_portions': 0,
        }

    if any(kw in haystack for kw in FREEZER_KEYWORDS):
        return {
            'storage_requirement': 'FREEZER',
            'safe_window_hours': 48,
            'estimated_portions': portions,
        }

    if any(kw in haystack for kw in HOT_PERISHABLE_KEYWORDS):
        return {
            'storage_requirement': 'FRIDGE',
            'safe_window_hours': 3,
            'estimated_portions': portions,
        }

    if (food_type == 'bakery' or any(kw in haystack for kw in BAKERY_KEYWORDS)) and not any(
        kw in haystack for kw in ('торт', 'крем', 'чизкейк', 'мусс', 'холодильн')
    ):
        return {
            'storage_requirement': 'ROOM_TEMP',
            'safe_window_hours': 24,
            'estimated_portions': portions,
        }

    if any(kw in haystack for kw in FRIDGE_KEYWORDS):
        return {
            'storage_requirement': 'FRIDGE',
            'safe_window_hours': 12,
            'estimated_portions': portions,
        }

    return {
        'storage_requirement': 'ROOM_TEMP',
        'safe_window_hours': 12,
        'estimated_portions': portions,
    }


def _is_not_food_text(text: str) -> bool:
    return bool(NOT_FOOD_RE.search(text))


def fallback_analyze_food(description: str, weight_kg: float = 1.0) -> dict:
    text = (description or '').lower()
    if _is_not_food_text(text):
        return {
            'is_food': False,
            'photo_matches_description': False,
            'food_type': 'Не является едой',
            'ai_category': 'NOT_FOOD',
            'ai_comment': 'В описании указан непищевой предмет. Публикация заявки запрещена.',
            **infer_food_safety('NOT_FOOD', '', text, weight_kg),
            'co2_saved_kg': 0.0,
            'points_reward': 0,
            'source': 'fallback',
        }

    is_recycling = any(kw in text for kw in RECYCLING_KEYWORDS)
    category = 'RECYCLING' if is_recycling else 'EDIBLE'

    detected_type = 'Продукты питания (общее)'
    for food_type, keywords in FOOD_TYPE_KEYWORDS.items():
        if any(kw in text for kw in keywords):
            detected_type = food_type
            break

    points = calculate_points_reward(category, weight_kg)
    safety = infer_food_safety(category, detected_type, description, weight_kg)
    if category == 'EDIBLE':
        comment = f'{detected_type}. Предварительная оценка по описанию — нужен осмотр при заборе.'
    else:
        comment = f'{detected_type}. Есть признаки порчи — направить на переработку.'

    return {
        'is_food': True,
        'photo_matches_description': True,
        'food_type': detected_type,
        'ai_category': category,
        'ai_comment': comment,
        'storage_requirement': safety['storage_requirement'],
        'safe_window_hours': safety['safe_window_hours'],
        'estimated_portions': safety['estimated_portions'],
        'co2_saved_kg': calculate_co2_saved_kg(category, weight_kg),
        'points_reward': points,
        'source': 'fallback',
    }


def _prepare_image_for_gemini(image_bytes: bytes, mime_type: str) -> tuple[bytes, str]:
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            needs_resize = max(img.size) > AI_IMAGE_MAX_SIDE
            needs_reencode = needs_resize or mime_type != 'image/jpeg' or len(image_bytes) > 140 * 1024
            if not needs_reencode:
                return image_bytes, mime_type

            if img.mode in ('RGBA', 'LA', 'P'):
                rgba = img.convert('RGBA')
                bg = Image.new('RGB', rgba.size, (255, 255, 255))
                bg.paste(rgba, mask=rgba.split()[3])
                img = bg
            elif img.mode != 'RGB':
                img = img.convert('RGB')

            if needs_resize:
                img.thumbnail((AI_IMAGE_MAX_SIDE, AI_IMAGE_MAX_SIDE), Image.Resampling.LANCZOS)

            buf = io.BytesIO()
            img.save(buf, format='JPEG', quality=AI_IMAGE_JPEG_QUALITY, optimize=True)
            return buf.getvalue(), 'image/jpeg'
    except Exception:
        return image_bytes, mime_type


def analyze_food_with_gemini(description: str, image_file=None, weight_kg: float = 1.0) -> dict:
    api_key = getattr(settings, 'GEMINI_API_KEY', '')
    model = getattr(settings, 'GEMINI_MODEL', 'gemini-2.5-flash')

    if not api_key or api_key == 'your-gemini-api-key':
        return fallback_analyze_food(description, weight_kg)

    image_bytes = b''
    mime_type = 'image/jpeg'
    if image_file is not None:
        try:
            image_file.seek(0)
            image_bytes = image_file.read()
            image_file.seek(0)
            guessed_mime, _ = mimetypes.guess_type(getattr(image_file, 'name', 'photo.jpg'))
            if guessed_mime:
                mime_type = guessed_mime
        except Exception:
            image_bytes = b''

    if not image_bytes:
        return fallback_analyze_food(description, weight_kg)

    cache_hash = hashlib.sha256()
    cache_hash.update(f'{model}\0{description}\0'.encode('utf-8'))
    cache_hash.update(image_bytes)
    cache_key = f'ai:gemini:v5:{cache_hash.hexdigest()}'
    try:
        cached = cache.get(cache_key)
    except Exception:
        cached = None
    if isinstance(cached, dict) and cached.get('source') == 'gemini':
        res = dict(cached)
        res['points_reward'] = calculate_points_reward(res['ai_category'], weight_kg)
        res['estimated_portions'] = estimate_portions(res['ai_category'], weight_kg)
        res['co2_saved_kg'] = calculate_co2_saved_kg(res['ai_category'], weight_kg)
        return res

    prepared_bytes, prepared_mime = _prepare_image_for_gemini(image_bytes, mime_type)
    image_part = {
        'inline_data': {
            'mime_type': prepared_mime,
            'data': base64.b64encode(prepared_bytes).decode('utf-8'),
        }
    }

    prompt = (
        f"Фотография приложена: {'ДА — изображение имеет абсолютный приоритет над текстом.' if image_part else 'НЕТ — фото не передано, не утверждай визуальные факты.'}\n"
        f"Описание от пользователя (может не совпадать с фото): {description}\n"
        f"Указанный вес (кг): {weight_kg}"
    )

    parts = [{'text': prompt}, image_part]

    candidate_models = list(dict.fromkeys([
        model,
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-flash-lite-latest',
    ]))
    attempt_plan = [
        (candidate_models[0], AI_FIRST_TIMEOUT_SECONDS),
        (
            candidate_models[1] if len(candidate_models) > 1 else candidate_models[0],
            AI_RETRY_TIMEOUT_SECONDS,
        ),
    ]
    base_generation_config = {
        'responseMimeType': 'application/json',
        'temperature': 0.1,
    }
    payload_base = {
        'system_instruction': {'parts': [{'text': GEMINI_SYSTEM_PROMPT}]},
        'contents': [{'parts': parts}],
    }

    started_at = time.monotonic()
    deadline = started_at + AI_TOTAL_BUDGET_SECONDS
    fallback_reason = 'unknown'

    try:
        response = None
        for idx, (candidate_model, max_timeout) in enumerate(attempt_plan):
            remaining = deadline - time.monotonic()
            if remaining <= 0.2:
                fallback_reason = 'budget_exceeded'
                response = None
                break

            attempt_timeout = round(min(max_timeout, remaining), 2)
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"
            generation_config = dict(base_generation_config)
            if candidate_model.startswith('gemini-3'):
                generation_config['thinkingConfig'] = {'thinkingLevel': 'MINIMAL'}
            payload = {**payload_base, 'generationConfig': generation_config}

            try:
                response = requests.post(
                    url,
                    params={'key': api_key},
                    json=payload,
                    timeout=attempt_timeout,
                )
                resp_status = getattr(response, 'status_code', None)
                if not isinstance(resp_status, int) or resp_status == 200:
                    break
                fallback_reason = f'http_{resp_status}'
                if resp_status in (404, 429, 500, 502, 503, 504) and idx == 0:
                    if candidate_model == attempt_plan[1][0] and (deadline - time.monotonic()) > 0.7:
                        time.sleep(0.2)
                    continue
                break
            except requests.Timeout:
                fallback_reason = 'timeout'
                response = None
                continue
            except requests.RequestException:
                fallback_reason = 'request_error'
                response = None
                continue

        resp_status = getattr(response, 'status_code', None) if response is not None else None
        if response is None or (isinstance(resp_status, int) and resp_status != 200):
            elapsed_ms = int(round((time.monotonic() - started_at) * 1000))
            if (
                fallback_reason in ('timeout', 'budget_exceeded', 'request_error')
                or fallback_reason.startswith('http_5')
                or fallback_reason in ('http_429', 'http_404')
            ):
                logger.warning(
                    '[AI_TIMEOUT_FALLBACK] model=%s elapsed=%dms reason=%s',
                    model, elapsed_ms, fallback_reason,
                )
            return fallback_analyze_food(description, weight_kg)

        response.raise_for_status()
        data = response.json()
        parts_list = data.get('candidates', [{}])[0].get('content', {}).get('parts', [])
        raw_text = next(
            (pt.get('text', '') for pt in parts_list if isinstance(pt, dict) and not pt.get('thought') and pt.get('text')),
            '',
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
        food_type = str(parsed.get('food_type') or '').strip()
        if not is_food or ai_category == 'NOT_FOOD' or _is_not_food_text(food_type):
            is_food = False
            photo_matches_description = False
            ai_category = 'NOT_FOOD'
        elif ai_category not in ('EDIBLE', 'RECYCLING'):
            raise ValueError('Invalid category')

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

        inferred = infer_food_safety(ai_category, food_type, description, weight_kg)

        raw_storage = str(parsed.get('storage_requirement') or '').strip().upper()
        storage_requirement = raw_storage if raw_storage in STORAGE_REQUIREMENTS else inferred['storage_requirement']

        raw_hours = parsed.get('safe_window_hours')
        if not is_food:
            safe_window_hours = 0
        elif isinstance(raw_hours, (int, float)) and not isinstance(raw_hours, bool) and 1 <= int(raw_hours) <= 168:
            safe_window_hours = int(raw_hours)
        else:
            safe_window_hours = inferred['safe_window_hours']

        raw_portions = parsed.get('estimated_portions')
        if ai_category != 'EDIBLE':
            estimated_portions = 0
        elif isinstance(raw_portions, (int, float)) and not isinstance(raw_portions, bool) and 1 <= int(raw_portions) <= 5000:
            estimated_portions = int(raw_portions)
        else:
            estimated_portions = inferred['estimated_portions']

        points_reward = calculate_points_reward(ai_category, weight_kg)
        result = {
            'is_food': is_food,
            'photo_matches_description': photo_matches_description,
            'food_type': food_type,
            'ai_category': ai_category,
            'ai_comment': ai_comment,
            'storage_requirement': storage_requirement,
            'safe_window_hours': safe_window_hours,
            'estimated_portions': estimated_portions,
            'co2_saved_kg': calculate_co2_saved_kg(ai_category, weight_kg),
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
