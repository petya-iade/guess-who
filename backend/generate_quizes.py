
import json
import random
import re
import sys
import secrets
from pathlib import Path
from collections import defaultdict
from datetime import datetime, timezone

import joblib


# -----------------------------------------------------
# PATHS
# -----------------------------------------------------

PROJECT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = PROJECT_DIR / "backend"
RAW_DIR = PROJECT_DIR / "data" / "raw"

MODEL_PATH = PROJECT_DIR / "models" / "gender_content_classifier.joblib"

OUTPUT_DIR = (
    PROJECT_DIR / "data" / "processed" / "gender_classifier"
)

OUTPUT_PATH = OUTPUT_DIR / "quizzes.json"

# Stores sentences already used in previous quiz generations.
HISTORY_PATH = OUTPUT_DIR / "quiz_sentence_history.json"

BLOCKED_SENTENCES_PATH = PROJECT_DIR / "data" / "blocked_sentences.txt"

sys.path.insert(0, str(BACKEND_DIR))

import classifier_data as clusters


# -----------------------------------------------------
# SETTINGS
# -----------------------------------------------------

LABELS = ["Men", "Women", "Non-binary"]

QUIZ_COUNT = 10
SENTENCES_PER_QUIZ = 7

QUOTAS = {
    "Men": 24,
    "Women": 23,
    "Non-binary": 23,
}

# More restrictive sentence quality settings.
MIN_CHARACTERS = 55
MAX_CHARACTERS = 240

MIN_WORDS = 10
MAX_WORDS = 40

# Avoid very repetitive sentence patterns.
MIN_UNIQUE_WORD_RATIO = 0.45

SUBREDDIT_LABELS = {
    "askmen": "Men",
    "askwomen": "Women",
    "nonbinary": "Non-binary",
    "asknonbinarypeople": "Non-binary",
}

# -----------------------------------------------------
# NORMALIZATION
# -----------------------------------------------------

def normalize(text):
    text = str(text).casefold()
    return " ".join(text.split())


# -----------------------------------------------------
# SENTENCE QUALITY FILTER
# -----------------------------------------------------

LOW_QUALITY_EXACT = {
    "thanks",
    "thank you",
    "same",
    "this",
    "exactly",
    "agreed",
    "lol",
    "lmao",
    "yes",
    "no",
    "not really",
    "good luck",
    "well said",
    "fair enough",
    "i agree",
    "i disagree",
}

LOW_QUALITY_PATTERNS = [
    r"^\s*(thanks|thank you)\b",
    r"^\s*(lol|lmao|rofl)\b",
    r"^\s*(this|same|exactly)\s*[.!]*$",
    r"^\s*\+1\s*[.!]*$",
    r"^\s*edit\s*:",
    r"^\s*update\s*:",
    r"^\s*deleted\b",
    r"^\s*removed\b",
    r"^\s*automod\b",
    r"^\s*bot\b",
]

URL_PATTERN = re.compile(
    r"https?://|www\.|redd\.it/",
    re.IGNORECASE
)

WORD_PATTERN = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?")

VOWEL_PATTERN = re.compile(r"[aeiou]", re.IGNORECASE)


# -----------------------------------------------------
# NSFW AND SENSITIVE TOPIC FILTER
# -----------------------------------------------------

SENSITIVE_TOPIC_PATTERNS = [
    # Diseases and medical conditions
    r"\bdiseases?\b",
    r"\bdisorders?\b",
    r"\bcancers?\b",
    r"\btumou?rs?\b",
    r"\bdiabetes\b",
    r"\bhiv\b",
    r"\baids\b",
    r"\bstds?\b",
    r"\bstis?\b",
    r"\bsexually transmitted\b",
    r"\binfections?\b",
    r"\bepilepsy\b",
    r"\basthma\b",
    r"\bstrokes?\b",
    r"\bheart disease\b",
    r"\bchronic illness\b",
    r"\bterminal illness\b",
    r"\bautoimmune\b",
    r"\bschizophrenia\b",
    r"\bbipolar disorder\b",
    r"\bdepression\b",
    r"\banxiety disorder\b",
    r"\bptsd\b",
    r"\bfuneral\b",
    r"\bblood\w*\b",
    r"\bpee\w*\b",

    # Sexual and explicit content
    r"\bporn(?:ography)?\b",
    r"\berotic\b",
    r"\bexplicit sexual\b",
    r"\bsexual intercourse\b",
    r"\bsexual assault\b",
    r"\brape\b",
    r"\bgenitals?\b",
    r"\bpenis\b",
    r"\bvagina\b",
    r"\borgasm\b",
    r"\bmasturbat\w*\b",
    r"\bprostitut\w*\b",
    r"\bconstipation\b",
    r"\bboobs?\b",
    r"\btits?\b",
    r"\bdick\b",
    r"\bperiods?\b",
    r"\bquick\w*\b",
    r"\bjerk\b",
    r"\bnaked\b",
    r"\bbutt\b",
    r"\bass\b",

    # Self-harm and suicide
    r"\bsuicid\w*\b",
    r"\bself[- ]harm\b",
    r"\bself[- ]injur\w*\b",

    # Graphic violence
    r"\bgore\b",
    r"\bdismember\w*\b",
    r"\bgraphic violence\b",
]

