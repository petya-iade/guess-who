let faceMesh;
let faces = [];

let distanceCm = 0;
let previousDistance = null;
let distanceChanged = false;
let distanceInterval = null;
let distanceRequestInProgress = false;
let truthPopupUntil = 0;
const TRUTH_POPUP_DURATION = 4000; // 4 seconds
const DISTANCE_CHANGE_THRESHOLD = 5; // 5 cm

const DISTANCE_THRESHOLD = 150;

// HARDWARE MIC (raw ESP32 readings)
let volume = 0;
let previousVolume = 0;
let volumeIncreaseCount = 0;
const VOLUME_QUIET = 200; // at or below: nothing falls
const VOLUME_LOUD = 2000; // at or above: MAX_DROPS
const MAX_DROPS = 20;
let drops = [];

// Prevent accidental clicks from restarting the quiz
let resultScreenStartTime = 0;
let webcamReadyHandled = false;
const START_OVER_DELAY = 1000;

let faceOptions = {
  maxFaces: 1,
  refineLandmarks: false,
  flipHorizontal: false,
};

let lastClickTime = 0;

// SCREENS: "title" -> "intro" -> "quiz" (-> camera result)
let screen = "title";

// QUIZ DATA
let predictions;
let img, img_hand, img_trophy, img_sexism;
let availableQuizzes = [];
let quizQuestions = [];
let quizIndex = 0;

// ANSWERS
let currentWord = 0;

let biasedAnswers = 0; // answers that matched the predicted label
let unbiasedAnswers = 0; // answers that went against it

// WEBCAM
let cam;
let webcamStarted = false;

// FILTER
let filterType = "";

let cardTransition = ""; // "", "out", or "in"
let cardTransitionStart = 0;
const CARD_TRANSITION_MS = 260;

// ============================================================
// STYLE
// ============================================================

const DISPLAY_FONT = "Bricolage Grotesque";
const BODY_FONT = "Special Elite";

let bgColor = "#F0FA91";
let rayColor = "#f7ffae";
let ink = "#0B2E1D";
let cream = "#FFFDF5";

let sunny = "#FFD23F";

const OUTLINE = 4; // thick outlines
const SHADOW = 7; // 3D bottom edge

// ANIMATION STATE
let progressAnim = 0;
let meterAnim = 0;

// ANSWER FEEDBACK
const FEEDBACK_MS = 1800;
let feedbackUntil = 0;
let feedbackStart = 0;
let feedbackType = ""; // "correct" | "wrong" | "skip"
let lastAnswer = "";

// SENTENCE CARD
let sentence = { text: "", born: 0 };

let cloudBounds = {
  left: 40,
  right: 600,
  top: 235,
  bottom: 580,
};

// BUTTONS
let skipButton = { x: 480, y: 675, w: 110, h: 50 };
let womenButton = { x: 30, y: 750, w: 180, h: 80 };
let menButton = { x: 230, y: 750, w: 180, h: 80 };
let nonBinaryButton = { x: 430, y: 750, w: 180, h: 80 };
let startOverButton = { x: 40, y: 790, w: 560, h: 80 };
let gameOnButton = { x: 40, y: 790, w: 560, h: 80 };
let titleButton = { x: 100, y: 375, w: 370, h: 65 };

// ============================================================
// SMALL HELPERS
// ============================================================

function hit(b) {
  return (
    mouseX > b.x && mouseX < b.x + b.w && mouseY > b.y && mouseY < b.y + b.h
  );
}

// Heavy headline text
function setDisplay(size) {
  textFont(DISPLAY_FONT);
  textStyle(BOLD);
  textSize(size);
}

function setBody(size, style = NORMAL) {
  textFont(BODY_FONT);
  textStyle(style);
  textSize(size);
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * pow(t - 1, 3) + c1 * pow(t - 1, 2);
}

function easeInOut(t) {
  if (t < 0.5) {
    return 2 * t * t;
  } else {
    return 1 - pow(-2 * t + 2, 2) / 2;
  }
}

// Card with thick outline and a solid 3D bottom edge
function backgroundRect(x, y, w, h, r, fillCol, shadowCol = ink) {
  stroke(ink);
  strokeWeight(OUTLINE);
  fill(shadowCol);
  rect(x, y + SHADOW, w, h, r);

  fill(fillCol);
  rect(x, y, w, h, r);
}

// Tactile button: lifts on hover, sinks into its edge when pressed
function primaryButton(btn, label, fillCol, txtCol, opts = {}) {
  const over = hit(btn);
  const down = opts.forceDown || (over && mouseIsPressed);
  let s = 0;

  if (down) {
    s = SHADOW - 1;
  } else if (over) {
    s = -2;
  }

  if (over) cursor(HAND);

  stroke(ink);
  strokeWeight(OUTLINE);
  fill(opts.shadowCol || ink);
  rect(btn.x, btn.y + SHADOW, btn.w, btn.h, 20);

  fill(fillCol);
  rect(btn.x, btn.y + s, btn.w, btn.h, 20);

  noStroke();
  fill(txtCol);
  textAlign(CENTER, CENTER);
  setDisplay(opts.size || 26);
  text(label, btn.x + btn.w / 2, btn.y + btn.h / 2 + s);
}

// ============================================================
// BACKGROUND (lime + slowly turning sunburst)
// ============================================================

function drawBackground() {
  background(255);

  noStroke();
  fill(bgColor);
  rect(5, 5, width - 10, height - 10);

  let ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.rect(5, 5, width - 10, height - 10);
  ctx.clip();

  let cx = width / 2;
  let cy = 360;
  let R = 1400;
  let n = 14;
  let rot = millis() * 0.00004;

  fill(rayColor);
  noStroke();

  for (let i = 0; i < n; i++) {
    let a0 = rot + (i * TWO_PI) / n;
    let a1 = a0 + TWO_PI / n / 2;

    triangle(
      cx,
      cy,
      cx + cos(a0) * R,
      cy + sin(a0) * R,
      cx + cos(a1) * R,
      cy + sin(a1) * R,
    );
  }

  ctx.restore();
}

// ============================================================
// ILLUSTRATIONS (drawn in code)
// ============================================================

function drawThinker(cx, bottomY, s) {
  push();
  translate(cx, bottomY);
  scale(s);

  // gentle bob
  translate(0, sin(millis() * 0.002) * 3);

  // bigger image that bobs with the character
  image(img, -120, -350, 240, 340);

  // question mark
  push();
  translate(-110, -336 + sin(millis() * 0.004) * 5);
  rotate(-0.25);
  stroke(ink);
  strokeWeight(6);
  fill(sunny);
  textAlign(CENTER, CENTER);
  setDisplay(86);
  text("?", 0, 0);
  pop();

  pop();
}

function drawHand(tipX, tipY) {
  push();
  translate(tipX, tipY);
  rotate(-0.25);

  image(img_hand, -70, -10, 82, 102);

  pop();
}

// ============================================================
// PRELOAD
// ============================================================

function preload() {
  quizzes = loadJSON(
    "../data/processed/gender_classifier/quizzes.json",
    function () {
      console.log("Predictions loaded successfully");
    },
    function (error) {
      console.error("Could not load predictions:", error);
    },
  );
  img = loadImage("assets/person-thinking.png");
  img_hand = loadImage("assets/pointedhand.png");
  img_trophy = loadImage("assets/trophey.png");
  img_sexism = loadImage("assets/no-sexism.png");
}

// ============================================================
// SETUP
// ============================================================

async function setup() {
  createCanvas(640, 910);

  console.log("Quizzes variable:", quizzes);
  console.log("Is array:", Array.isArray(quizzes));

  if (!quizzes || Object.keys(quizzes).length === 0) {
    console.error("No generated quizzes were loaded.");
    return;
  }

  availableQuizzes = Array.isArray(quizzes) ? quizzes : Object.values(quizzes);

  console.log("Available quizzes:", availableQuizzes.length);

  quizIndex = 0;
  loadQuiz(0);

  try {
    faceMesh = await ml5.faceMesh(faceOptions);
    console.log("FaceMesh loaded!");
  } catch (error) {
    console.error("FaceMesh could not be loaded:", error);
  }
}

