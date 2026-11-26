"""Unsupervised analysis of the song features: standardizing and PCA."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

from .data import FEATURES

# Liveness and speechiness are left out of the analysis. Across these recordings they
# barely vary (liveness 0.09-0.19, speechiness 0.03-0.14: every clip reads as a sung
# studio recording; even T-Pain's live take doesn't score high on liveness), and
# standardizing would stretch that noise to the same weight as real differences.
ANALYSIS_FEATURES = [f for f in FEATURES if f not in ("liveness", "speechiness")]


def standardize(df: pd.DataFrame, features: list[str] = ANALYSIS_FEATURES) -> pd.DataFrame:
    """Z-score each feature against this set of songs: 0 = average version, 1 = one SD above.

    The features come in different units (tempo in BPM, loudness in dB, the rest 0-1).
    Without this, tempo's large numbers would dominate every distance.
    """
    z = StandardScaler().fit_transform(df[features])
    return pd.DataFrame(z, columns=features, index=df.index)


@dataclass
class PCAResult:
    coords: pd.DataFrame        # PC1, PC2 per song
    loadings: pd.DataFrame      # how much each feature contributes to each PC (rows = features)
    explained: np.ndarray       # share of total variance captured by each PC
    model: PCA


def run_pca(z: pd.DataFrame, n_components: int = 2) -> PCAResult:
    model = PCA(n_components=n_components, random_state=0).fit(z)
    names = [f"PC{i + 1}" for i in range(n_components)]
    coords = pd.DataFrame(model.transform(z), columns=names, index=z.index)
    loadings = pd.DataFrame(model.components_.T, index=z.columns, columns=names)
    # PCA's sign is arbitrary; flip each axis so its biggest loading is positive,
    # which makes "right"/"up" mean "more of the dominant feature".
    for name in names:
        if loadings[name].iloc[loadings[name].abs().argmax()] < 0:
            loadings[name] *= -1
            coords[name] *= -1
    return PCAResult(coords, loadings, model.explained_variance_ratio_, model)


def describe_axis(loadings: pd.Series, n: int = 3) -> str:
    """'+energy, +loudness, -acousticness': the features that move a song along this axis."""
    top = loadings.abs().sort_values(ascending=False).index[:n]
    return ", ".join(f"{'+' if loadings[f] > 0 else '−'}{f}" for f in top)


def era(year) -> str:
    if pd.isna(year):
        return "unknown"
    if year < 1950:
        return "1930s–40s"
    if year < 1960:
        return "1950s"
    if year < 1970:
        return "1960s"
    if year < 2000:
        return "1970s–90s"
    return "2000s+"


ERAS = ["1930s–40s", "1950s", "1960s", "1970s–90s", "2000s+"]
