#include <WiFi.h>
#include <HTTPClient.h>
#include "Ultrasonic.h"

// ========================================
// WIFI
// ========================================

const char *ssid = "MEO-E55150";
const char *password = "1dcd63cbdd";

const char *serverURL =
    "http://192.168.1.162:80/common-ground/server/sensor_data.php";

// ========================================
// SENSORS
// ========================================

#define MICRO 2 // Microphone (analog)

// Ultrasonic sensor
Ultrasonic ultrasonic(7);

// ========================================
// SETUP
// ========================================

void setup()
{
    Serial.begin(115200);

    pinMode(MICRO, INPUT);

    // Connect to Wi-Fi
    WiFi.begin(ssid, password);

    Serial.print("Connecting to Wi-Fi");

    while (WiFi.status() != WL_CONNECTED)
    {
        delay(500);
        Serial.print(".");
    }

    Serial.println();
    Serial.println("Wi-Fi connected!");

    Serial.print("ESP32 IP: ");
    Serial.println(WiFi.localIP());
}

// ========================================
// SEND DATA TO PHP SERVER
// ========================================

void sendSensorData(long distance, int volume)
{
    if (WiFi.status() != WL_CONNECTED)
    {
        Serial.println("Wi-Fi disconnected!");
        return;
    }

    HTTPClient http;

    http.begin(serverURL);
    http.addHeader("Content-Type", "application/json");

    // Create JSON with both measurements
    String jsonData = "{";
    jsonData += "\"distance\":" + String(distance) + ",";
    jsonData += "\"volume\":" + String(volume);
    jsonData += "}";

    Serial.println("Sending to server:");
    Serial.println(jsonData);

    int responseCode = http.POST(jsonData);

    Serial.print("HTTP response: ");
    Serial.println(responseCode);

    if (responseCode > 0)
    {
        Serial.println(http.getString());
    }
    else
    {
        Serial.println("Failed to send data.");
    }

    http.end();
}

// ========================================
// MAIN LOOP
// ========================================

void loop()
{
    // Measure distance
    long distance = ultrasonic.MeasureInCentimeters();

    // Measure loudness
    int volume = analogRead(MICRO);

    // Print measurements
    Serial.print("Distance: ");
    Serial.print(distance);
    Serial.println(" cm");

    Serial.print("Volume: ");
    Serial.println(volume);

    // Send both measurements
    if (distance > 0 && distance <= 400)
    {
        sendSensorData(distance, volume);
    }

    delay(250);
}