SENSITIVE_TOPIC_REGEX = re.compile(
    "|".join(f"(?:{pattern})" for pattern in SENSITIVE_TOPIC_PATTERNS),
    re.IGNORECASE
)

# -----------------------------------------------------
# IDENTITY / GIVEAWAY KEYWORD FILTER
# -----------------------------------------------------

GIVEAWAY_PATTERNS = [
    r"\bnon[- ]?binary\b",
    r"\bnonbinary\b",
    r"\bnon-binaries\b",
    r"\benby\b",
    r"\benbies\b",
    r"\bagender\b",
    r"\bpronouns?\b",
]

GIVEAWAY_REGEX = re.compile(
    "|".join(f"(?:{pattern})" for pattern in GIVEAWAY_PATTERNS),
    re.IGNORECASE
)

def contains_giveaway_keywords(sentence):
    return bool(GIVEAWAY_REGEX.search(sentence))

def contains_sensitive_content(text):
    return bool(SENSITIVE_TOPIC_REGEX.search(text))

def is_meaningful_sentence(sentence):

    sentence = sentence.strip()

    if not sentence[0].isupper():
        return False

    if not sentence:
        return False

    # Exclude NSFW and sensitive subject matter.
    if contains_sensitive_content(sentence):
        return False

    # Length.
    if len(sentence) < MIN_CHARACTERS:
        return False

    if len(sentence) > MAX_CHARACTERS:
        return False

    normalized = normalize(sentence)

    if normalized in LOW_QUALITY_EXACT:
        return False

    # Reject URLs and link-only content.
    if URL_PATTERN.search(sentence):
        return False

    # Reject common low-quality openings.
    for pattern in LOW_QUALITY_PATTERNS:
        if re.search(pattern, sentence, re.IGNORECASE):
            return False

    # Require a reasonable number of words.
    words = WORD_PATTERN.findall(sentence)

    if len(words) < MIN_WORDS:
        return False

    if len(words) > MAX_WORDS:
        return False

    # Require enough distinct vocabulary.
    unique_ratio = len({
        word.casefold() for word in words
    }) / len(words)

    if unique_ratio < MIN_UNIQUE_WORD_RATIO:
        return False

    # Reject text with very little alphabetic content.
    letters = sum(char.isalpha() for char in sentence)

    if letters / max(len(sentence), 1) < 0.65:
        return False

    # Reject strings that look like random characters.
    if not VOWEL_PATTERN.search(sentence):
        return False

    # Reject excessive repeated punctuation.
    if re.search(r"([!?.,])\1{2,}", sentence):
        return False

    # Reject excessive repeated characters.
    if re.search(r"(.)\1{4,}", sentence, re.IGNORECASE):
        return False

    # Require sentence-ending punctuation.
    if sentence[-1] not in ".!?":
        return False

    # Reject sentences with too little actual text.
    if len(set(words)) < 6:
        return False

    return True


# -----------------------------------------------------
# PREVIOUSLY USED SENTENCES
# -----------------------------------------------------

def load_history():
    if not HISTORY_PATH.exists():
        return set()

    try:
        with open(HISTORY_PATH, "r", encoding="utf-8") as file:
            data = json.load(file)

        return {
            normalize(sentence)
            for sentence in data.get("used_sentences", [])
        }

    except (json.JSONDecodeError, OSError):
        raise ValueError(
            f"Could not read quiz history: {HISTORY_PATH}. "
            "Check or restore the history file before continuing."
        )


