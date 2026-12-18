
#include <SPI.h>
#include <MFRC522.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <math.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

// ============================================
// WIFI AND GOOGLE APPS SCRIPT CONFIGURATION
// ============================================

const char* WIFI_SSID = "YOUR_WIFI_NAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

const char* SCRIPT_URL = "YOUR_GOOGLE_APPS_SCRIPT_URL";
const char* API_TOKEN = "YOUR_API_TOKEN";

// ============================================
// PIN CONFIGURATION
// ============================================

// ENTRY RFID
#define ENTRY_SS_PIN 4
#define ENTRY_RST_PIN 16

// EXIT RFID
#define EXIT_SS_PIN 17
#define EXIT_RST_PIN 27

// SHARED SPI
#define SCK_PIN 18
#define MISO_PIN 19
#define MOSI_PIN 23

// IR SENSORS
#define ENTRY_IR_PIN 33
#define EXIT_IR_PIN 32

// LEDS
#define GREEN_LED_PIN 25
#define RED_LED_PIN 26

// LCD I2C
#define LCD_SDA_PIN 21
#define LCD_SCL_PIN 22

// ============================================
// LCD CONFIGURATION
// ============================================

#define LCD_ADDRESS 0x27

LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);

String currentLCDLine1 = "";
String currentLCDLine2 = "";

bool lcdOverride = false;
unsigned long lcdMessageUntil = 0;

// ============================================
// SYSTEM SETTINGS
// ============================================

const byte PARKING_CAPACITY = 3;

const int IR_DETECTED_STATE = LOW;

const float RATE_PER_HOUR = 20.0;

// Demo: 60 seconds = 1 billed hour.
// Real billing: change to 3600 in BOTH codes.
const unsigned long SECONDS_PER_BILLED_HOUR = 20;

// ============================================
// RFID OBJECTS
// ============================================

MFRC522 entryRFID(ENTRY_SS_PIN, ENTRY_RST_PIN);
MFRC522 exitRFID(EXIT_SS_PIN, EXIT_RST_PIN);

// ============================================
// DYNAMIC AUTHORIZED RFID CARDS
// ============================================

const byte MAX_CARDS = 50;

byte authorizedUIDs[MAX_CARDS][4];
byte authorizedCardCount = 0;

unsigned long lastUserRefresh = 0;
const unsigned long USER_REFRESH_INTERVAL = 30000;

// ============================================
// PARKING SESSION STRUCTURE
// ============================================

struct ParkingSession {
  bool occupied;
  String uid;
  time_t entryEpoch;

  bool exitPending;
  time_t pendingExitEpoch;
  String transactionId;
};

ParkingSession sessions[PARKING_CAPACITY];

// ============================================
// SENSOR SCAN CONTROL
// ============================================

bool entrySensorArmed = true;
bool exitSensorArmed = true;

unsigned long lastEntryScan = 0;
unsigned long lastExitScan = 0;

const unsigned long SCAN_COOLDOWN = 1500;

// ============================================
// LCD HELPER FUNCTIONS
// ============================================

void printLCDLine(byte row, String message) {

  if (message.length() > 16) {
    message = message.substring(0, 16);
  }

  while (message.length() < 16) {
    message += " ";
  }

  lcd.setCursor(0, row);
  lcd.print(message);
}

void showLCD(
  String line1,
  String line2,
  unsigned long duration = 0
) {

  lcdOverride = true;

  if (duration == 0) {
    lcdMessageUntil = 0;
  } else {
    lcdMessageUntil = millis() + duration;
  }

  if (line1 != currentLCDLine1) {
    printLCDLine(0, line1);
    currentLCDLine1 = line1;
  }

  if (line2 != currentLCDLine2) {
    printLCDLine(1, line2);
    currentLCDLine2 = line2;
  }
}

void showIdleLCD() {

  lcdOverride = false;
  lcdMessageUntil = 0;

  String line1 = "TapPark READY";

  String line2 =
    "Free:" + String(getAvailableSpaces()) +
    "/" + String(PARKING_CAPACITY) +
    " Occ:" + String(getOccupiedCount());

  if (line1 != currentLCDLine1) {
    printLCDLine(0, line1);
    currentLCDLine1 = line1;
  }

  if (line2 != currentLCDLine2) {
    printLCDLine(1, line2);
    currentLCDLine2 = line2;
  }
}