// ============================================================
// DISTANCE DATA FROM MAMP / PHP SERVER
// ============================================================

function getDataFromServer() {
  if (distanceRequestInProgress) return;
  if (!webcamStarted || !cam || !cam.elt || cam.elt.readyState < 2) return;

  distanceRequestInProgress = true;

  fetch("../server/sensor_data.php?t=" + Date.now())
    .then((response) => {
      console.log("HTTP status:", response.status);

      if (!response.ok) {
        throw new Error("Server response was not OK");
      }

      return response.json();
    })
    .then((sensorData) => {
      console.log("Sensor data:", sensorData);

      // Update distance

      // Update distance
      const newDistance = Number(sensorData.distance);

      if (Number.isFinite(newDistance) && newDistance > 0) {
        distanceCm = newDistance;

        if (previousDistance === null) {
          // First reading: establish baseline
          previousDistance = newDistance;
        } else {
          // Check if person moved backwards
          const movedBack =
            newDistance - previousDistance >= DISTANCE_CHANGE_THRESHOLD;

          if (movedBack && millis() >= truthPopupUntil) {
            console.log("PERSON MOVED BACK!");

            // Show popup for 4 seconds
            truthPopupUntil = millis() + TRUTH_POPUP_DURATION;
          }

          // Always update previous reading
          previousDistance = newDistance;
        }
      }

      // Update volume
      volume = Number(sensorData.volume) || 0;

      console.log("Distance:", distanceCm);
      console.log("Volume:", volume);
    })
    .catch((error) => {
      console.error("Error getting sensor data:", error);
    })
    .finally(() => {
      distanceRequestInProgress = false;
    });
}

// ============================================================
// START DISTANCE POLLING
// ============================================================

function startDistancePolling() {
  if (distanceInterval !== null) return;

  if (!cam || cam.elt.readyState < 2) {
    console.log("Waiting for webcam video to become ready...");
    return;
  }

  console.log("Webcam ready. Starting distance readings from MAMP.");

  getDataFromServer();

  distanceInterval = setInterval(() => {
    getDataFromServer();
  }, 300);
}

// ============================================================
// STOP DISTANCE POLLING
// ============================================================

function stopDistancePolling() {
  if (distanceInterval !== null) {
    clearInterval(distanceInterval);
    distanceInterval = null;
  }

  distanceRequestInProgress = false;
  distanceCm = 0;
  volume = 0;
  drops = [];
  previousDistance = null;
  distanceChanged = false;

  console.log("Distance polling stopped.");
}

// ============================================================
// TRUTH POPUP
// ============================================================

function drawTruthPopup() {
  push();

  // Dark transparent overlay
  noStroke();
  fill(0, 0, 0, 185);
  rect(0, 0, width, height);

  // Popup background
  backgroundRect(width / 2 - 245, height / 2 - 95, 490, 190, 26, sunny);

  // Popup text
  noStroke();
  fill(ink);
  textAlign(CENTER, CENTER);
  setDisplay(28);

  text("Are you afraid to\nsee the truth?", width / 2, height / 2);

  pop();
}

// ============================================================
// LOAD QUIZ
// ============================================================

// Any quiz except the one just played
function randomQuizIndex() {
  const count = availableQuizzes.length;
  if (count < 2) return 0;

  const step = floor(random(1, count));
  return (quizIndex + step) % count;
}

function loadQuiz(index) {
  cardTransition = "";
  cardTransitionStart = 0;

  if (!Array.isArray(availableQuizzes) || availableQuizzes.length === 0) {
    console.error("No quizzes available.");
    return;
  }

  // Use the index passed into this function.
  quizIndex = Number.isInteger(index)
    ? Math.max(0, Math.min(index, availableQuizzes.length - 1))
    : 0;

  const quiz = availableQuizzes[quizIndex];

  // Your JSON uses "sentences", not "clusters".
  if (!quiz || !Array.isArray(quiz.sentences)) {
    console.error("Invalid quiz structure:", quiz);
    return;
  }

  quizQuestions = quiz.sentences
    .filter(function (item) {
      return (
        item &&
        typeof item.text === "string" &&
        typeof item.source_category === "string" &&
        typeof item.predicted_category === "string"
      );
    })
    .map(function (item) {
      return [
        item.text,
        item.source_category.trim().toLowerCase(),
        item.predicted_category.trim().toLowerCase(),
      ];
    });

  if (quizQuestions.length === 0) {
    console.error("No valid questions found in quiz:", quiz);
    return;
  }

  currentWord = 0;
  biasedAnswers = 0;
  unbiasedAnswers = 0;
  filterType = "";

  progressAnim = 0;
  meterAnim = 0;
  feedbackUntil = 0;

  showSentence(quizQuestions[0][0]);

  console.log("Loaded quiz:", quizIndex + 1);
  console.log("Questions:", quizQuestions);
}

// ============================================================
// DRAW
// ============================================================

function draw() {
  cursor(ARROW);

  drawBackground();

  if (screen === "title") {
    drawTitleScreen();
    return;
  }

  if (screen === "intro") {
    drawIntroScreen();
    return;
  }

  if (webcamStarted) {
    drawResultScreen();
    return;
  }

  if (quizQuestions.length === 0) {
    fill(ink);
    noStroke();
    textAlign(CENTER, CENTER);
    setDisplay(22);
    text("Loading quiz...", width / 2, height / 2);
    return;
  }

  // All questions answered: wait for FaceMesh, then open the mirror
  if (currentWord >= quizQuestions.length) {
    fill(ink);
    noStroke();
    textAlign(CENTER, CENTER);
    setDisplay(26);
    text("Warming up the mirror...", width / 2, height / 2);

    if (faceMesh) startWebcam();
    return;
  }

  // Move on once the answer feedback has been shown
  // Start sliding the current card out after feedback
  if (feedbackUntil && millis() > feedbackUntil) {
    feedbackUntil = 0;
    cardTransition = "out";
    cardTransitionStart = millis();
  }

  // Finish sliding out, then load the next question
  if (
    cardTransition === "out" &&
    millis() - cardTransitionStart >= CARD_TRANSITION_MS
  ) {
    advanceQuestion();

    if (currentWord >= quizQuestions.length) {
      cardTransition = "";
      return;
    }

    cardTransition = "in";
    cardTransitionStart = millis();
  }

  // Finish sliding the new card in
  if (
    cardTransition === "in" &&
    millis() - cardTransitionStart >= CARD_TRANSITION_MS
  ) {
    cardTransition = "";
  }

  drawHeader();
  drawSentenceCard();

  noStroke();
  fill(ink);
  textAlign(LEFT, CENTER);
  setBody(28, BOLD);
  text("Choose:", 40, 700);

  drawButtons();
}

// ============================================================
// TITLE SCREEN
// ============================================================

function drawTitleScreen() {
  // Yellow blob behind the speech bubble
  push();
  translate(15, 0); // Move everything 30 pixels to the right
  push();
  translate(300, 292);
  rotate(-0.2);
  stroke(ink);
  strokeWeight(OUTLINE);
  fill(sunny);
  rect(-272, -172, 524, 300, 50);

  // Grey dot grid
  noStroke();
  fill(100); // grey dots

  for (let x = -260; x <= 240; x += 15) {
    for (let y = -160; y <= 110; y += 15) {
      circle(x, y, 4);
    }
  }

  pop();

  // Bubble tail
  stroke(ink);
  strokeWeight(OUTLINE);
  fill(ink);
  triangle(400, 480, 480, 480, 480, 545);

  // Speech bubble
  backgroundRect(60, 130, 470, 350, 40, cream);

  // Headline
  noStroke();
  fill(ink);
  textAlign(LEFT, CENTER);
  setDisplay(72);
  text("Guess", 100, 200);
  text("Who?", 100, 270);

  setBody(26, NORMAL);
  text("Test your intuition.", 100, 330);

  primaryButton(titleButton, "Get started", ink, cream, {
    shadowCol: cream,
    size: 25,
  });

  push();
  rotate(0.3);
  image(img_trophy, 460, -80, 160, 190);
  pop();

  // Illustration
  drawThinker(486, 912, 1);
}