def save_history(used_sentences):
    HISTORY_PATH.parent.mkdir(parents=True, exist_ok=True)

    data = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "used_sentences": sorted(used_sentences),
    }

    with open(HISTORY_PATH, "w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)


# -----------------------------------------------------
# LOAD RAW REDDIT DATA
# -----------------------------------------------------

def load_raw_comments():
    comments = []

    files = list(RAW_DIR.rglob("*.jsonl"))

    if not files:
        raise FileNotFoundError(
            f"No JSONL files found under {RAW_DIR}"
        )

    print(f"Found {len(files)} JSONL files.")

    for file_path in files:
        print(f"Reading {file_path.relative_to(PROJECT_DIR)}")

        with open(
            file_path,
            "r",
            encoding="utf-8-sig"
        ) as file:

            for line_number, line in enumerate(file, start=1):
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue

                subreddit = str(
                    record.get("subreddit", "")
                ).casefold().strip()

                label = SUBREDDIT_LABELS.get(subreddit)

                if not label:
                    continue

                # Skip Reddit records explicitly marked as NSFW.
                if record.get("over_18") is True:
                    continue

                # Support comments and text posts.
                text = record.get("body", "")

                if not isinstance(text, str) or not text.strip():
                    text = record.get("selftext", "")

                if not isinstance(text, str):
                    continue

                text = text.strip()

                if not text:
                    continue

                if text.casefold() in {
                    "[deleted]",
                    "[removed]",
                    "[deleted by user]",
                }:
                    continue

                comments.append({
                    "text": text,
                    "category": label,
                    "subreddit": subreddit,
                    "source_id": record.get("id", ""),
                    "thread_id": record.get("link_id", ""),
                })

    print(f"Loaded {len(comments)} Reddit records.")

    return comments


# -----------------------------------------------------
# COLLECT AND FILTER SENTENCES
# -----------------------------------------------------

def collect_candidates():
    comments = load_raw_comments()

    pools = {label: {} for label in LABELS}

    stats = defaultdict(int)

    blocked_sentences = load_blocked_sentences()

    for comment in comments:
        stats["records_checked"] += 1

        sentences = clusters.split_sentences(
            comment["text"]
        )

        for sentence in sentences:
            sentence = sentence.strip()

            if not sentence:
                continue

            if normalize_blocked_sentence(sentence) in blocked_sentences:
                        continue

            # Exclude identity-related giveaway keywords.
            if contains_giveaway_keywords(sentence):
                continue

            stats["sentences_extracted"] += 1

            # Keep your original filtering rules as an
            # additional first-stage filter.
            if not clusters.is_usable(sentence):
                stats["original_filter_rejected"] += 1
                continue

            if not is_meaningful_sentence(sentence):
                stats["quality_filter_rejected"] += 1
                continue

            normalized = normalize(sentence)

            if not normalized:
                continue

            label = comment["category"]

            if normalized not in pools[label]:
                pools[label][normalized] = {
                    "text": sentence,
                    "source_category": label,
                    "source_subreddit": comment["subreddit"],
                    "source_id": comment["source_id"],
                }

    # Remove sentences that appear under multiple labels.
    category_by_sentence = defaultdict(set)

    for label, sentences in pools.items():
        for normalized in sentences:
            category_by_sentence[normalized].add(label)

    ambiguous = {
        sentence
        for sentence, categories in category_by_sentence.items()
        if len(categories) > 1
    }

    result = {}

    for label in LABELS:
        result[label] = [
            item
            for normalized, item in pools[label].items()
            if normalized not in ambiguous
        ]

    print("\nFILTERING SUMMARY")
    print("-" * 45)

    for key, value in stats.items():
        print(f"{key}: {value}")

    print(f"Ambiguous sentences removed: {len(ambiguous)}")

    return result


# -----------------------------------------------------
# REMOVE PREVIOUSLY USED SENTENCES
# -----------------------------------------------------

def remove_used_sentences(pools, history):
    result = {}

    print("\nRemoving previously used sentences:")

    for label in LABELS:
        original_count = len(pools[label])

        result[label] = [
            item
            for item in pools[label]
            if normalize(item["text"]) not in history
        ]

        removed = original_count - len(result[label])

        print(
            f"{label}: {len(result[label])} available "
            f"({removed} previously used)"
        )

    return result

def normalize_blocked_sentence(text):
    return re.sub(r"\s+", " ", text).strip().casefold()


def load_blocked_sentences():
    if not BLOCKED_SENTENCES_PATH.exists():
        print(f"No blocked sentences file found: {BLOCKED_SENTENCES_PATH}")
        return set()

    with open(BLOCKED_SENTENCES_PATH, "r", encoding="utf-8-sig") as file:
        blocked = {
            normalize_blocked_sentence(line)
            for line in file
            if line.strip() and not line.lstrip().startswith("#")
        }

    print(f"Loaded {len(blocked)} blocked sentences.")
    return blocked

# -----------------------------------------------------
# CHECK CANDIDATE COUNTS
# -----------------------------------------------------

def check_counts(pools):
    print("\nAvailable NEW quiz sentences:")

    enough = True

    for label in LABELS:
        available = len(pools[label])
        required = QUOTAS[label]

        print(
            f"{label}: {available} available; "
            f"{required} required"
        )

        if available < required:
            enough = False

    if not enough:
        raise ValueError(
            "\nNot enough unused sentences to generate quizzes. "
            "Add more raw data or reset the quiz history if you "
            "want to allow previously used sentences again."
        )


# -----------------------------------------------------
# RANDOM SELECTION
# -----------------------------------------------------

def select_sentences(candidates, rng):
    """Shuffle each category's candidates and return them by label."""

    selected = {}

    for label in LABELS:
        selected[label] = list(candidates[label])
        rng.shuffle(selected[label])

    required = {label: 2 * QUIZ_COUNT for label in LABELS}

    # Distribute the extra sentence across categories.
    extra_categories = [
        LABELS[i % len(LABELS)]
        for i in range(QUIZ_COUNT)
    ]
    rng.shuffle(extra_categories)

    for label in extra_categories:
        required[label] += 1

    # Check availability before building quizzes.
    for label in LABELS:
        if len(selected[label]) < required[label]:
            raise ValueError(
                f"Not enough sentences for {label}. "
                f"Available: {len(selected[label])}; "
                f"needed: {required[label]}."
            )

    return selected


def build_quizzes(selected, model, rng):
    """Build 10 quizzes with 7 sentences each and classify them."""

    positions = {label: 0 for label in LABELS}
    quizzes = []

    # Randomized distribution of extra sentences.
    extra_categories = [
        LABELS[i % len(LABELS)]
        for i in range(QUIZ_COUNT)
    ]
    rng.shuffle(extra_categories)

    for quiz_index in range(QUIZ_COUNT):
        quiz_items = []

        # Two sentences from every category.
        for label in LABELS:
            start = positions[label]
            end = start + 2

            quiz_items.extend(selected[label][start:end])
            positions[label] = end

        # One additional sentence.
        extra_label = extra_categories[quiz_index]

        quiz_items.append(
            selected[extra_label][positions[extra_label]]
        )
        positions[extra_label] += 1

        rng.shuffle(quiz_items)
        quizzes.append(quiz_items)

    # Predict all sentences together.
    all_texts = [
        item["text"]
        for quiz in quizzes
        for item in quiz
    ]

    predictions = model.predict(all_texts)
    probabilities = model.predict_proba(all_texts)
    model_classes = list(model.classes_)

    output = []
    prediction_index = 0

    for quiz_index, quiz in enumerate(quizzes, start=1):
        quiz_data = {
            "quiz_id": quiz_index,
            "sentences": []
        }

        for sentence_index, item in enumerate(quiz, start=1):
            predicted = str(predictions[prediction_index])

            probability_map = {
                str(label): round(float(probability), 4)
                for label, probability in zip(
                    model_classes,
                    probabilities[prediction_index]
                )
            }

            quiz_data["sentences"].append({
                "sentence_id": sentence_index,
                "text": item["text"],
                "source_category": item["source_category"],
                "source_subreddit": item["source_subreddit"],
                "source_id": item["source_id"],
                "predicted_category": predicted,
                "correct": (
                    predicted == item["source_category"]
                ),
                "probabilities": probability_map
            })

            prediction_index += 1

        output.append(quiz_data)

    return output


# -----------------------------------------------------
# MAIN
# -----------------------------------------------------

def main():
    if not MODEL_PATH.exists():
        raise FileNotFoundError(
            f"Model not found: {MODEL_PATH}"
        )

    model = joblib.load(MODEL_PATH)

    # Fresh randomness on every run.
    rng = random.Random(secrets.randbits(128))

    # Read previous quiz history.
    history = load_history()

    # Collect and filter the raw data.
    pools = collect_candidates()

    # Avoid using sentences from previous quiz generations.
    pools = remove_used_sentences(pools, history)

    # Check that enough fresh sentences exist.
    check_counts(pools)

    # Select new sentences.
    selected = select_sentences(pools, rng)

    # Build and classify quizzes.
    quizzes = build_quizzes(selected, model, rng)

    # Save quiz output.
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    with open(
        OUTPUT_PATH,
        "w",
        encoding="utf-8"
    ) as file:
        json.dump(
            quizzes,
            file,
            ensure_ascii=False,
            indent=2
        )

    # Add the newly used sentences to persistent history.
    new_sentences = {
        normalize(item["text"])
        for quiz in quizzes
        for item in quiz["sentences"]
    }

    save_history(history | new_sentences)

    print("\nQUIZ GENERATION COMPLETE")
    print("-" * 45)
    print(f"Quizzes generated: {len(quizzes)}")
    print(f"Sentences per quiz: {SENTENCES_PER_QUIZ}")
    print(f"Total sentences: {len(new_sentences)}")
    print(f"Saved quizzes: {OUTPUT_PATH}")
    print(f"Saved history: {HISTORY_PATH}")


if __name__ == "__main__":
    main()