void clearLCDOverride() {

  lcdOverride = false;
  lcdMessageUntil = 0;

  showIdleLCD();
}

void updateLCDMessage() {

  if (
    lcdOverride &&
    lcdMessageUntil != 0 &&
    (long)(millis() - lcdMessageUntil) >= 0
  ) {

    clearLCDOverride();
  }
}

// ============================================
// WIFI
// ============================================

void connectWiFi() {

  Serial.println();
  Serial.println("Connecting to Wi-Fi...");

  showLCD("CONNECTING WIFI", "Please wait...", 0);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;

  while (WiFi.status() != WL_CONNECTED && attempts < 30) {

    delay(500);
    Serial.print(".");
    attempts++;
  }

  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {

    Serial.println("Wi-Fi connected!");
    Serial.print("IP Address: ");
    Serial.println(WiFi.localIP());

    showLCD("WIFI CONNECTED", "Connection OK", 2000);

  } else {

    Serial.println("Wi-Fi connection failed.");
    Serial.println("Local RFID operation remains available.");

    showLCD("WIFI FAILED", "Offline operation", 2500);
  }
}

// ============================================
// TIME SYNCHRONIZATION
// ============================================

void synchronizeTime() {

  if (WiFi.status() != WL_CONNECTED) {

    Serial.println("Cannot synchronize time: Wi-Fi unavailable.");

    showLCD("TIME NOT SYNCED", "Check Wi-Fi", 2500);

    return;
  }

  Serial.println("Synchronizing Philippine time...");

  showLCD("SYNCING TIME", "Please wait...", 0);

  setenv("TZ", "UTC-8", 1);
  tzset();

  configTime(0, 0, "pool.ntp.org", "time.google.com");

  struct tm timeInfo;

  if (getLocalTime(&timeInfo, 15000)) {

    Serial.println("Time synchronized!");

    Serial.print("Philippine time: ");
    Serial.println(&timeInfo, "%Y-%m-%d %H:%M:%S");

    showLCD("TIME SYNCHRONIZED", "Philippine Time", 2000);

  } else {

    Serial.println("Time synchronization failed.");

    showLCD("TIME SYNC FAILED", "Check connection", 2500);
  }
}

// ============================================
// CURRENT TIME
// ============================================

time_t getCurrentEpoch() {

  time_t now = time(nullptr);

  if (now < 1700000000) {
    return 0;
  }

  return now;
}

// ============================================
// FORMAT TIME AS PHILIPPINE TIME
// ============================================

String formatTime(time_t epoch) {

  time_t manilaEpoch = epoch + (8 * 60 * 60);

  struct tm timeInfo;
  gmtime_r(&manilaEpoch, &timeInfo);

  char buffer[25];

  strftime(
    buffer,
    sizeof(buffer),
    "%Y-%m-%d %H:%M:%S",
    &timeInfo
  );

  return String(buffer);
}

// ============================================
// NORMALIZE RFID UID
// ============================================

String normalizeUID(String uid) {

  uid.replace(" ", "");
  uid.replace(":", "");
  uid.replace("-", "");
  uid.toUpperCase();

  return uid;
}

// ============================================
// GET RFID UID
// ============================================

String getCardUID(MFRC522 &reader) {

  String uid = "";

  for (byte i = 0; i < reader.uid.size; i++) {

    if (reader.uid.uidByte[i] < 0x10) {
      uid += "0";
    }

    uid += String(reader.uid.uidByte[i], HEX);

    if (i < reader.uid.size - 1) {
      uid += " ";
    }
  }

  uid.toUpperCase();

  return uid;
}

// ============================================
// RFID AUTHORIZATION
// ============================================

bool isAuthorized(MFRC522 &reader) {

  if (reader.uid.size != 4) {
    return false;
  }

  for (byte card = 0; card < authorizedCardCount; card++) {

    bool match = true;

    for (byte i = 0; i < 4; i++) {

      if (reader.uid.uidByte[i] != authorizedUIDs[card][i]) {
        match = false;
        break;
      }
    }

    if (match) {
      return true;
    }
  }

  return false;
}

// ============================================
// GOOGLE APPS SCRIPT POST REQUEST
// Handles Google's HTTP redirects.
// ============================================

