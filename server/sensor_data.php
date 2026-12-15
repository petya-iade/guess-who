<?php

header("Content-Type: application/json");
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");

// Handle browser preflight requests
if ($_SERVER["REQUEST_METHOD"] === "OPTIONS") {
    http_response_code(204);
    exit;
}

// File where measurements are stored
$dataFile = __DIR__ . "/sensor_data.json";

// Default sensor values
$defaultData = [
    "distance" => 0,
    "volume" => 0
];

// Load existing sensor data
function getSensorData($file, $defaults) {

    if (file_exists($file)) {
        $data = json_decode(file_get_contents($file), true);

        if (is_array($data)) {
            return array_merge($defaults, $data);
        }
    }

    return $defaults;
}

// ==================================================
// POST REQUEST
// ==================================================

if ($_SERVER["REQUEST_METHOD"] === "POST") {

    $json = file_get_contents("php://input");
    $data = json_decode($json, true);

    if (!is_array($data)) {
        http_response_code(400);
        echo json_encode(["error" => "Invalid JSON"]);
        exit;
    }

    // Load current values so one sensor doesn't
    // overwrite the other sensor's measurement
    $currentData = getSensorData($dataFile, $defaultData);

    // ESP32 DISTANCE
    if (isset($data["distance"])) {

        if (!is_numeric($data["distance"])) {
            http_response_code(400);
            echo json_encode(["error" => "Invalid distance"]);
            exit;
        }

        $distance = (float) $data["distance"];

        if ($distance < 0 || $distance > 400) {
            http_response_code(400);
            echo json_encode(["error" => "Distance out of range"]);
            exit;
        }

        $currentData["distance"] = $distance;
    }

    // MICROPHONE VOLUME
    if (isset($data["volume"])) {

        if (!is_numeric($data["volume"])) {
            http_response_code(400);
            echo json_encode(["error" => "Invalid volume"]);
            exit;
        }

        $volume = (float) $data["volume"];

        if ($volume < 0 || $volume > 4095) {
            http_response_code(400);
            echo json_encode(["error" => "Volume out of range"]);
            exit;
        }

        $currentData["volume"] = $volume;
    }

    // Save both measurements
    $saved = file_put_contents(
        $dataFile,
        json_encode($currentData),
        LOCK_EX
    );

    if ($saved === false) {
        http_response_code(500);
        echo json_encode(["error" => "Could not save sensor data"]);
        exit;
    }

    echo json_encode([
        "success" => true,
        "data" => $currentData
    ]);

    exit;
}

// ==================================================
// GET REQUEST
// ==================================================

if ($_SERVER["REQUEST_METHOD"] === "GET") {

    echo json_encode(
        getSensorData($dataFile, $defaultData)
    );

    exit;
}

http_response_code(405);
echo json_encode(["error" => "Method not allowed"]);

?>