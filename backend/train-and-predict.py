"""Train and evaluate Reddit community-associated language classifiers.

Run from the project folder:
    python backend/train_model.py

Expected collect_sentences() format:
    {label: [(sentence, author_id), ...]}
"""

import importlib.util
import random
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from sklearn.calibration import CalibratedClassifierCV
from sklearn.dummy import DummyClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    ConfusionMatrixDisplay,
    accuracy_score,
    classification_report,
    f1_score,
)
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

from embedder import SentenceEmbedder


# ---------------------------------------------------------
# Configuration
# ---------------------------------------------------------

RANDOM_STATE = 42
MAX_PER_CLASS = 6_000
MIN_PER_CLASS = 150
MAX_IMBALANCE = 20

LABELS = ["Men", "Non-binary", "Women"]

BACKEND = Path(__file__).resolve().parent
RESULTS = BACKEND / "results"
MODELS = BACKEND / "models"

# Import the existing sentence filters.
spec = importlib.util.spec_from_file_location(
    "clusters",
    BACKEND / "word-clusters.py",
)
clusters = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clusters)


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

def tfidf():
    return TfidfVectorizer(
        ngram_range=(1, 2),
        sublinear_tf=True,
        min_df=2,
        max_df=0.98,
    )


def logistic():
    return LogisticRegression(max_iter=3000)


# These are alternative weights to investigate.
# GridSearchCV selects using training data only.
LOGISTIC_WEIGHTS = [
    "balanced",
    None,
    {"Men": 1.0, "Women": 1.0, "Non-binary": 1.25},
    {"Men": 1.0, "Women": 1.0, "Non-binary": 1.5},
    {"Men": 1.0, "Women": 1.0, "Non-binary": 2.0},
]

METHODS = {
    "TF-IDF + linear SVM": (
        tfidf(),
        CalibratedClassifierCV(
            LinearSVC(
                class_weight="balanced",
                random_state=RANDOM_STATE,
            ),
            cv=3,
        ),
        {
            "classifier__estimator__C": [0.1, 0.5, 1, 3],
        },
    ),

    "TF-IDF + logistic regression": (
        tfidf(),
        logistic(),
        {
            "classifier__C": [0.3, 1, 3, 10],
            "classifier__class_weight": LOGISTIC_WEIGHTS,
        },
    ),

    "TF-IDF + naive Bayes": (
        tfidf(),
        ComplementNB(),
        {
            "classifier__alpha": [0.1, 0.5, 1, 2],
        },
    ),

    "Sentence embeddings + logistic regression": (
        SentenceEmbedder(),
        logistic(),
        {
            "classifier__C": [0.3, 1, 3, 10],
            "classifier__class_weight": LOGISTIC_WEIGHTS,
        },
    ),
}


# ---------------------------------------------------------
# Data loading
# ---------------------------------------------------------

def load_data():
    pools = clusters.collect_sentences()

    texts = []
    labels = []
    authors = []

    random.seed(RANDOM_STATE)

    # Prevent identical sentences from appearing more than once
    # in the same class, even if different authors posted them.
    seen_sentences = set()

    for label in LABELS:
        if label not in pools:
            raise ValueError(f"Missing class: {label}")

        for item in pools[label]:

            if not isinstance(item, (tuple, list)) or len(item) != 2:
                raise ValueError(
                    "collect_sentences() must return "
                    "(sentence, author_id) pairs. "
                    f"Invalid item in {label}: {item!r}"
                )

            sentence, author_id = item

            if not sentence or not author_id:
                continue

            # Keep quiz sentences separate from training.
            if clusters.is_quiz_sentence(sentence):
                continue

            # Normalize whitespace and case for duplicate checking.
            normalized = " ".join(sentence.split()).casefold()
            sentence_key = (label, normalized)

            if sentence_key in seen_sentences:
                continue

            seen_sentences.add(sentence_key)

            texts.append(sentence)
            labels.append(label)
            authors.append(str(author_id))

    print("\nDATA BEFORE SAMPLING")

    for label in LABELS:
        count = sum(y == label for y in labels)

        author_count = len({
            a for y, a in zip(labels, authors)
            if y == label
        })

        print(
            f"{label}: {count} sentences, "
            f"{author_count} authors"
        )

    counts = {
        label: sum(y == label for y in labels)
        for label in LABELS
    }

    smallest = min(counts.values())

    if smallest < MIN_PER_CLASS:
        raise RuntimeError(
            f"Need at least {MIN_PER_CLASS} sentences per class. "
            f"Current counts: {counts}"
        )

    # Limit the larger classes without duplicating examples.
    selected_indices = []

    for label in LABELS:

        indices = [
            i for i, y in enumerate(labels)
            if y == label
        ]

        take = min(
            len(indices),
            smallest * MAX_IMBALANCE,
            MAX_PER_CLASS
        )

        selected_indices.extend(
            random.sample(indices, take)
        )

    random.shuffle(selected_indices)

    texts = [texts[i] for i in selected_indices]
    labels = [labels[i] for i in selected_indices]
    authors = [authors[i] for i in selected_indices]

    print("\nDATA AFTER SAMPLING")

    for label in LABELS:
        count = labels.count(label)

        author_count = len({
            a for y, a in zip(labels, authors)
            if y == label
        })

        print(
            f"{label}: {count} sentences, "
            f"{author_count} authors"
        )

    return texts, labels, authors

# ---------------------------------------------------------
# Evaluation
# ---------------------------------------------------------