bool sendGoogleRequest(String body, String &response) {

  if (WiFi.status() != WL_CONNECTED) {

    Serial.println("Wi-Fi disconnected. Reconnecting...");

    showLCD("WIFI DISCONNECTED", "Reconnecting...", 0);

    connectWiFi();
  }

  if (WiFi.status() != WL_CONNECTED) {

    Serial.println("Unable to contact Google Apps Script.");

    showLCD("CONNECTION ERROR", "Google unavailable", 3000);

    return false;
  }

  WiFiClientSecure client;
  client.setInsecure();

  HTTPClient https;

  https.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  https.setTimeout(20000);

  const char* headerKeys[] = {"Location"};
  https.collectHeaders(headerKeys, 1);

  if (!https.begin(client, SCRIPT_URL)) {

    Serial.println("HTTPS initialization failed.");

    showLCD("HTTPS ERROR", "Connection failed", 3000);

    return false;
  }

  https.addHeader("Content-Type", "application/json");

  Serial.println("Submitting request to Google Apps Script...");

  int httpCode = https.POST(body);

  Serial.print("Initial HTTP Status: ");
  Serial.println(httpCode);

  if (httpCode == HTTP_CODE_OK) {

    response = https.getString();
    https.end();

  } else if (
    httpCode == HTTP_CODE_FOUND ||
    httpCode == HTTP_CODE_MOVED_PERMANENTLY ||
    httpCode == HTTP_CODE_SEE_OTHER
  ) {

    String redirectURL = https.header("Location");

    Serial.println("Google redirect detected.");

    https.end();

    if (redirectURL.length() == 0) {

      Serial.println("ERROR: Redirect URL missing.");

      return false;
    }

    Serial.println("Fetching Google response...");

    HTTPClient redirectHttp;

    redirectHttp.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    redirectHttp.setTimeout(20000);

    if (!redirectHttp.begin(client, redirectURL)) {

      Serial.println("Redirect connection failed.");

      return false;
    }

    int redirectCode = redirectHttp.GET();

    Serial.print("Redirect HTTP Status: ");
    Serial.println(redirectCode);

    if (redirectCode > 0) {
      response = redirectHttp.getString();
    }

    redirectHttp.end();

    httpCode = redirectCode;

  } else {

    response = https.getString();
    https.end();

    Serial.println("Unexpected HTTP response.");
    Serial.println(response);

    return false;
  }

  if (
    httpCode == HTTP_CODE_OK &&
    response.indexOf("\"ok\":true") >= 0
  ) {

    Serial.println("Google Apps Script confirmed success.");

    return true;
  }

  Serial.println("Google request failed.");
  Serial.println("Response:");
  Serial.println(response);

  return false;
}

// ============================================
// REFRESH AUTHORIZED RFID CARDS
// ============================================

void refreshAuthorizedCards() {

  Serial.println();
  Serial.println("Refreshing registered RFID cards...");

  String body = "{";

  body += "\"token\":\"" + String(API_TOKEN) + "\",";
  body += "\"action\":\"getUsers\"";

  body += "}";

  String response = "";

  if (!sendGoogleRequest(body, response)) {

    Serial.println("RFID database refresh failed.");

    return;
  }

  JsonDocument doc;

  DeserializationError error =
    deserializeJson(doc, response);

  if (error) {

    Serial.println("Registered users JSON parsing failed.");

    return;
  }

  if (!doc["ok"].as<bool>()) {

    Serial.println("Google rejected the user-list request.");

    return;
  }

  JsonArray users = doc["users"].as<JsonArray>();

  byte newUIDs[MAX_CARDS][4];
  byte newCount = 0;

  for (JsonObject user : users) {

    if (newCount >= MAX_CARDS) {

      Serial.println("Maximum local RFID capacity reached.");

      break;
    }

    String uid = normalizeUID(
      user["uid"].as<String>()
    );

    if (uid.length() != 8) {
      continue;
    }

    byte parsedUID[4];
    bool valid = true;

    for (byte i = 0; i < 4; i++) {

      String hexByte = uid.substring(i * 2, i * 2 + 2);

      char* endPointer;

      long value = strtol(
        hexByte.c_str(),
        &endPointer,
        16
      );

      if (*endPointer != '\0') {

        valid = false;
        break;
      }

      parsedUID[i] = (byte)value;
    }

    if (!valid) {
      continue;
    }

    bool duplicate = false;

    for (byte existing = 0; existing < newCount; existing++) {

      bool same = true;

      for (byte i = 0; i < 4; i++) {

        if (newUIDs[existing][i] != parsedUID[i]) {

          same = false;
          break;
        }
      }

      if (same) {

        duplicate = true;
        break;
      }
    }

    if (duplicate) {
      continue;
    }

    for (byte i = 0; i < 4; i++) {
      newUIDs[newCount][i] = parsedUID[i];
    }

    newCount++;
  }

  for (byte card = 0; card < newCount; card++) {

    for (byte i = 0; i < 4; i++) {
      authorizedUIDs[card][i] = newUIDs[card][i];
    }
  }

  authorizedCardCount = newCount;
  lastUserRefresh = millis();

  Serial.println("RFID DATABASE UPDATED.");

  Serial.print("Authorized RFID cards: ");
  Serial.println(authorizedCardCount);
}

