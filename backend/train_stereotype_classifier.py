
import pandas as pd
import joblib
import matplotlib.pyplot as plt

from pathlib import Path
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.linear_model import LogisticRegression

from sklearn.metrics import (
    ConfusionMatrixDisplay,
    classification_report,
    confusion_matrix,
    accuracy_score,
    balanced_accuracy_score,
    f1_score,
)

from embedder import SentenceEmbedder


# -----------------------------------------------------
# PATHS AND SETTINGS
# -----------------------------------------------------

BACKEND = Path(__file__).resolve().parent
PROJECT_DIR = BACKEND.parent

DATA_PATH = (
    PROJECT_DIR / "data" / "processed" /
    "reddit" / "gender_reddit_dataset.csv"
)

OUTPUT_DIR = (
    PROJECT_DIR / "data" / "processed" /
    "gender_classifier"
)

MODEL_DIR = PROJECT_DIR / "models"
MODEL_PATH = MODEL_DIR / "gender_content_classifier.joblib"

RESULTS = BACKEND / "results"

LABELS = ["Men", "Women", "Non-binary"]
TARGET = "target"

TEST_FOLDS = 5
VALIDATION_FOLDS = 4
RANDOM_STATE = 42


# -----------------------------------------------------
# LOAD DATA
# -----------------------------------------------------

def load_data():
    if not DATA_PATH.exists():
        raise FileNotFoundError(
            f"Missing dataset: {DATA_PATH}"
        )

    df = pd.read_csv(
        DATA_PATH,
        dtype=str,
        keep_default_na=False
    )

    required_columns = ["text", TARGET, "permalink"]

    missing = [
        column for column in required_columns
        if column not in df.columns
    ]

    if missing:
        raise ValueError(
            f"Missing required CSV columns: {missing}"
        )

    df["text"] = df["text"].str.strip()
    df[TARGET] = df[TARGET].str.strip()

    df = df[df["text"] != ""].copy()
    df = df[df[TARGET].isin(LABELS)].copy()

    # Remove duplicate text before splitting.
    df["normalized_text"] = (
        df["text"]
        .str.casefold()
        .str.replace(r"\s+", " ", regex=True)
        .str.strip()
    )

    df = df.drop_duplicates(
        subset=["normalized_text"],
        keep="first"
    ).drop(columns=["normalized_text"])

    df = df.reset_index(drop=True)
    df["group"] = make_groups(df)

    return df


# -----------------------------------------------------
# GROUP REDDIT THREADS
# -----------------------------------------------------

def make_groups(df):
    thread_id = df["permalink"].str.extract(
        r"/comments/(\w+)"
    )[0]

    own_group = "row_" + df.index.to_series().astype(str)

    return thread_id.fillna(own_group)


# -----------------------------------------------------
# DATA SPLITTING
# -----------------------------------------------------

def hold_out_fold(df, n_splits):
    splitter = StratifiedGroupKFold(
        n_splits=n_splits,
        shuffle=True,
        random_state=RANDOM_STATE,
    )

    keep, held_out = next(
        splitter.split(
            df,
            df[TARGET],
            groups=df["group"]
        )
    )

    return df.iloc[keep], df.iloc[held_out]


def split_data(df):
    train_validation, test = hold_out_fold(
        df, TEST_FOLDS
    )

    train, validation = hold_out_fold(
        train_validation, VALIDATION_FOLDS
    )

    return train, validation, test


# -----------------------------------------------------
# SAVE DATA SPLITS
# -----------------------------------------------------

def save_splits(train, validation, test):
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    for name, split in [
        ("train", train),
        ("validation", validation),
        ("test", test),
    ]:
        path = OUTPUT_DIR / f"{name}.csv"
        split.to_csv(path, index=False)

        print(f"Saved {name}: {len(split)} rows -> {path}")


# -----------------------------------------------------
# EVALUATION
# -----------------------------------------------------