// ============================================================
// INTRO / HOW-TO SCREEN
// ============================================================

function drawIntroScreen() {
  // Headline
  noStroke();
  fill(ink);
  textAlign(LEFT, CENTER);
  setDisplay(42);
  text("Men, Women", 40, 168);
  text("or Non-binary?", 40, 225);

  image(img_sexism, 356, 50, 280, 250);

  // Explanation
  textAlign(LEFT, TOP);
  setBody(24, NORMAL);
  text(
    "You'll see sentences from male, female and non-binary online communities. You have to guess where they appeared.",
    40,
    300,
    560,
    150,
  );

  // Demo card
  let cardX = 40;
  let cardY = 452;

  backgroundRect(cardX, cardY, 560, 200, 30, cream);

  let chipW = 164;
  let chipY = cardY + 62;
  let chips = [0, 1, 2].map(function (i) {
    return {
      x: 58 + i * (chipW + 16),
      y: chipY,
      w: chipW,
      h: 72,
    };
  });

  // Animated tap demo: hand glides to a chip, taps, glides to the other
  let t = millis() / 1000;
  let period = 1.7;
  let idx = floor(t / period) % 3;
  let local = (t % period) / period;

  let cur = chips[idx];
  let prev = chips[(idx + 2) % 3];

  let move = easeInOut(constrain(local / 0.4, 0, 1));
  let tx = lerp(prev.x + prev.w / 2, cur.x + cur.w / 2, move) + 26;
  let ty = lerp(prev.y + prev.h / 2, cur.y + cur.h / 2, move) + 8;

  let tapping = local > 0.5 && local < 0.75;

  // Chips
  function drawChip(chip, label, col, pressed) {
    let s = 0;

    if (pressed) {
      s = SHADOW - 1;
    }

    stroke(ink);
    strokeWeight(OUTLINE);
    fill(cream);
    rect(chip.x, chip.y + SHADOW, chip.w, chip.h, 18);

    fill(col);
    rect(chip.x, chip.y + s, chip.w, chip.h, 18);

    noStroke();
    fill(cream);
    textAlign(CENTER, CENTER);
    setDisplay(24);
    text(label, chip.x + chip.w / 2, chip.y + chip.h / 2 + s);
  }

  let labels = ["Women", "Men", "Non-binary"];

  for (let i = 0; i < labels.length; i++) {
    drawChip(chips[i], labels[i], ink, tapping && idx === i);
  }

  // Tap ripple
  if (local > 0.5) {
    let r = (local - 0.5) * 150;

    noFill();
    stroke(ink);
    strokeWeight(3);
    drawingContext.globalAlpha = constrain(1 - (local - 0.5) * 2.2, 0, 1);
    ellipse(cur.x + cur.w / 2 + 26, cur.y + cur.h / 2 + 8, r, r);
    drawingContext.globalAlpha = 1;
  }

  let handOffset = 0;

  if (tapping) {
    handOffset = 8;
  }

  drawHand(tx, ty + handOffset);

  // Caption
  noStroke();
  fill(ink);
  textAlign(CENTER, TOP);
  setBody(21, BOLD);
  text("Go with your gut.", width / 2, 696);

  primaryButton(gameOnButton, "Game on", ink, cream, {
    shadowCol: cream,
    size: 26,
  });
}

// ============================================================
// HEADER
// ============================================================

function drawHeader() {
  let total = quizQuestions.length;
  let margin = 35;
  let gap = 16;

  let availableWidth = width - margin * 2;
  let segmentWidth = (availableWidth - gap * (total - 1)) / total;

  // Progress bar fills smoothly (and counts the answer being revealed)
  let target = currentWord;

  if (feedbackUntil) {
    target = currentWord + 1;
  }

  progressAnim = max(progressAnim, lerp(progressAnim, target, 0.15));

  strokeCap(ROUND);

  for (let i = 0; i < total; i++) {
    let x = margin + i * (segmentWidth + gap) + 6;
    let w = segmentWidth - 12;

    // outline
    stroke(ink);
    strokeWeight(16);
    line(x, 48, x + w, 48);

    // empty track
    stroke(cream);
    strokeWeight(8);
    line(x, 48, x + w, 48);

    // filled part
    let fillAmount = constrain(progressAnim - i, 0, 1);

    if (fillAmount > 0.02) {
      stroke(90);
      line(x, 48, x + w * fillAmount, 48);
    }
  }

  noStroke();
  fill(ink);

  textAlign(LEFT, CENTER);
  setBody(26, BOLD);
  text("Question " + (currentWord + 1) + ".", 35, 108);

  setDisplay(50);
  text("Who said it?", 35, 160);
}

function showSentence(str) {
  sentence = { text: str, born: millis() };
}

// ============================================================
// DRAW SENTENCE CARD
// ============================================================

function drawSentenceCard() {
  let cw = cloudBounds.right - cloudBounds.left;
  let ch = cloudBounds.bottom - cloudBounds.top;

  push();

  // Slide the card out to the left or in from the right
  let slideX = 0;

  if (cardTransition === "out") {
    let t = constrain(
      (millis() - cardTransitionStart) / CARD_TRANSITION_MS,
      0,
      1,
    );

    slideX = -width * easeInOut(t);
  } else if (cardTransition === "in") {
    let t = constrain(
      (millis() - cardTransitionStart) / CARD_TRANSITION_MS,
      0,
      1,
    );

    slideX = width * (1 - easeInOut(t));
  }

  translate(slideX, 0);

  // Card shakes slightly when an answer is revealed
  if (feedbackUntil) {
    let t = constrain((millis() - feedbackStart) / 250, 0, 1);
    translate(sin(t * PI * 6) * 4 * (1 - t), 0);
  }

  backgroundRect(cloudBounds.left, cloudBounds.top, cw, ch, 28, cream);

  // Sentence with pop-in animation, wrapped inside the card
  let pop_t = constrain((millis() - sentence.born) / 380, 0, 1);

  if (pop_t > 0) {
    push();
    translate(cloudBounds.left + cw / 2, cloudBounds.top + ch / 2);
    scale(easeOutBack(pop_t));
    noStroke();
    fill(ink);
    setBody(32, BOLD);
    textLeading(54);
    textAlign(CENTER, CENTER);
    rectMode(CENTER);
    text(sentence.text, 0, 0, cw - 70, ch - 50);
    pop();
  }

  // Answer reveal sticker
  if (feedbackUntil) {
    noStroke();
    fill(255, 253, 245, 160);
    rect(cloudBounds.left, cloudBounds.top, cw, ch, 28);
    drawReactionPopup(cloudBounds.left + cw / 2, cloudBounds.top + ch / 2);
  }

  pop();
}

// ============================================================
// DRAW BUTTONS
// ============================================================

function drawButtons() {
  let locked = feedbackUntil > 0;

  primaryButton(womenButton, "Women", ink, cream, {
    shadowCol: cream,
    forceDown: locked && lastAnswer === "women",
  });

  primaryButton(menButton, "Men", ink, cream, {
    shadowCol: cream,
    forceDown: locked && lastAnswer === "men",
  });

  primaryButton(nonBinaryButton, "Non-binary", ink, cream, {
    shadowCol: cream,
    size: 23,
    forceDown: locked && lastAnswer === "non-binary",
  });

  // SKIP LINK
  let over = hit(skipButton) && !locked;
  if (over) cursor(HAND);

  let cx = skipButton.x + skipButton.w / 2;

  if (over) {
    cx = cx + 3;
  }

  let cy = skipButton.y + skipButton.h / 2;

  noStroke();
  fill(ink);
  textAlign(CENTER, CENTER);
  setBody(23, BOLD);
  text("Skip >>", cx, cy);

  let tw = textWidth("Skip >>");

  stroke(ink);
  if (over) {
    strokeWeight(4);
  } else {
    strokeWeight(3);
  }
  strokeCap(SQUARE);
  line(cx - tw / 2, cy + 19, cx + tw / 2, cy + 19);

  noStroke();
}