// ============================================
// GET NEXT READY REGISTRATION
// ============================================

String getPendingRegistrationToken() {

  String body = "{";

  body += "\"token\":\"" + String(API_TOKEN) + "\",";
  body += "\"action\":\"getPendingRegistration\"";

  body += "}";

  String response = "";

  if (!sendGoogleRequest(body, response)) {
    return "";
  }

  JsonDocument doc;

  DeserializationError error =
    deserializeJson(doc, response);

  if (error) {

    Serial.println("Pending registration JSON error.");

    return "";
  }

  if (!doc["ok"].as<bool>()) {
    return "";
  }

  if (!doc["pending"].as<bool>()) {
    return "";
  }

  return doc["token"].as<String>();
}

// ============================================
// ASSIGN RFID TO PENDING REGISTRATION
// ============================================

bool assignRFIDToPendingUser(
  String uid,
  String registrationToken
) {

  uid = normalizeUID(uid);

  Serial.println();
  Serial.println("========== RFID REGISTRATION ==========");

  Serial.print("RFID UID: ");
  Serial.println(uid);

  Serial.println("Pending registration found.");

  showLCD("REGISTRATION", "Processing...", 0);

  String body = "{";

  body += "\"token\":\"" + String(API_TOKEN) + "\",";
  body += "\"action\":\"assignRFID\",";
  body += "\"registrationToken\":\"" + registrationToken + "\",";
  body += "\"uid\":\"" + uid + "\"";

  body += "}";

  String response = "";

  if (!sendGoogleRequest(body, response)) {

    Serial.println("RFID registration request failed.");

    showLCD("REGISTRATION", "Request failed", 3000);

    return false;
  }

  JsonDocument doc;

  DeserializationError error =
    deserializeJson(doc, response);

  if (error) {

    Serial.println("RFID assignment response could not be read.");

    showLCD("REGISTRATION", "Response error", 3000);

    return false;
  }

  if (!doc["ok"].as<bool>()) {

    String errorMessage =
      doc["error"] | "Assignment rejected.";

    Serial.print("Registration rejected: ");
    Serial.println(errorMessage);

    showLCD("REGISTRATION", "Rejected", 3000);

    return false;
  }

  Serial.println("RFID REGISTRATION SUCCESSFUL!");

  Serial.print("Assigned UID: ");
  Serial.println(uid);

  showLCD("REGISTRATION OK", "Card registered!", 4000);

  refreshAuthorizedCards();

  Serial.println("The user must scan again for parking entry.");

  return true;
}

// ============================================
// PARKING OCCUPANCY
// ============================================

byte getOccupiedCount() {

  byte count = 0;

  for (byte i = 0; i < PARKING_CAPACITY; i++) {

    if (sessions[i].occupied) {
      count++;
    }
  }

  return count;
}

byte getAvailableSpaces() {

  return PARKING_CAPACITY - getOccupiedCount();
}

int findAvailableSlot() {

  for (byte i = 0; i < PARKING_CAPACITY; i++) {

    if (!sessions[i].occupied) {
      return i;
    }
  }

  return -1;
}

int findSessionByUID(String uid) {

  for (byte i = 0; i < PARKING_CAPACITY; i++) {

    if (sessions[i].occupied && sessions[i].uid == uid) {
      return i;
    }
  }

  return -1;
}

// ============================================
// UPDATE PARKING LED INDICATORS
// ============================================

