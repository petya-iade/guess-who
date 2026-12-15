"""Turns sentences into meaning vectors for the classifier.

Keep this file in backend/: the saved model needs it to load.
"""
import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin

MODEL_NAME = "all-MiniLM-L6-v2"
_model = None
_cache = {}


class SentenceEmbedder(TransformerMixin, BaseEstimator):
    def fit(self, texts, labels=None):
        return self

    def __sklearn_is_fitted__(self):
        return True  # the embedding model is already pretrained

    def transform(self, texts):
        global _model
        texts = list(texts)
        new = list({t for t in texts if t not in _cache})

        if new:
            if _model is None:
                from sentence_transformers import SentenceTransformer
                _model = SentenceTransformer(MODEL_NAME)

            vectors = _model.encode(new, batch_size=64, normalize_embeddings=True)
            _cache.update(zip(new, vectors))

        return np.array([_cache[t] for t in texts])