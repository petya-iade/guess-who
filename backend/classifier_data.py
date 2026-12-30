
import glob
import hashlib
import html
import os
import re
import json


# --------------------------------------------------
# SETTINGS
# --------------------------------------------------

DATA_FOLDER = os.path.join("data", "raw")
BLOCKLIST_FILE = os.path.join("data", "blocked_sentences.txt")

MIN_LENGTH = 40
MAX_LENGTH = 100
MIN_WORDS = 7

SUBREDDIT_LABELS = {
    "askmen": "Men",
    "askwomen": "Women",
    "nonbinary": "Non-binary",
    "asknonbinarypeople": "Non-binary",
    "nonbinarytalk": "Non-binary",
    "genderfluid": "Non-binary",
}


# --------------------------------------------------
# FILTERS
# --------------------------------------------------

FORUM = re.compile(
    r"\b(reddit|subreddit|thread|post|comment|upvote|downvote|"
    r"karma|moderator|automoderator|OP|original poster)\b",
    re.IGNORECASE,
)

NSFW = re.compile(
    r"\b(fuck|fucking|shit|bitch|asshole|dick|cock|pussy|"
    r"porn|sex|sexual|nude|nudes|orgasm|masturbat\w*|"
    r"rape|rapist|molest\w*|drug\w*|weed|cocaine|heroin)\b",
    re.IGNORECASE,
)

INTIMATE = re.compile(
    r"\b(breast\w*|boob\w*|penis|vagina|genital\w*|"
    r"erection\w*|ejaculat\w*|intercourse)\b",
    re.IGNORECASE,
)

NEEDS_CONTEXT = re.compile(
    r"\b(he|him|his|she|her|hers|they|them|their|theirs|"
    r"you|your|yours|this|that|these|those|it|its)\b",
    re.IGNORECASE,
)

BAD_OPENING = re.compile(
    r"^(and|but|so|because|although|however|also|then|"
    r"which|who|when|where|while)\b",
    re.IGNORECASE,
)

SLOPPY = re.compile(
    r"(https?://|www\.|u/|r/|@\w+|"
    r"\[deleted\]|\[removed\])",
    re.IGNORECASE,
)

FULL_SENTENCE = re.compile(r"[.!?]$")


# --------------------------------------------------
# SENTENCE PROCESSING
# --------------------------------------------------

def split_sentences(text):
    if not text:
        return []

    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()

    sentences = re.split(r"(?<=[.!?])\s+", text)

    return [
        sentence.strip()
        for sentence in sentences
        if sentence.strip()
    ]


def is_usable(sentence):
    sentence = sentence.strip()

    if len(sentence) < MIN_LENGTH:
        return False

    if len(sentence) > MAX_LENGTH:
        return False

    if len(sentence.split()) < MIN_WORDS:
        return False

    if not FULL_SENTENCE.search(sentence):
        return False

    if FORUM.search(sentence):
        return False

    if NSFW.search(sentence):
        return False

    if INTIMATE.search(sentence):
        return False

    if NEEDS_CONTEXT.search(sentence):
        return False

    if BAD_OPENING.search(sentence):
        return False

    if SLOPPY.search(sentence):
        return False

    return True


# --------------------------------------------------
# QUIZ HOLDOUT
# --------------------------------------------------

def is_quiz_sentence(sentence):
    return hashlib.sha256(
        sentence.lower().encode("utf-8")
    ).digest()[0] % 5 == 0


# --------------------------------------------------
# REDDIT DATA HELPERS
# --------------------------------------------------

def _get_author_id(record):
    author = record.get("author")

    if isinstance(author, dict):
        author = author.get("name") or author.get("id")

    if not author or author in ("[deleted]", "AutoModerator"):
        return None

    return str(author).lower()


def _get_subreddit(record):
    subreddit = record.get("subreddit")

    if isinstance(subreddit, dict):
        subreddit = subreddit.get("name")

    if not subreddit:
        return None

    subreddit = str(subreddit).lower().replace("r/", "")

    return SUBREDDIT_LABELS.get(subreddit)


def _get_text_fields(record):
    fields = []

    for key in ("body", "selftext", "title", "text"):
        value = record.get(key)

        if isinstance(value, str) and value.strip():
            fields.append(value)

    return fields


# --------------------------------------------------
# BLOCKLIST
# --------------------------------------------------

def load_blocklist():
    blocked = set()

    if not os.path.exists(BLOCKLIST_FILE):
        return blocked

    with open(
        BLOCKLIST_FILE,
        "r",
        encoding="utf-8"
    ) as file:
        for line in file:
            sentence = line.strip().lower()

            if sentence:
                blocked.add(sentence)

    return blocked


# --------------------------------------------------
# COLLECT CLASSIFIER SENTENCES
# --------------------------------------------------

def collect_sentences():

    label_pools = {
        "Men": [],
        "Women": [],
        "Non-binary": [],
    }

    blocked = load_blocklist()
    sentence_labels = {}

    files = glob.glob(
        os.path.join(DATA_FOLDER, "**", "*.jsonl"),
        recursive=True
    )

    for filepath in files:
        with open(
            filepath,
            "r",
            encoding="utf-8"
        ) as file:

            for line in file:
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue

                author_id = _get_author_id(record)

                if not author_id:
                    continue

                label = _get_subreddit(record)

                if not label:
                    continue

                for text in _get_text_fields(record):
                    for sentence in split_sentences(text):

                        sentence = sentence.strip()
                        normalized = sentence.lower()

                        if normalized in blocked:
                            continue

                        if not is_usable(sentence):
                            continue

                        if is_quiz_sentence(sentence):
                            continue

                        if normalized not in sentence_labels:
                            sentence_labels[normalized] = {
                                "sentence": sentence,
                                "labels": set(),
                                "authors": set(),
                            }

                        sentence_labels[normalized]["labels"].add(label)
                        sentence_labels[normalized]["authors"].add(author_id)

    # Keep only sentences that belong to exactly one class.
    for item in sentence_labels.values():

        if len(item["labels"]) != 1:
            continue

        label = next(iter(item["labels"]))

        # Preserve every author associated with the sentence.
        for author_id in item["authors"]:
            label_pools[label].append(
                (item["sentence"], author_id)
            )

    return label_pools
