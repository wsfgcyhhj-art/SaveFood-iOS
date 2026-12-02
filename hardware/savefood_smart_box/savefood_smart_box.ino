#include <Servo.h>

const byte SERVO_1_PIN = 9;    // Бокс №1: Для людей (команда '1')
const byte SERVO_2_PIN = 10;   // Бокс №2: Переработка (команда '2' или '0')
const byte GREEN_LED_PIN = 5;  // Зелёный светодиод (Бокс №1)
const byte SECOND_LED_PIN = 4; // Жёлтый/красный светодиод (если подключён в D6 — поменяй 4 на 6)
const byte TRIG_PIN = 7;       // Ультразвуковой датчик HC-SR04 Trig
const byte ECHO_PIN = 8;       // Ультразвуковой датчик HC-SR04 Echo

const int OPEN_ANGLE = 100;    // Угол открытия крышки
const int CLOSE_ANGLE = 0;     // Угол закрытия крышки

Servo servo1;
Servo servo2;

void setup() {
  Serial.begin(9600);

  pinMode(GREEN_LED_PIN, OUTPUT);
  pinMode(SECOND_LED_PIN, OUTPUT);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  digitalWrite(GREEN_LED_PIN, LOW);
  digitalWrite(SECOND_LED_PIN, LOW);

  servo1.attach(SERVO_1_PIN);
  servo2.attach(SERVO_2_PIN);

  servo1.write(CLOSE_ANGLE);
  servo2.write(CLOSE_ANGLE);

  Serial.println("READY: 1 = food (D9), 2 = recycle (D10)");
}

long getDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 30000);
  if (duration == 0) return 999; // Если датчик не подключён или ничего нет рядом
  return duration * 0.034 / 2;
}

void openAndAutoClose(Servo &targetServo, byte ledPin, byte boxNumber) {
  // 1. Включаем светодиод и открываем крышку
  digitalWrite(ledPin, HIGH);
  targetServo.write(OPEN_ANGLE);
  delay(800); // Даём крышке подняться

  // 2. Ждём пакет до 6 секунд (для обувной коробки порог < 7 см)
  unsigned long startTime = millis();
  while (millis() - startTime < 6000) {
    long dist = getDistanceCm();
    if (dist > 0 && dist < 7) {
      delay(1500); // Пауза 1.5 сек, чтобы убрать руку перед закрытием
      break;
    }
    delay(100);
  }

  // 3. Закрываем крышку и гасим светодиод
  targetServo.write(CLOSE_ANGLE);
  delay(400);
  digitalWrite(ledPin, LOW);

  // Очищаем остаток буфера, чтобы исключить повторное срабатывание
  while (Serial.available() > 0) {
    Serial.read();
  }

  // 4. Отправляем телеметрию обратно в scripts/arduino_bridge.py
  Serial.print("DEPOSITED:");
  Serial.print(boxNumber);
  Serial.println(":85");
}

void loop() {
  if (Serial.available() == 0) {
    return;
  }

  char command = Serial.read();

  if (command == '\r' || command == '\n' || command == ' ' || command == '\t') {
    return;
  }

  if (command == '1') {
    openAndAutoClose(servo1, GREEN_LED_PIN, 1);
  }
  else if (command == '2' || command == '0') {
    openAndAutoClose(servo2, SECOND_LED_PIN, 2);
  }
}