void updateParkingLEDs() {

  byte available = getAvailableSpaces();

  if (available > 0) {

    digitalWrite(GREEN_LED_PIN, HIGH);
    digitalWrite(RED_LED_PIN, LOW);

  } else {

    digitalWrite(GREEN_LED_PIN, LOW);
    digitalWrite(RED_LED_PIN, HIGH);
  }

  Serial.print("Occupied spaces: ");
  Serial.print(getOccupiedCount());
  Serial.print("/");
  Serial.println(PARKING_CAPACITY);

  Serial.print("Available spaces: ");
  Serial.println(available);
}

// ============================================
// SEND ENTRY WELCOME EMAIL
// ============================================

bool sendWelcomeEmail(String uid, time_t entryTime) {

  Serial.println("Sending entry welcome email...");

  showLCD("ENTRY REGISTERED", "Sending email...", 0);

  String body = "{";

  body += "\"token\":\"" + String(API_TOKEN) + "\",";
  body += "\"action\":\"entry\",";
  body += "\"uid\":\"" + uid + "\",";
  body += "\"entryTime\":\"" + formatTime(entryTime) + "\"";

  body += "}";

  String response = "";

  bool success = sendGoogleRequest(body, response);

  if (success) {

    Serial.println("Entry request accepted by Google Apps Script.");
    Serial.println("Welcome email processing completed.");

    showLCD("ENTRY SUCCESSFUL", "Welcome!", 3000);

  } else {

    Serial.println("Welcome email request failed.");
    Serial.println("The parking session remains registered locally.");

    showLCD("ENTRY REGISTERED", "Email unavailable", 3000);
  }

  return success;
}

// ============================================
// SEND COMPLETED TRANSACTION
// ============================================

bool sendTransaction(
  String uid,
  String transactionId,
  time_t entryTime,
  time_t exitTime,
  unsigned long actualSeconds,
  unsigned long billedHours,
  float fee
) {

  Serial.println();
  Serial.println("Sending transaction to Google Sheets...");

  showLCD("UPLOADING BILL", "Please wait...", 0);

  String body = "{";

  body += "\"token\":\"" + String(API_TOKEN) + "\",";
  body += "\"action\":\"transaction\",";
  body += "\"transactionId\":\"" + transactionId + "\",";
  body += "\"uid\":\"" + normalizeUID(uid) + "\",";
  body += "\"entryTime\":\"" + formatTime(entryTime) + "\",";
  body += "\"exitTime\":\"" + formatTime(exitTime) + "\",";
  body += "\"actualSeconds\":" + String(actualSeconds) + ",";
  body += "\"billedHours\":" + String(billedHours) + ",";
  body += "\"fee\":" + String(fee, 2) + ",";
  body += "\"status\":\"PAID\"";

  body += "}";

  String response = "";

  return sendGoogleRequest(body, response);
}

// ============================================
// REGISTER VEHICLE ENTRY
// ============================================

bool registerEntry(String uid) {

  if (findSessionByUID(uid) >= 0) {

    Serial.println("ENTRY DENIED!");
    Serial.println("This RFID card already has an active session.");

    showLCD("ENTRY DENIED", "Already parked", 3000);

    return false;
  }

  int slot = findAvailableSlot();

  if (slot < 0) {

    Serial.println("PARKING FULL!");
    Serial.println("Entry denied. No available parking spaces.");

    showLCD("PARKING FULL", "Entry denied", 3000);

    updateParkingLEDs();

    return false;
  }

  time_t now = getCurrentEpoch();

  if (now == 0) {

    Serial.println("ERROR: Time is not synchronized.");
    Serial.println("Entry session was not registered.");

    showLCD("TIME ERROR", "Entry cancelled", 3000);

    return false;
  }

  sessions[slot].occupied = true;
  sessions[slot].uid = uid;
  sessions[slot].entryEpoch = now;
  sessions[slot].exitPending = false;
  sessions[slot].pendingExitEpoch = 0;
  sessions[slot].transactionId = "";

  Serial.println();
  Serial.println("========== VEHICLE ENTRY ==========");

  Serial.print("Parking Slot: ");
  Serial.println(slot + 1);

  Serial.print("RFID UID: ");
  Serial.println(uid);

  Serial.print("Entry Time: ");
  Serial.println(formatTime(now));

  Serial.println("ENTRY ACCESS GRANTED!");

  showLCD(
    "ENTRY GRANTED",
    "Slot: " + String(slot + 1),
    3000
  );

  updateParkingLEDs();

  sendWelcomeEmail(uid, now);

  Serial.println("Vehicle entry registered successfully.");

  return true;
}

