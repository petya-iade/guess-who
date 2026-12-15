import glob
import hashlib
import html
import json
import os
import random
import re

import joblib
from transformers import pipeline

# ============================================================
# SETTINGS
# ============================================================

DATA_FOLDER = os.path.join("data", "raw")
JSON_FOLDER = os.path.join("data", "processed")
CLASSIFIER_PATH = os.path.join("backend", "models", "gender_stereotype_model.pkl")
PREDICTIONS_OUTPUT = os.path.join(JSON_FOLDER, "predictions.json")

NUMBER_OF_QUIZZES = 5
QUESTIONS_PER_QUIZ = 7
MIN_LENGTH = 40  # characters; short ones often make no sense alone
MAX_LENGTH = 100
MIN_WORDS = 7
MAX_LINES_PER_FILE = 300_000
# Optional: one sentence per line that you never want to see again.
BLOCKLIST_FILE = os.path.join("data", "blocked_sentences.txt")

SUBREDDIT_LABELS = {
    "askmen": "Men",
    "askwomen": "Women",
    "nonbinary": "Non-binary",
    "asknonbinarypeople": "Non-binary",
}


def word_pattern(words):
    """Match any of the words (regex allowed) as a whole word."""
    return re.compile(r"\b(?:" + "|".join(words.split()) + r")\b", re.IGNORECASE)


# About Reddit or the forum itself
FORUM = word_pattern(r"""
reddit\w* redditors? subreddits? subs? forums? posts? posted posting reposts?
comments? commented threads? mods? moderators? modmail automod\w* bots? rules?
op upvot\w* downvot\w* karma flairs? askmen askwomen\w* edit edited deleted
removed links? faq dms? pms? community megathread english
""")

# Sexual, crude or distressing
NSFW = word_pattern(r"""
\w*fuck\w* \w*shit\w* ass asses asshole\w* arse\w* bitch\w* whores? sluts?
dick\w* cocks? puss(?:y|ies) penis\w* vagina\w* boobs? boob(?:y|ies) breasts?
butt\w* nipples? porn\w* sex sexes sexual\w* sexy orgasm\w* masturbat\w* cum\w*
nudes? naked horny boners? erections? condoms? oral anal kinks? piss\w* pee
farts? crap damn hell wtf rape\w* raping rapists? molest\w*
abus\w* assault\w* drugs? weed cocaine boxers? snot wipe arousal bladder sexless
horniness shedding padded cheeks? sniff
""")

# Body and intimacy
INTIMATE = word_pattern(r"""
libido concei\w* bras? underwear panties foreskin circum\w* virgin\w* finish
touch\w* bed bedroom
""")

# Words that would give the answer away
GIVEAWAY = word_pattern(r"""
man men woman women guys? girls? gals? ladies lady dudes? bros? boys?
pregnan\w* periods? beard shave\w* nonbinary non-binary enby enbies trans\w* gender\w* 
agender binder dysphoria pronouns? afab amab cramps? binary
""")

# Words that point back to an earlier message or talk to another user
NEEDS_CONTEXT = word_pattern(r"""
he him his she her hers they them their theirs you your yours you're you've
you'd you'll that's this that these those though too either anyway instead
also op wash
""")

BAD_OPENING = re.compile(
    r"^(and|but|so|or|yes|yeah|no|nope|oh|oof|well|because|cause|why|when|"
    r"then|as|mostly|same|agreed|exactly|thanks?|which|who|what|how|let|"
    r"took|been|just|hate|ironically|it|it's|if)\b",
    re.IGNORECASE,
)

# Sloppy typing and shouting (case matters here)
SLOPPY = re.compile(
    r"\b(i|im|ive|dont|doesnt|cant|u|ur|lol|lmao|omg|idk|tbh|[A-Z]{3,})\b"
)

# Starts with a capital, ends with . or ! and has no unusual symbols
FULL_SENTENCE = re.compile(r"[A-Z][A-Za-z ,'\-]*[.!]")


def split_sentences(text):
    text = html.unescape(text).replace("\u2019", "'")
    text = re.sub(r"^\s*>.*$", " ", text, flags=re.MULTILINE)  # quotes
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)  # markdown links
    text = re.sub(r"[*_~`#]", "", text)

    for part in re.split(r"(?<=[.!?])\s+|\n+", text):
        yield part.strip()


def is_usable(sentence):
    return (
        MIN_LENGTH <= len(sentence) <= MAX_LENGTH
        and len(sentence.split()) >= MIN_WORDS
        and FULL_SENTENCE.fullmatch(sentence) is not None
        and not BAD_OPENING.match(sentence)
        and not SLOPPY.search(sentence)
        and not any(
            p.search(sentence)
            for p in (FORUM, NSFW, INTIMATE, GIVEAWAY, NEEDS_CONTEXT)
        )
    )