def evaluate(name, model, texts, labels, filename):
    predictions = model.predict(texts)

    ConfusionMatrixDisplay.from_predictions(
        labels,
        predictions,
        labels=LABELS,
        display_labels=LABELS,
        cmap="Blues",
        xticks_rotation=30,
    )

    plt.title(name)
    plt.tight_layout()
    plt.savefig(RESULTS / filename, dpi=200)
    plt.close()

    return "\n".join([
        f"\n===== {name} ({len(texts)} sentences) =====",
        f"Accuracy: {accuracy_score(labels, predictions):.4f}",
        f"Macro F1: {f1_score(labels, predictions, average='macro'):.4f}",
        classification_report(
            labels,
            predictions,
            labels=LABELS,
            digits=4,
            zero_division=0,
        ),
    ])


# ---------------------------------------------------------
# Main training procedure
# ---------------------------------------------------------

def main():
    RESULTS.mkdir(exist_ok=True)
    MODELS.mkdir(exist_ok=True)

    texts, labels, authors = load_data()

    # First split: hold out authors for the final test set.
    # No author should occur in both partitions.
    outer_cv = StratifiedGroupKFold(
    n_splits=5,
    shuffle=True,
    random_state=RANDOM_STATE,
    )

    train_indices, test_indices = next(
        outer_cv.split(texts, labels, groups=authors)
    )

    x_train = [texts[i] for i in train_indices]
    y_train = [labels[i] for i in train_indices]
    groups_train = [authors[i] for i in train_indices]

    x_test = [texts[i] for i in test_indices]
    y_test = [labels[i] for i in test_indices]
    groups_test = [authors[i] for i in test_indices]

    overlap = set(groups_train) & set(groups_test)
    if overlap:
        raise RuntimeError("Author leakage detected in train/test split.")

    print("\nAUTHOR-INDEPENDENT SPLIT")
    print(f"Training sentences: {len(x_train)}")
    print(f"Testing sentences: {len(x_test)}")
    print(f"Training authors: {len(set(groups_train))}")
    print(f"Testing authors: {len(set(groups_test))}")
    print("Shared authors: 0")

    print("\nTEST CLASS DISTRIBUTION")
    for label in LABELS:
        print(f"{label}: {y_test.count(label)}")

    # Inner grouped cross-validation for model selection.
    inner_cv = StratifiedGroupKFold(
    n_splits=5,
    shuffle=True,
    random_state=RANDOM_STATE,
    )
    
    cv_splits = list(
        inner_cv.split(x_train, y_train, groups=groups_train)
    )

    # Check that every validation fold contains every class.
    for fold_number, (_, validation_indices) in enumerate(cv_splits, 1):
        fold_labels = {y_train[i] for i in validation_indices}
        missing = set(LABELS) - fold_labels

        if missing:
            raise RuntimeError(
                f"Fold {fold_number} is missing classes: {missing}. "
                "There may not be enough independent authors per class "
                "for five-fold stratified group cross-validation."
            )

    comparison = []
    best_search = None
    best_name = None

    for name, (features, classifier, grid) in METHODS.items():
        print(f"\nTraining: {name}")

        pipeline = Pipeline([
            ("features", features),
            ("classifier", classifier),
        ])

        search = GridSearchCV(
            estimator=pipeline,
            param_grid=grid,
            scoring="f1_macro",
            cv=cv_splits,
            refit=True,
            n_jobs=1,
            verbose=1,
        )

        search.fit(x_train, y_train)

        # This test score is for reporting only, not model selection.
        test_predictions = search.predict(x_test)
        test_f1 = f1_score(
            y_test,
            test_predictions,
            average="macro",
        )

        comparison.append(
            f"{name}\n"
            f"  CV macro F1: {search.best_score_:.4f}\n"
            f"  Test macro F1: {test_f1:.4f}\n"
            f"  Best parameters: {search.best_params_}"
        )

        print(f"CV macro F1: {search.best_score_:.4f}")
        print(f"Test macro F1: {test_f1:.4f}")
        print(f"Best parameters: {search.best_params_}")

        if best_search is None or search.best_score_ > best_search.best_score_:
            best_search = search
            best_name = name

    # Majority-class baseline.
    baseline = DummyClassifier(strategy="most_frequent")
    baseline.fit(x_train, y_train)

    baseline_predictions = baseline.predict(x_test)

    report = "\n".join([
        "METHOD COMPARISON",
        *comparison,
        f"\nSELECTED MODEL: {best_name}",
        f"Selected parameters: {best_search.best_params_}",
        f"Selected CV macro F1: {best_search.best_score_:.4f}",
        f"Baseline test accuracy: "
        f"{accuracy_score(y_test, baseline_predictions):.4f}",
        f"Baseline test macro F1: "
        f"{f1_score(y_test, baseline_predictions, average='macro'):.4f}",
        evaluate(
            "Author-independent held-out test",
            best_search,
            x_test,
            y_test,
            "confusion_author_test.png",
        ),
    ])

    print("\n" + report)

    (RESULTS / "evaluation.txt").write_text(
        report,
        encoding="utf-8",
    )

    # Save the selected model.
    model_path = MODELS / "gender_stereotype_model.pkl"
    joblib.dump(best_search.best_estimator_, model_path)

    print(f"\nModel saved to: {model_path}")
    print(f"Results saved to: {RESULTS}")


if __name__ == "__main__":
    main()