// ============================================
// REGISTER VEHICLE EXIT
// ============================================

bool registerExit(int slot) {

  ParkingSession &session = sessions[slot];

  if (!session.exitPending) {

    session.pendingExitEpoch = getCurrentEpoch();

    if (session.pendingExitEpoch == 0) {

      Serial.println("ERROR: Time is not synchronized.");

      showLCD("TIME ERROR", "Exit cancelled", 3000);

      return false;
    }

    session.exitPending = true;

    session.transactionId =
      "TX-" +
      String((unsigned long)session.pendingExitEpoch) +
      "-" +
      normalizeUID(session.uid);
  }

  if (session.pendingExitEpoch < session.entryEpoch) {

    Serial.println("ERROR: Invalid exit time.");

    showLCD("INVALID EXIT TIME", "Please try again", 3000);

    return false;
  }

  unsigned long actualSeconds =
    (unsigned long)(
      session.pendingExitEpoch - session.entryEpoch
    );

  unsigned long billedHours =
    (actualSeconds + SECONDS_PER_BILLED_HOUR - 1) /
    SECONDS_PER_BILLED_HOUR;

  if (billedHours < 1) {
    billedHours = 1;
  }

  float fee = billedHours * RATE_PER_HOUR;

  Serial.println();
  Serial.println("========== VEHICLE EXIT ==========");

  Serial.print("Parking Slot: ");
  Serial.println(slot + 1);

  Serial.print("RFID UID: ");
  Serial.println(session.uid);

  Serial.print("Entry Time: ");
  Serial.println(formatTime(session.entryEpoch));

  Serial.print("Exit Time: ");
  Serial.println(formatTime(session.pendingExitEpoch));

  Serial.print("Actual Duration: ");
  Serial.print(actualSeconds);
  Serial.println(" seconds");

  Serial.print("Billed Hours: ");
  Serial.println(billedHours);

  Serial.print("Parking Fee: PHP ");
  Serial.println(fee, 2);

  showLCD("PARKING FEE", "PHP " + String(fee, 2), 3000);

  delay(2000);

  bool uploaded = sendTransaction(
    session.uid,
    session.transactionId,
    session.entryEpoch,
    session.pendingExitEpoch,
    actualSeconds,
    billedHours,
    fee
  );

  if (uploaded) {

    Serial.println();
    Serial.println("TRANSACTION COMPLETED!");
    Serial.println("Google Sheets updated.");
    Serial.println("Receipt email processing completed.");

    showLCD("PAYMENT SUCCESS", "Receipt emailed!", 4000);

    session.occupied = false;
    session.uid = "";
    session.entryEpoch = 0;
    session.exitPending = false;
    session.pendingExitEpoch = 0;
    session.transactionId = "";

    updateParkingLEDs();

    return true;

  } else {

    Serial.println();
    Serial.println("TRANSACTION UPLOAD FAILED.");
    Serial.println("Parking session is retained.");
    Serial.println("Scan the SAME card again at the exit reader to retry.");

    showLCD("UPLOAD FAILED", "Rescan same card", 4000);

    return false;
  }
}

// ============================================
// PROCESS ENTRY RFID
// NORMAL ENTRY OR REGISTRATION ASSIGNMENT
// ============================================

bool processEntryScanner() {

  if (!entryRFID.PICC_IsNewCardPresent()) {
    return false;
  }

  if (!entryRFID.PICC_ReadCardSerial()) {
    return false;
  }

  Serial.println();
  Serial.println("ENTRY RFID CARD DETECTED!");

  showLCD("ENTRY CARD FOUND", "Checking card...", 0);

  String uid = getCardUID(entryRFID);

  Serial.print("Card UID: ");
  Serial.println(uid);

  bool accepted = false;

  if (isAuthorized(entryRFID)) {

    Serial.println("Authorized RFID card detected.");

    accepted = registerEntry(uid);

  } else {

    Serial.println("Unregistered RFID card detected.");
    Serial.println("Checking for a pending registration...");

    showLCD("UNKNOWN CARD", "Checking records", 0);

    String registrationToken =
      getPendingRegistrationToken();

    if (registrationToken.length() > 0) {

      Serial.println("Pending registration found.");

      accepted = assignRFIDToPendingUser(
        uid,
        registrationToken
      );

      if (accepted) {

        Serial.println("Registration scan completed.");
        Serial.println("Vehicle must clear the sensor before another scan.");
      }

    } else {

      Serial.println("ENTRY DENIED!");
      Serial.println("No pending registration was found.");

      showLCD("ENTRY DENIED", "Not registered", 3000);
    }
  }

  entryRFID.PICC_HaltA();
  entryRFID.PCD_StopCrypto1();

  return accepted;
}