def is_quiz_sentence(sentence):
    """A fixed fifth of all sentences is kept for the quiz only."""
    return hashlib.sha256(sentence.lower().encode()).digest()[0] % 5 == 0


def collect_sentences():
    """Return {label: [(unique sentence, author_id)]}."""

    # lowercase sentence -> (original sentence, set of labels, set of authors)
    found = {}
    pattern = os.path.join(DATA_FOLDER, "**", "*.jsonl")

    for path in sorted(glob.glob(pattern, recursive=True)):
        print(f"Reading: {path}")

        name = re.match(
            r"r_(.+?)_(?:comments|posts)",
            os.path.basename(path),
            re.I,
        )

        with open(path, encoding="utf-8", errors="replace") as file:
            for number, line in enumerate(file):
                if number >= MAX_LINES_PER_FILE:
                    break

                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue

                if (
                    not isinstance(record, dict)
                    or record.get("over_18")
                    or record.get("distinguished") == "moderator"
                    or record.get("author") == "AutoModerator"
                ):
                    continue

                # Prefer Reddit's stable author ID.
                author_id = record.get("author_fullname")

                # Fall back to username if necessary.
                if not author_id:
                    author_id = record.get("author")

                # Exclude deleted or unavailable authors.
                if not author_id or author_id in (
                    "[deleted]",
                    "AutoModerator",
                ):
                    continue

                subreddit = (
                    record.get("subreddit")
                    or (name.group(1) if name else "")
                )

                label = SUBREDDIT_LABELS.get(
                    str(subreddit).strip().lower()
                )

                if not label:
                    continue

                for key in ("body", "title", "selftext"):
                    text = record.get(key)

                    if not isinstance(text, str):
                        continue

                    for sentence in filter(
                        is_usable,
                        split_sentences(text),
                    ):
                        normalized = sentence.lower()

                        entry = found.setdefault(
                            normalized,
                            (sentence, set(), set()),
                        )

                        entry[1].add(label)
                        entry[2].add(str(author_id))

    pools = {
        label: [] for label in SUBREDDIT_LABELS.values()
    }

    blocked = set()

    if os.path.exists(BLOCKLIST_FILE):
        with open(BLOCKLIST_FILE, encoding="utf-8") as file:
            blocked = {
                line.strip().lower()
                for line in file
            }

    # Keep only sentences associated with one community.
    # Preserve the author IDs for grouped evaluation.
    for normalized, (sentence, labels, authors) in found.items():

        if len(labels) != 1 or normalized in blocked:
            continue

        label = next(iter(labels))

        for author_id in authors:
            pools[label].append((sentence, author_id))

    return pools

pools = collect_sentences()

for label, records in pools.items():
    sentences = len(records)
    authors = len(set(author for _, author in records))
    unique_sentences = len(set(sentence.lower() for sentence, _ in records))

    print(f"\n{label}")
    print(f"Sentence-author pairs: {sentences}")
    print(f"Unique sentences: {unique_sentences}")
    print(f"Unique authors: {authors}")


def build_question(number, sentence, label, classifier):
    predicted = str(classifier.predict([sentence])[0]).strip()
    probabilities = {}

    if hasattr(classifier, "predict_proba"):
        values = classifier.predict_proba([sentence])[0]
        probabilities = {
            str(name): round(float(value), 4)
            for name, value in zip(classifier.classes_, values)
        }

    return {
        "cluster_id": number,
        "sentence": sentence,
        "real_label": label,
        "predicted_label": predicted,
        "correct": predicted.lower() == label.lower(),
        "prediction_probabilities": probabilities,
    }


def main():

    # At most 3 questions per community in a quiz of 7.
    needed = NUMBER_OF_QUIZZES * 3

    if min(map(len, pools.values())) < needed:
        raise RuntimeError(
            f"Need {needed} usable sentences per community. Add more data "
            "or lower NUMBER_OF_QUIZZES."
        )

    classifier = joblib.load(CLASSIFIER_PATH)
    quizzes = []

    for quiz_id in range(1, NUMBER_OF_QUIZZES + 1):
        # Two from each community, plus one extra from a random one.
        labels = list(pools) * 2 + [random.choice(list(pools))]
        random.shuffle(labels)

        quizzes.append({
            "quiz_id": quiz_id,
            "clusters": [
                build_question(number, pools[label].pop(), label, classifier)
                for number, label in enumerate(labels, start=1)
            ],
        })

    os.makedirs(JSON_FOLDER, exist_ok=True)

    with open(PREDICTIONS_OUTPUT, "w", encoding="utf-8") as file:
        json.dump(
            {"number_of_quizzes": len(quizzes), "quizzes": quizzes},
            file, indent=4, ensure_ascii=False,
        )

    print(f"Saved to: {PREDICTIONS_OUTPUT}")


if __name__ == "__main__":
    main()