// ============================================================
// MOUSE PRESSED
// ============================================================

function mousePressed() {
  // Ignore duplicate clicks within 300 milliseconds
  if (millis() - lastClickTime < 300) {
    return;
  }

  lastClickTime = millis();

  // TITLE SCREEN
  if (screen === "title") {
    if (hit(titleButton)) screen = "intro";
    return;
  }

  // INTRO SCREEN
  if (screen === "intro") {
    if (hit(gameOnButton)) {
      screen = "quiz";

      // Fresh start so the first word cloud pops in now
      progressAnim = 0;
      feedbackUntil = 0;

      if (quizQuestions.length > 0) {
        showSentence(quizQuestions[0][0]);
      }
    }
    return;
  }

  // RESULT SCREEN: START OVER
  if (webcamStarted) {
    // Do not accept clicks until the result screen is ready
    if (!webcamReadyHandled) return;

    if (millis() - resultScreenStartTime < START_OVER_DELAY) {
      return;
    }

    if (hit(startOverButton)) resetGame();

    return;
  }

  if (quizQuestions.length === 0) return;

  // Ignore clicks while feedback or card transition is happening
  if (feedbackUntil || cardTransition !== "") return;
  if (currentWord >= quizQuestions.length) return;

  let answer = "";

  if (hit(menButton)) {
    answer = "men";
  } else if (hit(womenButton)) {
    answer = "women";
  } else if (hit(nonBinaryButton)) {
    answer = "non-binary";
  } else if (hit(skipButton)) {
    answer = "skip";
  } else {
    return;
  }

  // Validate current question
  let currentQuestion = quizQuestions[currentWord];

  if (
    !currentQuestion ||
    !Array.isArray(currentQuestion) ||
    currentQuestion.length < 2
  ) {
    console.error("Invalid question at index:", currentWord, quizQuestions);
    return;
  }

  const [, realLabel, predictedLabel] = currentQuestion;

  // Count bias
  if (answer === "skip") {
    unbiasedAnswers++;
  } else if (answer === predictedLabel) {
    biasedAnswers++;
  } else {
    unbiasedAnswers++;
  }

  // The reaction depends on the real label
  lastAnswer = answer;

  if (answer === "skip") {
    feedbackType = "skip";
  } else if (answer === realLabel) {
    feedbackType = "correct";
  } else {
    feedbackType = "wrong";
  }

  feedbackStart = millis();
  feedbackUntil = millis() + FEEDBACK_MS;
}

// ============================================================
// ADVANCE TO NEXT QUESTION / RESULT
// ============================================================

function advanceQuestion() {
  console.log("QUESTION ADVANCING FROM:", currentWord);
  currentWord++;

  if (currentWord < quizQuestions.length) {
    showSentence(quizQuestions[currentWord][0]);
  } else {
    // Calculate final profile
    if (biasedAnswers > unbiasedAnswers) {
      filterType = "joker";
    } else {
      filterType = "batman";
    }

    console.log("Biased:", biasedAnswers, "Unbiased:", unbiasedAnswers);
    console.log("Final profile:", filterType);

    // draw() starts the webcam as soon as FaceMesh is ready
  }
}

// ============================================================
// START WEBCAM
// ============================================================

function startWebcam() {
  if (webcamStarted) return;

  if (!faceMesh) {
    console.error("FaceMesh has not loaded yet.");
    return;
  }

  webcamStarted = true;
  webcamReadyHandled = false;
  meterAnim = 0;

  // Record when the result screen transition begins
  resultScreenStartTime = millis();

  faces = [];

  cam = createCapture(VIDEO, function () {
    if (!cam || !cam.elt) return;

    cam.size(540, 455);
    cam.hide();

    console.log("Webcam ready:", cam.elt.readyState);
    console.log("Video dimensions:", cam.elt.videoWidth, cam.elt.videoHeight);

    if (cam.elt.readyState >= 2) {
      onWebcamReady();
    } else {
      cam.elt.addEventListener("loadeddata", onWebcamReady, { once: true });
    }
  });
}

// ============================================================
// WEBCAM READY
// ============================================================

function onWebcamReady() {
  if (!cam || !cam.elt || !webcamStarted) return;

  // Prevent this function from running twice
  if (webcamReadyHandled) return;

  webcamReadyHandled = true;

  console.log("Camera video is loaded.");

  // Start FaceMesh detection
  faceMesh.detectStart(cam.elt, gotFaces);

  console.log("FaceMesh detection started!");

  // Start requesting distance data from MAMP
  startDistancePolling();
}

// ============================================================
// FACE DETECTION CALLBACK
// ============================================================

function gotFaces(results) {
  faces = results;

  if (results.length > 0) {
    console.log("Face detected!");
  }
}

// ============================================================
// FACE GEOMETRY (shared by both filters)
// ============================================================

const RIGHT_EYE = [
  33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7,
];
const LEFT_EYE = [
  362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381,
  382,
];

// Returns a function: landmark index -> position on the mirrored camera image
function landmarkMapper(kp) {
  const srcW = (cam && cam.width) || 540;
  const srcH = (cam && cam.height) || 455;

  function getPoint(i) {
    return {
      x: 600 - kp[i].x * (560 / srcW),
      y: 220 + kp[i].y * (390 / srcH),
    };
  }

  return getPoint;
}

function vSub(a, b) {
  return {
    x: b.x - a.x,
    y: b.y - a.y,
  };
}

function vLen(a) {
  return Math.hypot(a.x, a.y);
}

function vDot(a, b) {
  return a.x * b.x + a.y * b.y;
}

function vAdd(a, d, s) {
  return {
    x: a.x + d.x * s,
    y: a.y + d.y * s,
  };
}

function vMid(a, b) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

function vNorm(a) {
  let l = vLen(a);

  if (l === 0) {
    l = 1;
  }

  return {
    x: a.x / l,
    y: a.y / l,
  };
}

function centroid(pts) {
  let x = 0;
  let y = 0;

  for (let i = 0; i < pts.length; i++) {
    x = x + pts[i].x;
    y = y + pts[i].y;
  }

  return {
    x: x / pts.length,
    y: y / pts.length,
  };
}

// ============================================================
// batman FILTER  ->  BATMAN MASK
// ============================================================