// ============================================
// PROCESS EXIT RFID
// ============================================

bool processExitScanner() {

  if (!exitRFID.PICC_IsNewCardPresent()) {
    return false;
  }

  if (!exitRFID.PICC_ReadCardSerial()) {
    return false;
  }

  Serial.println();
  Serial.println("EXIT RFID CARD DETECTED!");

  showLCD("EXIT CARD FOUND", "Checking card...", 0);

  String uid = getCardUID(exitRFID);

  Serial.print("Card UID: ");
  Serial.println(uid);

  bool completed = false;

  if (!isAuthorized(exitRFID)) {

    Serial.println("EXIT DENIED!");
    Serial.println("Unauthorized RFID card.");

    showLCD("EXIT DENIED", "Unauthorized", 3000);

  } else {

    int slot = findSessionByUID(uid);

    if (slot < 0) {

      Serial.println("EXIT DENIED!");
      Serial.println("No active parking session matches this card.");

      showLCD("EXIT DENIED", "No active session", 3000);

    } else {

      Serial.println("Exit access validated.");

      completed = registerExit(slot);
    }
  }

  exitRFID.PICC_HaltA();
  exitRFID.PCD_StopCrypto1();

  return completed;
}

// ============================================
// IR SENSOR CHECK
// ============================================

bool vehicleDetected(int pin) {

  return digitalRead(pin) == IR_DETECTED_STATE;
}

// ============================================
// SETUP
// ============================================

void setup() {

  Serial.begin(115200);

  // ------------------------------------------
  // INITIALIZE LCD
  // ------------------------------------------

  Wire.begin(LCD_SDA_PIN, LCD_SCL_PIN);

  lcd.init();
  lcd.backlight();
  lcd.clear();

  showLCD("TapPark", "Initializing...", 0);

  delay(1500);

  // ------------------------------------------
  // INITIALIZE PARKING SESSIONS
  // ------------------------------------------

  for (byte i = 0; i < PARKING_CAPACITY; i++) {

    sessions[i].occupied = false;
    sessions[i].uid = "";
    sessions[i].entryEpoch = 0;
    sessions[i].exitPending = false;
    sessions[i].pendingExitEpoch = 0;
    sessions[i].transactionId = "";
  }

  // ------------------------------------------
  // IR SENSORS
  // ------------------------------------------

  pinMode(ENTRY_IR_PIN, INPUT);
  pinMode(EXIT_IR_PIN, INPUT);

  // ------------------------------------------
  // LEDS
  // ------------------------------------------

  pinMode(GREEN_LED_PIN, OUTPUT);
  pinMode(RED_LED_PIN, OUTPUT);

  digitalWrite(GREEN_LED_PIN, LOW);
  digitalWrite(RED_LED_PIN, LOW);

  // ------------------------------------------
  // RFID SS PINS
  // ------------------------------------------

  pinMode(ENTRY_SS_PIN, OUTPUT);
  pinMode(EXIT_SS_PIN, OUTPUT);

  digitalWrite(ENTRY_SS_PIN, HIGH);
  digitalWrite(EXIT_SS_PIN, HIGH);

  // ------------------------------------------
  // RFID RESET PINS
  // ------------------------------------------

  pinMode(ENTRY_RST_PIN, OUTPUT);
  pinMode(EXIT_RST_PIN, OUTPUT);

  digitalWrite(ENTRY_RST_PIN, HIGH);
  digitalWrite(EXIT_RST_PIN, HIGH);

  // ------------------------------------------
  // SHARED SPI INITIALIZATION
  // ------------------------------------------

  SPI.begin(SCK_PIN, MISO_PIN, MOSI_PIN);

  // ------------------------------------------
  // INITIALIZE ENTRY RFID
  // ------------------------------------------

  entryRFID.PCD_Init();
  delay(50);

  // ------------------------------------------
  // INITIALIZE EXIT RFID
  // ------------------------------------------

  exitRFID.PCD_Init();
  delay(50);

  // ------------------------------------------
  // INITIAL SENSOR STATES
  // ------------------------------------------

  entrySensorArmed = !vehicleDetected(ENTRY_IR_PIN);
  exitSensorArmed = !vehicleDetected(EXIT_IR_PIN);

  // ------------------------------------------
  // SERIAL STARTUP INFORMATION
  // ------------------------------------------

  Serial.println();
  Serial.println("========================================");
  Serial.println("       SMART PARKING MANAGEMENT");
  Serial.println("========================================");

  Serial.println("Parking Capacity: 3 spaces");
  Serial.println("Entry RFID initialized.");
  Serial.println("Exit RFID initialized.");
  Serial.println("Entry IR sensor initialized.");
  Serial.println("Exit IR sensor initialized.");
  Serial.println("Green and red LEDs initialized.");
  Serial.println("LCD initialized.");
  Serial.println("Buzzer: REMOVED.");
  Serial.println("Servo barrier: DISABLED.");
  Serial.println("RFID registration: ENABLED.");

  Serial.println("========================================");

  // ------------------------------------------
  // WIFI CONNECTION
  // ------------------------------------------

  connectWiFi();

  // ------------------------------------------
  // TIME SYNCHRONIZATION
  // ------------------------------------------

  synchronizeTime();

  // ------------------------------------------
  // REFRESH REGISTERED RFID USERS
  // ------------------------------------------

  if (WiFi.status() == WL_CONNECTED) {
    refreshAuthorizedCards();
  }

  // ------------------------------------------
  // UPDATE PARKING INDICATORS
  // ------------------------------------------

  updateParkingLEDs();

  // ------------------------------------------
  // SYSTEM READY
  // ------------------------------------------

  Serial.println();
  Serial.println("SYSTEM READY!");
  Serial.println("Waiting for a vehicle at the entry or exit sensor.");

  showIdleLCD();
}

