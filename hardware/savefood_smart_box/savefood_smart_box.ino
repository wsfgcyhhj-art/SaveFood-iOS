#include <Servo.h>

const byte SERVO1_PIN = 9;    // Бокс №1: Для людей
const byte SERVO2_PIN = 10;   // Бокс №2: Переработка
const byte LED1_PIN = 6;      // Светодиод Бокса №1
const byte LED2_PIN = 7;      // Светодиод Бокса №2
const byte TRIG_PIN = 4;      // Ультразвуковой датчик HC-SR04 Trig
const byte ECHO_PIN = 5;      // Ультразвуковой датчик HC-SR04 Echo

const int OPEN_ANGLE = 100;   // Угол открытия крышки
const int CLOSE_ANGLE = 0;    // Угол закрытия крышки
const unsigned long DONOR_WAIT_MS = 12000UL;

Servo servo1;
Servo servo2;

bool box1Open = false;
bool box2Open = false;

void setup() {
  Serial.begin(9600);

  pinMode(LED1_PIN, OUTPUT);
  pinMode(LED2_PIN, OUTPUT);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  digitalWrite(LED1_PIN, LOW);
  digitalWrite(LED2_PIN, LOW);

  servo1.attach(SERVO1_PIN);
  servo2.attach(SERVO2_PIN);

  servo1.write(CLOSE_ANGLE);
  servo2.write(CLOSE_ANGLE);

  Serial.println("READY: 1/2=donor, O/C/A/a/B/b/S=volunteer");
}

long getDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 30000);
  if (duration == 0) return 999;
  return duration * 0.034 / 2;
}

void setBoxState(byte boxNumber, bool openState) {
  if (boxNumber == 1) {
    servo1.write(openState ? OPEN_ANGLE : CLOSE_ANGLE);
    digitalWrite(LED1_PIN, openState ? HIGH : LOW);
    box1Open = openState;
  } else {
    servo2.write(openState ? OPEN_ANGLE : CLOSE_ANGLE);
    digitalWrite(LED2_PIN, openState ? HIGH : LOW);
    box2Open = openState;
  }
}

void printStatus() {
  Serial.print("STATUS:B1=");
  Serial.print(box1Open ? "OPEN" : "CLOSED");
  Serial.print(",B2=");
  Serial.println(box2Open ? "OPEN" : "CLOSED");
}

bool handleVolunteerCommand(char cmd) {
  switch (cmd) {
    case 'O':
      setBoxState(1, true);
      setBoxState(2, true);
      Serial.println("VOLUNTEER:OPEN_BOTH");
      return true;
    case 'C':
      setBoxState(1, false);
      setBoxState(2, false);
      Serial.println("VOLUNTEER:CLOSE_BOTH");
      return true;
    case 'A':
      setBoxState(1, true);
      Serial.println("OPENED:1");
      return true;
    case 'a':
      setBoxState(1, false);
      Serial.println("CLOSED:1");
      return true;
    case 'B':
      setBoxState(2, true);
      Serial.println("OPENED:2");
      return true;
    case 'b':
      setBoxState(2, false);
      Serial.println("CLOSED:2");
      return true;
    case 'S':
      printStatus();
      return true;
    default:
      return false;
  }
}

void openAndAutoClose(byte boxNumber) {
  setBoxState(boxNumber, true);
  delay(500);

  unsigned long startTime = millis();
  while (millis() - startTime < DONOR_WAIT_MS) {
    // Команда волонтёра мгновенно прерывает цикл ожидания донора.
    while (Serial.available() > 0) {
      char nextCmd = Serial.read();
      if (nextCmd == '\r' || nextCmd == '\n' || nextCmd == ' ' || nextCmd == '\t') {
        continue;
      }
      if (handleVolunteerCommand(nextCmd)) {
        return;
      }
    }

    long dist = getDistanceCm();
    if (dist > 0 && dist < 7) {
      delay(1500);
      break;
    }
    delay(80);
  }

  setBoxState(boxNumber, false);
  delay(400);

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

  if (handleVolunteerCommand(command)) {
    return;
  }

  if (command == '1') {
    openAndAutoClose(1);
  } else if (command == '2' || command == '0') {
    openAndAutoClose(2);
  }
}