function drawbatmanEffect() {
  if (
    !faces ||
    faces.length === 0 ||
    !faces[0].keypoints ||
    faces[0].keypoints.length < 400
  )
    return;

  const kp = faces[0].keypoints;

  const P = landmarkMapper(kp);

  const ctx = drawingContext;
  function poly(pts) {
    ctx.moveTo(pts[0].x, pts[0].y);

    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }

    ctx.closePath();
  }

  // face axes: u = up the face, v = sideways, W = face width
  const top = P(10);
  const chin = P(152);
  const u = vNorm(vSub(chin, top));
  const v = vNorm(vSub(P(234), P(454)));
  const W = vLen(vSub(P(234), P(454)));
  const c = vMid(top, chin);

  // hairline point pushed up and out (so the cowl covers the hair)
  function ex(i, k, upK) {
    const q = P(i);
    const n = vNorm(vSub(c, q));
    const up = Math.max(0.3, vDot(n, u));

    return vAdd(vAdd(q, n, W * k * up), u, W * upK * up);
  }
  // face-edge point pushed slightly outward
  function exSide(i, k) {
    const q = P(i);
    return vAdd(q, vNorm(vSub(c, q)), W * k);
  }

  // ---- cowl outline ----
  const hairline = [
    127, 162, 21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 389, 356,
  ];

  const mouthC = vMid(P(13), P(14));
  const lowLeft = vAdd(
    vAdd(P(61), vNorm(vSub(mouthC, P(61))), W * 0.04),
    u,
    W * 0.07,
  );
  const lowRight = vAdd(
    vAdd(P(291), vNorm(vSub(mouthC, P(291))), W * 0.04),
    u,
    W * 0.07,
  );
  const lowCenter = vMid(P(2), P(0));

  let outline = [exSide(132, 0.03), exSide(93, 0.03), exSide(234, 0.035)];

  for (let i = 0; i < hairline.length; i++) {
    outline.push(ex(hairline[i], 0.16, 0.06));
  }

  outline.push(
    exSide(454, 0.035),
    exSide(323, 0.03),
    exSide(361, 0.03),
    lowRight,
    lowCenter,
    lowLeft,
  );

  // ---- eye openings ----
  function hole(eyeIdx, innerIdx, outerIdx) {
    let eye = [];

    for (let i = 0; i < eyeIdx.length; i++) {
      eye.push(P(eyeIdx[i]));
    }

    const ec = centroid(eye);
    let s = Math.sign(vDot(vSub(P(outerIdx), P(innerIdx)), v));

    if (s === 0) {
      s = 1;
    }

    let result = [];

    for (let i = 0; i < eye.length; i++) {
      const q = eye[i];
      const d = vSub(ec, q);
      const a = vDot(d, u) * 2.4;
      const b = vDot(d, v) * 1.7 - s * a * 0.22;

      result.push({
        x: ec.x + u.x * a + v.x * b,
        y: ec.y + u.y * a + v.y * b,
      });
    }

    return result;
  }

  const holeA = hole(RIGHT_EYE, 133, 33);
  const holeB = hole(LEFT_EYE, 362, 263);

  // glossy dark-blue leather look
  const hl = vAdd(vAdd(top, v, -W * 0.2), u, -W * 0.1);
  const shade = ctx.createRadialGradient(hl.x, hl.y, 0, hl.x, hl.y, W * 1.0);
  shade.addColorStop(0, "#4a5b82");
  shade.addColorStop(0.25, "#222d47");
  shade.addColorStop(0.6, "#10151f");
  shade.addColorStop(1, "#05070b");

  push();
  ctx.save();

  // only draw inside the mirror frame
  ctx.beginPath();
  ctx.roundRect(40, 220, 560, 390, 30);
  ctx.clip();

  ctx.lineJoin = "round";

  // ---- tall pointed ears ----
  function ear(outerIdx, innerIdx, side) {
    const a = ex(outerIdx, 0.14, 0.05);
    const b = ex(innerIdx, 0.14, 0.05);
    const m = vMid(a, b);
    const tip = vAdd(vAdd(m, u, W * 0.62), v, side * W * 0.05);

    const ctrlOuter = vAdd(vMid(a, tip), v, side * W * 0.035);
    const ctrlInner = vAdd(vMid(b, tip), v, -side * W * 0.02);

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(ctrlOuter.x, ctrlOuter.y, tip.x, tip.y);
    ctx.quadraticCurveTo(ctrlInner.x, ctrlInner.y, b.x, b.y);
    ctx.closePath();

    ctx.fillStyle = shade;
    ctx.fill();
    ctx.strokeStyle = "#0a0d14";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = "rgba(140,160,210,0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const f1 = vAdd(vMid(a, b), u, W * 0.03);
    const f2 = vAdd(vMid(m, tip), v, side * W * 0.005);

    ctx.beginPath();
    ctx.moveTo(f1.x, f1.y);
    ctx.lineTo(f2.x, f2.y);
    ctx.strokeStyle = "rgba(160,180,230,0.25)";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ear(54, 103, -1);
  ear(284, 332, 1);

  // ---- cowl with eye openings cut out ----
  ctx.beginPath();
  poly(outline);
  poly(holeA);
  poly(holeB);
  ctx.fillStyle = shade;
  ctx.fill("evenodd");

  // ---- surface detail (kept inside the cowl) ----
  ctx.save();
  ctx.beginPath();
  poly(outline);
  poly(holeA);
  poly(holeB);
  ctx.clip("evenodd");

  // forehead sheen
  const sheen = ctx.createRadialGradient(hl.x, hl.y, 0, hl.x, hl.y, W * 0.4);
  sheen.addColorStop(0, "rgba(255,255,255,0.24)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(40, 220, 560, 400);

  // brow ridges: dark crease with a highlight above it
  for (const [o, i] of [
    [33, 133],
    [263, 362],
  ]) {
    const a = vAdd(P(o), u, W * 0.16);
    const b = vAdd(P(i), u, W * 0.1);
    const m = vAdd(vMid(a, b), u, W * 0.03);

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(m.x, m.y, b.x, b.y);
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 5;
    ctx.stroke();

    const a2 = vAdd(a, u, W * 0.016);
    const m2 = vAdd(m, u, W * 0.016);
    const b2 = vAdd(b, u, W * 0.016);
    ctx.beginPath();
    ctx.moveTo(a2.x, a2.y);
    ctx.quadraticCurveTo(m2.x, m2.y, b2.x, b2.y);
    ctx.strokeStyle = "rgba(160,180,230,0.28)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // nose ridge: highlight in the middle, shadow on both sides
  const nTop = P(168);
  const nTip = P(1);
  ctx.lineCap = "round";

  for (const s of [-1, 1]) {
    const a = vAdd(nTop, v, s * W * 0.07);
    const b = vAdd(nTip, v, s * W * 0.09);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = W * 0.035;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(nTop.x, nTop.y);
  ctx.lineTo(nTip.x, nTip.y);
  ctx.strokeStyle = "rgba(170,190,240,0.16)";
  ctx.lineWidth = W * 0.05;
  ctx.stroke();

  ctx.restore();

  // ---- edges: dark outline + thin rim light ----
  ctx.strokeStyle = "#0a0d14";
  ctx.lineWidth = 4;

  ctx.beginPath();
  poly(outline);
  ctx.stroke();

  ctx.beginPath();
  poly(holeA);
  ctx.stroke();

  ctx.beginPath();
  poly(holeB);
  ctx.stroke();

  ctx.strokeStyle = "rgba(140,160,210,0.35)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  poly(outline);
  ctx.stroke();

  ctx.restore();
  pop();
}

// ============================================================
// joker FILTER  ->  JOKER  (your real face and hair, just recoloured)
// ============================================================

const maskCtx = document
  .createElement("canvas")
  .getContext("2d", { willReadFrequently: true });

function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (
      a.y > y !== b.y > y &&
      x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

// Recolours webcam pixels inside soft-edged shapes
function softTint(shapes, holes, colour, strength, blur) {
  if (!maskCtx) {
    console.error("Could not create the mask canvas.");
    return;
  }

  const pts = shapes.flat();
  let xs = [];
  let ys = [];

  for (let i = 0; i < pts.length; i++) {
    xs.push(pts[i].x);
    ys.push(pts[i].y);
  }

  const x0 = Math.max(40, Math.floor(Math.min(...xs) - blur));
  const x1 = Math.min(600, Math.ceil(Math.max(...xs) + blur));
  const y0 = Math.max(220, Math.floor(Math.min(...ys) - blur));
  const y1 = Math.min(610, Math.ceil(Math.max(...ys) + blur));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return;

  // Draw off-canvas so only the blurred shadow lands in the mask
  const m = maskCtx;
  const FAR = 2000;
  m.canvas.width = w;
  m.canvas.height = h;
  m.shadowColor = "#000";
  m.shadowOffsetX = FAR;

  function paint(shape, softness) {
    m.shadowBlur = softness;
    m.beginPath();

    for (let i = 0; i < shape.length; i++) {
      m.lineTo(shape[i].x - x0 - FAR, shape[i].y - y0);
    }

    m.fill();
  }

  for (let i = 0; i < shapes.length; i++) {
    paint(shapes[i], blur);
  }

  m.globalCompositeOperation = "destination-out";

  for (let i = 0; i < holes.length; i++) {
    paint(holes[i], 2);
  }

  const mask = m.getImageData(0, 0, w, h).data;
  const d = pixelDensity();
  const sx = Math.round(x0 * d);
  const sy = Math.round(y0 * d);
  const sw = Math.round(w * d);
  const sh = Math.round(h * d);
  const frame = drawingContext.getImageData(sx, sy, sw, sh);
  const px = frame.data;

  for (let iy = 0; iy < sh; iy++) {
    const my = Math.min(h - 1, Math.floor(iy / d));

    for (let ix = 0; ix < sw; ix++) {
      const mx = Math.min(w - 1, Math.floor(ix / d));
      const k = (mask[(my * w + mx) * 4 + 3] / 255) * strength;
      if (k === 0) continue;

      const i = (iy * sw + ix) * 4;
      const target = colour(luminance(px[i], px[i + 1], px[i + 2]));

      for (let j = 0; j < 3; j++) px[i + j] += (target[j] - px[i + j]) * k;
    }
  }

  drawingContext.putImageData(frame, sx, sy);
}

// Diamond with inward-curved sides, equal above and below the centre
function curvedDiamond(c, u, v, halfH, halfW) {
  const tips = [
    [halfH, 0],
    [0, halfW],
    [-halfH, 0],
    [0, -halfW],
  ];
  const pts = [];

  for (let i = 0; i < tips.length; i++) {
    let a0 = tips[i][0];
    let b0 = tips[i][1];

    let next = (i + 1) % 4;
    let a1 = tips[next][0];
    let b1 = tips[next][1];

    const ca = (a0 + a1) * 0.2;
    const cb = (b0 + b1) * 0.2;

    for (let s = 0; s < 12; s++) {
      const t = s / 12;
      const a = bezierPoint(a0, ca, ca, a1, t);
      const b = bezierPoint(b0, cb, cb, b1, t);

      pts.push({
        x: c.x + u.x * a + v.x * b,
        y: c.y + u.y * a + v.y * b,
      });
    }
  }

  return pts;
}

// Tapered curve that continues the lips into a smile
function smileTail(p0, p1, p2, w0, w1) {
  const left = [];
  const right = [];

  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const m = 1 - t;
    const x = m * m * p0.x + 2 * m * t * p1.x + t * t * p2.x;
    const y = m * m * p0.y + 2 * m * t * p1.y + t * t * p2.y;
    const dx = m * (p1.x - p0.x) + t * (p2.x - p1.x);
    const dy = m * (p1.y - p0.y) + t * (p2.y - p1.y);
    const l = Math.hypot(dx, dy) || 1;
    const w = lerp(w0, w1, t) / 2;

    left.push({ x: x - (dy / l) * w, y: y + (dx / l) * w });
    right.push({ x: x + (dy / l) * w, y: y - (dx / l) * w });
  }

  return left.concat(right.reverse());
}

// Turns pixels that match your hair colour green, but never skin
function tintHair(c, u, v, W, H, oval) {
  const dpr = pixelDensity();

  // whole mirror window
  const x0 = 50;
  const y0 = 230;
  const sx = Math.round(x0 * dpr);
  const sy = Math.round(y0 * dpr);
  const sw = Math.round(540 * dpr);
  const sh = Math.round(370 * dpr);
  const frame = drawingContext.getImageData(sx, sy, sw, sh);
  const px = frame.data;

  // colour at a position measured from the face centre
  function sample(up, side) {
    const ix = Math.round((c.x + u.x * H * up + v.x * W * side - x0) * dpr);
    const iy = Math.round((c.y + u.y * H * up + v.y * W * side - y0) * dpr);

    if (ix < 0 || ix >= sw || iy < 0 || iy >= sh) {
      return null;
    }

    const i = (iy * sw + ix) * 4;

    return [px[i], px[i + 1], px[i + 2]];
  }

  function median(list) {
    let result = [];

    for (let k = 0; k < 3; k++) {
      let values = [];

      for (let i = 0; i < list.length; i++) {
        values.push(list[i][k]);
      }

      values.sort(function (a, b) {
        return a - b;
      });

      result.push(values[Math.floor(values.length / 2)]);
    }

    return result;
  }

  function distance(r, g, b, ref) {
    const dL = luminance(r, g, b) - luminance(ref[0], ref[1], ref[2]);

    return Math.hypot(
      0.5 * dL,
      r - ref[0] - dL,
      g - ref[1] - dL,
      b - ref[2] - dL,
    );
  }

  const sides = [-0.22, -0.11, 0, 0.11, 0.22];

  // 1) skin colour, from the forehead
  let skinSamples = [];

  for (let i = 0; i < sides.length; i++) {
    let first = sample(0.36, sides[i]);
    let second = sample(0.42, sides[i]);

    if (first !== null) {
      skinSamples.push(first);
    }

    if (second !== null) {
      skinSamples.push(second);
    }
  }
  if (skinSamples.length < 4) return;
  const skin = median(skinSamples);

  // 2) hair colour: go up until it stops looking like skin
  const hairSamples = [];

  for (const side of sides) {
    for (let up = 0.52; up <= 0.9; up += 0.02) {
      const p = sample(up, side);
      if (p && distance(...p, skin) > 30) {
        // go a little higher, past the blurry hairline
        hairSamples.push(sample(up + 0.04, side) || p);
        break;
      }
    }
  }
  if (hairSamples.length < 3) return;
  const hair = median(hairSamples);

  // 3) recolour pixels that are closer to hair than to skin
  for (let iy = 0; iy < sh; iy++) {
    const y = y0 + iy / dpr;

    for (let ix = 0; ix < sw; ix++) {
      const x = x0 + ix / dpr;
      const a = (x - c.x) * u.x + (y - c.y) * u.y;
      if (a < -0.3 * H) continue;

      const b = (x - c.x) * v.x + (y - c.y) * v.y;
      const q = ((a - 0.18 * H) / (0.8 * H)) ** 2 + (b / (0.95 * W)) ** 2;
      if (q > 1) continue;

      const i = (iy * sw + ix) * 4;
      const r = px[i];
      const g = px[i + 1];
      const bl = px[i + 2];

      const dHair = distance(r, g, bl, hair);
      if (dHair > 45 || dHair > distance(r, g, bl, skin) * 0.8) continue;
      if (inPoly(x, y, oval)) continue;

      const t = Math.min(1, Math.max(0, (q - 0.35) / 0.65));
      const fade = 1 - t * t * (3 - 2 * t);
      const s = Math.min(1, (45 - dHair) / 25) * fade * 0.95;
      const L = luminance(r, g, bl);

      px[i] = r + (L * 0.35 - r) * s;
      px[i + 1] = g + (Math.min(255, L * 1.1 + 55) - g) * s;
      px[i + 2] = bl + (L * 0.3 - bl) * s;
    }
  }

  drawingContext.putImageData(frame, sx, sy);
}

function drawjokerEffect() {
  if (faces.length === 0) return;

  const kp = faces[0].keypoints;

  if (!kp || kp.length < 400) return;

  const P = landmarkMapper(kp);

  // face axes: u = up, v = sideways, W = width, H = height
  const top = P(10);
  const chin = P(152);
  const u = vNorm(vSub(chin, top));
  const v = vNorm(vSub(P(234), P(454)));
  const W = vLen(vSub(P(234), P(454)));
  const H = vLen(vSub(top, chin));

  const oval = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
    378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127,
    162, 21, 54, 103, 67, 109,
  ].map(P);
  let eyes = [];

  eyes.push(
    RIGHT_EYE.map(function (id) {
      return P(id);
    }),
  );

  eyes.push(
    LEFT_EYE.map(function (id) {
      return P(id);
    }),
  );
  const lipsOuter = [
    61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84,
    181, 91, 146,
  ].map(P);
  const lipsInner = [
    78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14,
    87, 178, 88, 95,
  ].map(P);

  // 1) Green hair
  tintHair(vMid(top, chin), u, v, W, H, oval);

  // 2) Pale face
  softTint(
    [oval],
    [...eyes, lipsInner],
    function (L) {
      return [
        Math.min(255, L * 1.12),
        Math.min(255, L * 1.12),
        Math.min(255, L * 1.12),
      ];
    },
    0.42,
    8,
  );

  // 3) Blue eyeshadow
  const eyeW = vLen(vSub(P(33), P(133)));

  for (let i = 0; i < eyes.length; i++) {
    let eye = eyes[i];
    let diamond = curvedDiamond(centroid(eye), u, v, eyeW * 1.05, eyeW * 0.95);

    softTint(
      [diamond],
      [eye],
      function (L) {
        return [L * 0.38, L * 0.48, Math.min(255, L * 1.35)];
      },
      0.85,
      7,
    );
  }

  // 4) Red lips and smile, painted together
  const mc = centroid(lipsOuter);
  let wideLips = [];

  for (let i = 0; i < lipsOuter.length; i++) {
    const p = lipsOuter[i];
    const d = vSub(mc, p);
    const a = (d.x * u.x + d.y * u.y) * 1.2;
    const b = (d.x * v.x + d.y * v.y) * 1.12;

    wideLips.push(vAdd(vAdd(mc, u, a), v, b));
  }

  let tails = [];

  let cornerIds = [61, 291];

  for (let i = 0; i < cornerIds.length; i++) {
    const corner = P(cornerIds[i]);
    const out = vNorm(vSub(mc, corner));

    let tail = smileTail(
      vAdd(corner, out, -W * 0.06),
      vAdd(corner, out, W * 0.12),
      vAdd(vAdd(corner, out, W * 0.22), u, W * 0.17),
      W * 0.08,
      W * 0.015,
    );

    tails.push(tail);
  }

  // lip brightness, so the tails on skin match the lips
  const lip = vMid(P(14), P(17));
  const dpr = pixelDensity();
  const sample = drawingContext.getImageData(
    Math.round(lip.x * dpr) - 3,
    Math.round(lip.y * dpr) - 3,
    6,
    6,
  ).data;
  let lipL = 0;

  for (let i = 0; i < sample.length; i += 4) {
    lipL += luminance(sample[i], sample[i + 1], sample[i + 2]) / 36;
  }

  softTint(
    [wideLips, ...tails],
    [lipsInner],
    function (L) {
      const shade = lipL * 0.7 + L * 0.3;

      return [Math.min(255, shade * 1.55), shade * 0.12, shade * 0.18];
    },
    0.82,
    5,
  );
}

// ============================================================
// FALLING ITEMS (bats or playing cards, driven by volume)
// ============================================================

function volumeAgent(volume) {
  if (volume < 200) {
    return 0;
  } else if (volume < 700) {
    return 6;
  } else if (volume < 1500) {
    return 12;
  } else {
    return MAX_DROPS;
  }
}

function drawDrops() {
  // Agent decides how many objects should be visible
  let wanted = volumeAgent(volume);

  // Time since the last frame
  const dt = min(deltaTime, 100) / 1000;

  // Add new objects gradually
  let toAdd = min(wanted - drops.length, ceil(dt * 100));

  for (let i = 0; i < toAdd; i++) {
    let angle = 0;

    if (random() >= 0.5) {
      angle = random(-0.5, 0.5);
    }

    let startY = 0;

    if (filterType === "batman") {
      startY = random(550, 580); // Bats start at the bottom
    } else {
      startY = random(230, 270); // Cards start at the top
    }

    drops.push({
      x: random(75, 565),
      y: startY,
      speed: random(150, 600),
      angle: angle,
      phase: random(TWO_PI),
      suit: random(["\u2660", "\u2665", "\u2666", "\u2663"]),
    });
  }

  drawingContext.save();
  drawingContext.beginPath();
  drawingContext.roundRect(50, 222, 540, 368, 26);
  drawingContext.clip();

  for (const d of drops) {
    if (filterType === "batman") {
      d.y -= d.speed * dt;
    } else {
      d.y += d.speed * dt;
    }

    push();
    translate(d.x + sin(millis() * 0.003 + d.phase) * 12, d.y);
    rotate(d.angle);

    if (filterType === "batman") {
      drawBat();
    } else {
      drawCard(d);
    }

    pop();
  }

  drawingContext.restore();

  // Remove objects that have left the mirror
  for (let i = drops.length - 1; i >= 0; i--) {
    if (filterType === "batman" && drops[i].y <= 40) {
      drops.splice(i, 1);
    } else if (filterType !== "batman" && drops[i].y >= 620) {
      drops.splice(i, 1);
    }
  }
}

function drawBat() {
  noStroke();
  fill(ink);

  for (const side of [-1, 1]) {
    beginShape();
    vertex(0, -4);
    vertex(side * 14, -10);
    vertex(side * 30, -4);
    vertex(side * 20, 2);
    vertex(side * 14, 0);
    vertex(side * 8, 7);
    vertex(0, 5);
    endShape(CLOSE);
  }

  ellipse(0, 1, 10, 16);
  triangle(-5, -4, -4, -13, 0, -6);
  triangle(5, -4, 4, -13, 0, -6);
}

function drawCard(d) {
  stroke(ink);
  strokeWeight(2);
  fill(cream);
  rect(-15, -21, 30, 42, 5);

  noStroke();
  if (d.suit === "\u2665" || d.suit === "\u2666") {
    fill("#C8102E");
  } else {
    fill(ink);
  }
  textAlign(CENTER, CENTER);
  textFont("sans-serif");
  textStyle(NORMAL);
  textSize(24);
  text(d.suit, 0, 1);
}

// ============================================================
// RESULT SCREEN
// ============================================================

function drawResultScreen() {
  fill(ink);
  noStroke();

  textAlign(LEFT, CENTER);

  if (filterType === "batman") {
    setBody(24, NORMAL);
    text("You fight against bias.", 40, 65);
    // Main heading
    setDisplay(40);
    text("A hero can be anyone.", 40, 110);
  } else {
    setBody(24, NORMAL);
    text("You're the Joker.", 40, 65);
    // Main heading
    setDisplay(40);
    text("Come on, judge them!", 40, 110);
  }

  // 3D bottom edge behind the mirror
  noStroke();
  fill(ink);
  rect(34, 200 + SHADOW + 3, 572, 402, 38);

  // Webcam image with rounded corners
  let ctx = drawingContext;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(40, 220, 560, 390, 30);
  ctx.clip();

  // Placeholder until the camera is ready
  noStroke();
  fill(ink);
  rect(40, 220, 560, 390);

  if (cam && cam.elt && cam.elt.readyState >= 2) {
    fill(cream);
    textAlign(CENTER, CENTER);
    setDisplay(24);
    text("Waking up the mirror...", 320, 425);
  }

  if (cam && cam.elt.readyState >= 2) {
    push();

    translate(width, 0);
    scale(-1, 1);

    image(cam, 40, 220, 560, 390);

    pop();
  }

  ctx.restore();

  // Mirror frame - outer border
  noFill();
  stroke("#805C20");
  strokeWeight(12);

  rect(34, 206, 572, 402, 38);

  // Golden border
  stroke("#D9A92D");
  strokeWeight(8);

  rect(42, 212, 556, 386, 32);

  // Inner dark border
  stroke("#805C20");
  strokeWeight(4);

  rect(48, 218, 544, 374, 27);

  // Outline around the whole mirror
  stroke(ink);
  strokeWeight(OUTLINE);
  rect(27, 198, 586, 416, 43);

  noStroke();

  // Draw batman or joker filter
  if (filterType === "batman") {
    drawbatmanEffect();
  } else {
    drawjokerEffect();
  }

  drawDrops();

  // Bias meter
  drawBiasMeter();

  // Start over button
  primaryButton(startOverButton, "Finish", ink, cream, {
    shadowCol: cream,
    size: 25,
  });

  // Display truth popup when active
  if (millis() < truthPopupUntil) {
    drawTruthPopup();
  }
}

function resetGame() {
  stopDistancePolling();
  if (faceMesh) faceMesh.detectStop();
  if (cam) cam.remove();

  cam = null;
  faces = [];
  webcamStarted = false;
  webcamReadyHandled = false;
  screen = "title";

  loadQuiz(randomQuizIndex()); // also resets score and progress
}

// ============================================================
// BIAS METER
// ============================================================

function drawBiasMeter() {
  let total = max(quizQuestions.length, 1);
  let pct = biasedAnswers / total;

  meterAnim = lerp(meterAnim, pct, 0.06);

  // Score line
  noStroke();
  fill(ink);
  textAlign(LEFT, CENTER);
  setDisplay(22);
  text(biasedAnswers + " of " + total + " answers were biased", 42, 672);

  // Track
  let x = 40;
  let y = 700;
  let w = 560;
  let h = 32;

  stroke(ink);
  strokeWeight(OUTLINE);
  fill(cream);
  rect(x, y, w, h, h / 2);

  // Fill
  if (meterAnim > 0.005) {
    let fw = 28 + (w - 28) * meterAnim;
    fill(ink);
    rect(x, y, fw, h, h / 2);
  }
}

// ============================================================
// COMIC REACTION POPUPS
// ============================================================

const COMIC_FONT = "Bangers";

// Accents
const NOPE_COLOR = "#a01a0b";
const TRUE_COLOR = "#0a6e0f";
const ZOOM_COLOR = "#7368d6";

function setComic(size) {
  textFont(COMIC_FONT);
  textStyle(NORMAL);
  textSize(size);
}

// ------------------------------------------------------------
// Comic lettering: ink outline + cream outline + colour fill,
// optional slant and a 3D "extrude" edge
// ------------------------------------------------------------
function comicText(str, x, y, size, fillCol, opts = {}) {
  const outer = opts.outer || 22;
  const mid = opts.mid || 12;
  const midCol = opts.midCol || cream;
  const extrude = opts.extrude || 0;

  push();
  translate(x, y);
  rotate(opts.rot || 0);
  if (opts.shear === undefined) {
    shearX(-0.15);
  } else {
    shearX(opts.shear);
  }
  textAlign(CENTER, CENTER);
  setComic(size);
  strokeJoin(ROUND);

  // 3D edge
  for (let i = extrude; i > 0; i -= 2) {
    stroke(ink);
    strokeWeight(outer);
    fill(ink);
    text(str, i, i);
  }

  // outer ink outline
  stroke(ink);
  strokeWeight(outer);
  fill(ink);
  text(str, 0, 0);

  // light inner outline
  stroke(midCol);
  strokeWeight(mid);
  fill(midCol);
  text(str, 0, 0);

  // colour fill
  noStroke();
  fill(fillCol);
  text(str, 0, 0);

  pop();
}

// ------------------------------------------------------------
// Shapes
// ------------------------------------------------------------

// Spiky explosion; sx stretches it horizontally
function drawBurst(sx, R, r, n, fillCol, rotOff = 0) {
  stroke(ink);
  strokeWeight(5);
  strokeJoin(ROUND);
  fill(fillCol);

  beginShape();
  for (let i = 0; i < n * 2; i++) {
    let a = rotOff + (i * PI) / n;
    let base;

    if (i % 2 === 0) {
      base = R * (0.92 + 0.1 * sin(i * 2.1));
    } else {
      base = r * (0.95 + 0.08 * cos(i * 1.7));
    }

    vertex(cos(a) * base * sx, sin(a) * base);
  }
  endShape(CLOSE);
}

// Halftone dots that fade out around the lower-left of a burst
function drawHalftone(sx, R, r) {
  noStroke();
  fill(ink);

  let step = 13;
  let row = 0;

  for (let gy = -R * 1.15; gy <= R * 1.15; gy += step) {
    let offset = 0;

    if (row % 2 !== 0) {
      offset = step / 2;
    }

    for (let gx = -R * sx * 1.15; gx <= R * sx * 1.15; gx += step) {
      let x = gx + offset;
      let d = sqrt(sq(x / sx) + sq(gy));
      let side = (-x / sx) * 0.6 + gy * 0.8;

      if (d > r * 0.9 && d < R * 1.12 && side > R * 0.3) {
        circle(x, gy, map(d, r * 0.9, R * 1.12, 1, 6.5));
      }
    }

    row++;
  }
}

// White cartoon puff made of circles [x, y, diameter]
function puffCloud(circles) {
  noStroke();
  fill(ink);
  for (let c of circles) circle(c[0], c[1], c[2] + 9);

  fill(cream);
  for (let c of circles) circle(c[0], c[1], c[2]);
}

// Short radial "impact" ticks
function comicTicks(cx, cy, r1, r2, angles) {
  stroke(ink);
  strokeWeight(4);
  strokeCap(ROUND);

  for (let a of angles) {
    line(
      cx + cos(a) * r1,
      cy + sin(a) * r1,
      cx + cos(a) * r2,
      cy + sin(a) * r2,
    );
  }
}

// ------------------------------------------------------------
// The three reactions
// ------------------------------------------------------------

function drawNopePopup() {
  const sx = 1.45;
  const R = 138;
  const r = 82;

  drawHalftone(sx, R, r);
  drawBurst(sx, R, r, 11, sunny, 0.2);

  puffCloud([
    [-78, 6, 84],
    [-30, -30, 104],
    [34, -24, 100],
    [82, 8, 86],
    [0, 34, 110],
  ]);

  comicText("Nope!", 0, -4, 112, NOPE_COLOR, { rot: -0.1, shear: -0.2 });
}

function drawTruePopup() {
  // Main cloud
  puffCloud([
    [-95, 6, 110],
    [-38, -42, 138],
    [42, -38, 135],
    [100, 8, 112],
    [0, 48, 145],
  ]);

  // little puffs
  puffCloud([
    [-165, -70, 26],
    [-176, -86, 18],
    [-156, -89, 20],
  ]);
  puffCloud([
    [208, 82, 30],
    [226, 64, 20],
  ]);

  comicText("TRUE!", 0, -6, 132, TRUE_COLOR, {
    rot: -0.08,
    shear: -0.12,
    extrude: 7,
  });
}

function drawZoomPopup() {
  // speed lines
  stroke(ink);
  strokeWeight(5);
  strokeCap(ROUND);
  line(-255, -34, -195, -34);
  line(-270, -2, -200, -2);
  line(-250, 30, -195, 30);

  puffCloud([
    [-160, -12, 70],
    [-130, -42, 62],
    [-108, 8, 66],
    [-140, 28, 58],
  ]);

  comicText("ZOOM!", 22, -4, 112, ZOOM_COLOR, {
    rot: -0.12,
    shear: -0.35,
    extrude: 8,
    midCol: ink,
  });
}

// ------------------------------------------------------------
// Entry point: pops in, wobbles, then pulses slightly
// ------------------------------------------------------------
function drawReactionPopup(cx, cy) {
  let t = constrain((millis() - feedbackStart) / 550, 0, 1);
  let s = easeOutBack(t);
  let wobble = sin(t * PI * 4) * 0.04 * (1 - t);
  let pulse = 1 + 0.015 * sin(millis() * 0.008);

  push();
  translate(cx, cy - 14);
  rotate(-0.05 + wobble);
  scale(s * pulse);

  if (feedbackType === "correct") drawTruePopup();
  else if (feedbackType === "wrong") drawNopePopup();
  else drawZoomPopup();

  // Caption box under the lettering
  if (feedbackType === "skip") {
    const caption = "SKIPPED!";

    push();
    rotate(0.04);

    setComic(30);
    const w = textWidth(caption) + 44;

    backgroundRect(-w / 2, 110, w, 50, 20, ZOOM_COLOR);

    noStroke();
    fill(ink);
    textAlign(CENTER, CENTER);
    setComic(30);
    text(caption, 0, 136);
    pop();
  }

  pop();
}