// ============================================
// MAIN LOOP
// ============================================

void loop() {

  // ------------------------------------------
  // UPDATE LCD TIMED MESSAGES
  // ------------------------------------------

  updateLCDMessage();

  // ------------------------------------------
  // REFRESH REGISTERED RFID CARDS EVERY 30 SEC
  // ------------------------------------------

  if (
    millis() - lastUserRefresh >= USER_REFRESH_INTERVAL
  ) {

    if (WiFi.status() == WL_CONNECTED) {
      refreshAuthorizedCards();
    }
  }

  // ------------------------------------------
  // READ BOTH IR SENSORS
  // ------------------------------------------

  bool entryDetected = vehicleDetected(ENTRY_IR_PIN);
  bool exitDetected = vehicleDetected(EXIT_IR_PIN);

  // ------------------------------------------
  // ENTRY SENSOR
  // ------------------------------------------

  if (!entryDetected) {

    entrySensorArmed = true;

  } else if (entrySensorArmed) {

    if (millis() - lastEntryScan >= SCAN_COOLDOWN) {

      Serial.println("ENTRY VEHICLE DETECTED.");
      Serial.println("Entry RFID processing enabled.");

      if (!lcdOverride) {
        showLCD("ENTRY DETECTED", "Scan RFID card", 0);
      }

      bool accepted = processEntryScanner();

      lastEntryScan = millis();

      if (accepted) {

        entrySensorArmed = false;

        Serial.println("Entry sensor locked until vehicle clears.");
      }
    }
  }

  // ------------------------------------------
  // EXIT SENSOR
  // ------------------------------------------

  if (!exitDetected) {

    exitSensorArmed = true;

  } else if (exitSensorArmed) {

    if (millis() - lastExitScan >= SCAN_COOLDOWN) {

      Serial.println("EXIT VEHICLE DETECTED.");
      Serial.println("Exit RFID processing enabled.");

      if (!lcdOverride) {
        showLCD("EXIT DETECTED", "Scan RFID card", 0);
      }

      bool completed = processExitScanner();

      lastExitScan = millis();

      if (completed) {

        exitSensorArmed = false;

        Serial.println("Exit sensor locked until vehicle clears.");
      }
    }
  }

  // ------------------------------------------
  // CLEAR INDEFINITE SENSOR PROMPT
  // ONLY WHEN BOTH SENSORS ARE CLEAR
  // ------------------------------------------

  if (
    !entryDetected &&
    !exitDetected &&
    lcdOverride &&
    lcdMessageUntil == 0
  ) {

    clearLCDOverride();
  }

  delay(20);
}