def evaluate(model, df, split_name):
    actual = df[TARGET]
    predictions = model.predict(df["text"])

    accuracy = accuracy_score(actual, predictions)

    balanced_accuracy = balanced_accuracy_score(
        actual, predictions
    )

    macro_f1 = f1_score(
        actual,
        predictions,
        labels=LABELS,
        average="macro",
        zero_division=0,
    )

    report = classification_report(
        actual,
        predictions,
        labels=LABELS,
        target_names=LABELS,
        digits=4,
        zero_division=0,
    )

    matrix = confusion_matrix(
        actual,
        predictions,
        labels=LABELS,
    )

    print(f"\n{split_name.upper()} RESULTS")
    print("-" * 60)

    print(f"Accuracy:          {accuracy:.4f}")
    print(f"Balanced accuracy: {balanced_accuracy:.4f}")
    print(f"Macro F1:          {macro_f1:.4f}")

    print("\nClassification report:")
    print(report)

    print("Confusion matrix:")
    print(matrix)

    # Save confusion matrix image.
    RESULTS.mkdir(parents=True, exist_ok=True)

    display = ConfusionMatrixDisplay(
        confusion_matrix=matrix,
        display_labels=LABELS,
    )

    display.plot(
        cmap="Blues",
        values_format="d",
        xticks_rotation=30,
    )

    plt.title(f"{split_name} Confusion Matrix")
    plt.tight_layout()

    image_path = (
        RESULTS /
        f"confusion_matrix_{split_name.lower()}.png"
    )

    plt.savefig(image_path, dpi=200)
    plt.close()

    print(f"Confusion matrix saved: {image_path}")

    return {
        "accuracy": accuracy,
        "balanced_accuracy": balanced_accuracy,
        "macro_f1": macro_f1,
        "report": report,
        "matrix": matrix,
        "predictions": predictions,
    }


# -----------------------------------------------------
# SAVE TEST EVALUATION REPORT
# -----------------------------------------------------

def save_evaluation_report(test_results):
    report_text = "\n".join([
        "METHOD: Sentence embeddings + logistic regression",
        "",
        f"Test accuracy: "
        f"{test_results['accuracy']:.4f}",

        f"Test balanced accuracy: "
        f"{test_results['balanced_accuracy']:.4f}",

        f"Test macro F1: "
        f"{test_results['macro_f1']:.4f}",

        "",
        "CLASSIFICATION REPORT",
        test_results["report"],
        "",
        "CONFUSION MATRIX",
        str(test_results["matrix"]),
        "",
        "Label order: Men, Women, Non-binary",
    ])

    report_path = RESULTS / "evaluation.txt"

    report_path.write_text(
        report_text,
        encoding="utf-8"
    )

    print(f"\nEvaluation report saved: {report_path}")


# -----------------------------------------------------
# MAIN
# -----------------------------------------------------

def main():
    df = load_data()

    print("TOTAL DATASET")
    print("Examples:", len(df))

    print("\nClass distribution:")
    print(df[TARGET].value_counts())

    if set(df[TARGET].unique()) != set(LABELS):
        raise ValueError(
            "Dataset must contain Men, Women and Non-binary."
        )

    train, validation, test = split_data(df)

    print("\nSPLIT SIZES")
    print("Train:", len(train))
    print("Validation:", len(validation))
    print("Test:", len(test))

    for name, split in [
        ("TRAINING", train),
        ("VALIDATION", validation),
        ("TEST", test),
    ]:
        print(f"\n{name} CLASS DISTRIBUTION")
        print(split[TARGET].value_counts())

    save_splits(train, validation, test)

    # Build model.
    pipeline = Pipeline([
        ("embedder", SentenceEmbedder()),
        ("classifier", LogisticRegression(
            max_iter=2000,
            class_weight="balanced",
            random_state=RANDOM_STATE,
        )),
    ])

    print("\nTraining model...")
    pipeline.fit(train["text"], train[TARGET])

    # Evaluate both splits.
    validation_results = evaluate(
        pipeline, validation, "Validation"
    )

    test_results = evaluate(
        pipeline, test, "Test"
    )

    # Save trained model.
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, MODEL_PATH)

    # Save test report.
    save_evaluation_report(test_results)

    print(f"\nModel saved to: {MODEL_PATH}")
    print(f"Results saved in: {RESULTS}")


if __name__ == "__main__":
    main()
