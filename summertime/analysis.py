"""Unsupervised analysis: standardizing, PCA, K-Means and checks on the clusters.

Which features are used is set in summertime/config.py."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

from .config import ANALYSIS_FEATURES, FEATURE_WORDS

YES_NO = {"yes": 1.0, "y": 1.0, "true": 1.0, "no": 0.0, "n": 0.0, "false": 0.0}


def feature_values(df: pd.DataFrame, features: list[str] = ANALYSIS_FEATURES) -> pd.DataFrame:
    """The features as numbers. Hand-labelled yes/no columns become 1/0; blanks stay NaN."""
    missing = [f for f in features if f not in df.columns]
    if missing:
        raise KeyError(f"No column {missing} in the data. Hand-labelled features must be columns "
                       f"in data/songs.csv (see summertime/config.py).")
    out = pd.DataFrame(index=df.index)
    for f in features:
        col = df[f]
        if not pd.api.types.is_numeric_dtype(col):
            text = col.astype("string").str.strip().str.lower()
            unknown = set(text.dropna()) - set(YES_NO) - {""}
            if unknown:
                raise ValueError(f"Column '{f}' has values that aren't numbers or yes/no: {sorted(unknown)}")
            col = text.map(YES_NO)
        out[f] = col.astype(float)
    return out


def usable_songs(df: pd.DataFrame, features: list[str] = ANALYSIS_FEATURES) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(songs with every feature filled in, songs left out because something is blank)."""
    complete = feature_values(df, features).notna().all(axis=1)
    return df[complete].reset_index(drop=True), df[~complete]


def standardize(df: pd.DataFrame, features: list[str] = ANALYSIS_FEATURES) -> pd.DataFrame:
    """Z-score each feature against this set of songs: 0 = average version, 1 = one SD above.

    The features come in different units (tempo in BPM, loudness in dB, the rest 0-1).
    Without this, tempo's large numbers would dominate every distance.
    """
    X = feature_values(df, features)
    if X.isna().any().any():
        raise ValueError("Some songs have blank features; filter them first with usable_songs().")
    return pd.DataFrame(StandardScaler().fit_transform(X), columns=features, index=df.index)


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


# ---------------------------------------------------------------------------
# Clustering

from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_samples, silhouette_score


def kmeans(z: pd.DataFrame, k: int, seed: int = 0) -> np.ndarray:
    """K-Means labels, numbered from quietest to loudest group (by mean energy, or the first
    feature if energy isn't used) so that cluster numbers stay meaningful when songs are added."""
    labels = KMeans(k, n_init=50, random_state=seed).fit_predict(z)
    key = "energy" if "energy" in z.columns else z.columns[0]
    order = z.groupby(labels)[key].mean().sort_values().index
    return pd.Series(labels).map({old: new for new, old in enumerate(order)}).to_numpy()


def choose_k(z: pd.DataFrame, ks=range(2, 8), n_null: int = 200, n_boot: int = 200,
             seed: int = 0) -> pd.DataFrame:
    """Silhouette score per k, compared with data that has no clusters at all.

    The silhouette score (-1..1) measures how much closer each song is to its own group
    than to the next one. But K-Means always finds *some* groups, and even a single
    elongated blob scores well when cut in half. So for each k we also cluster `n_null`
    samples of a Gaussian blob with the same size and the same feature correlations,
    and record the 95th percentile of their silhouette scores. Only a k whose score
    clears that bar shows real group structure.

    See `pick_k` for how the final k is chosen from this table.
    """
    rng = np.random.default_rng(seed)
    X = z.to_numpy()
    cov = np.cov(X.T)
    rows = []
    for k in ks:
        score = silhouette_score(X, kmeans(z, k, seed))
        null = [silhouette_score(Y, KMeans(k, n_init=10, random_state=seed).fit_predict(Y))
                for Y in (rng.multivariate_normal(np.zeros(X.shape[1]), cov, size=len(X)) for _ in range(n_null))]
        rows.append({"k": k, "silhouette": score, "no_structure_mean": np.mean(null),
                     "no_structure_95": np.quantile(null, 0.95),
                     "weakest_cluster_stability": stability(z, kmeans(z, k, seed), n_boot=n_boot, seed=seed).min()})
    out = pd.DataFrame(rows).set_index("k")
    out["beats_no_structure"] = out["silhouette"] > out["no_structure_95"]
    out["margin"] = out["silhouette"] - out["no_structure_95"]
    return out


STABLE_ENOUGH = 0.75


def pick_k(scores: pd.DataFrame) -> int | None:
    """Choose k from the `choose_k` table.

    1. Keep only k that beat no-structure data.
    2. Of those, keep k whose every cluster is at least fairly stable (>= 0.75), so no
       group it reports is a fluke. Stability alone can't decide: merging two real groups
       is perfectly stable too, just incomplete.
    3. Pick the one that beats no-structure data by the widest margin. If none is stable
       enough, fall back to the most stable.
    Returns None if no k beats no-structure data: the songs are one continuous spread.
    """
    ok = scores[scores["beats_no_structure"]]
    if ok.empty:
        return None
    stable = ok[ok["weakest_cluster_stability"] >= STABLE_ENOUGH]
    if stable.empty:
        return int(ok["weakest_cluster_stability"].idxmax())
    return int(stable["margin"].idxmax())


def stability(z: pd.DataFrame, labels: np.ndarray, n_boot: int = 200, frac: float = 0.8,
              seed: int = 0) -> np.ndarray:
    """How reliably each cluster reappears when the analysis is re-run on random subsets.

    Each round leaves out a random 20% of the songs, re-clusters the rest, and finds the
    new cluster that best overlaps each original one (Jaccard similarity: shared songs /
    songs in either). The score per cluster is the average over rounds; 1 = always the
    same songs. Rule of thumb (Hennig 2007): >= 0.85 stable, 0.75-0.85 fairly stable,
    0.6-0.75 a pattern but not a reliable group, < 0.6 dissolves.
    """
    rng = np.random.default_rng(seed)
    X, n, k = z.to_numpy(), len(z), labels.max() + 1
    scores = np.full((n_boot, k), np.nan)
    for b in range(n_boot):
        idx = rng.choice(n, int(frac * n), replace=False)
        sub = KMeans(k, n_init=10, random_state=b).fit_predict(X[idx])
        for c in range(k):
            A = set(idx[labels[idx] == c])
            if A:
                scores[b, c] = max(len(A & set(idx[sub == d])) / len(A | set(idx[sub == d])) for d in range(k))
    return np.nanmean(scores, axis=0)


def cluster_summary(z: pd.DataFrame, labels: np.ndarray, stab: np.ndarray) -> pd.DataFrame:
    """Per cluster: size, mean silhouette, stability and a plain-language verdict."""
    sil = pd.Series(silhouette_samples(z, labels)).groupby(labels).mean()
    out = pd.DataFrame({"songs": np.bincount(labels), "silhouette": sil, "stability": stab})
    out["verdict"] = [verdict(s, st) for s, st in zip(out["silhouette"], out["stability"])]
    return out


def verdict(silhouette: float, stab: float) -> str:
    """Stability says whether the group is *real* (reappears); silhouette says how *distinct*
    its edges are. A group can be real but blurry: a dense core with stragglers at the edge."""
    if stab < 0.6:
        return "not a real group"
    if stab < 0.75:
        return "weak: a tendency, not a reliable group"
    if silhouette >= 0.25:
        return "strong: stable and well separated"
    return "real but loose: stable core, blurry edges"


def association(labels: np.ndarray, groups: pd.Series, n_perm: int = 5000, seed: int = 0):
    """Do the sound-based clusters line up with some other property of the songs (era, or a
    hand label such as vocal/instrumental)? Songs where it's blank or "unknown" don't count.

    Returns the cluster x group table, Cramér's V (0 = no association, 1 = the property
    fully determines the cluster), and a permutation p-value: how often shuffling the
    property randomly gives an association at least this strong. With small counts per
    cell a chi-square p-value would be unreliable, hence the permutation test.
    """
    groups = pd.Series(groups).reset_index(drop=True)
    known = (groups.notna() & (groups.astype("string") != "unknown")).to_numpy()
    lab, era_ = labels[known], groups[known].astype("string").to_numpy()

    def cramers_v(a, b):
        t = pd.crosstab(a, b).to_numpy()
        expected = t.sum(1, keepdims=True) * t.sum(0, keepdims=True) / t.sum()
        chi2 = ((t - expected) ** 2 / expected).sum()
        return np.sqrt(chi2 / (t.sum() * (min(t.shape) - 1)))

    v = cramers_v(lab, era_)
    rng = np.random.default_rng(seed)
    perm = np.array([cramers_v(lab, rng.permutation(era_)) for _ in range(n_perm)])
    table = pd.crosstab(pd.Series(lab, name="cluster"), pd.Series(era_, name=groups.name or "group"))
    if set(table.columns) <= set(ERAS):
        table = table.reindex(columns=[e for e in ERAS if e in table.columns])
    return table, v, (perm >= v).mean()


def era_association(labels: np.ndarray, eras: pd.Series, n_perm: int = 5000, seed: int = 0):
    """`association` with era: do the clusters line up with when versions were recorded?"""
    return association(labels, pd.Series(eras, name="era"), n_perm, seed)


# ---------------------------------------------------------------------------
# Describing clusters


def cluster_profiles(z: pd.DataFrame, labels: np.ndarray) -> pd.DataFrame:
    """Each cluster's average standardized feature: how far (in SDs) the typical member sits
    from the average version. Rows = clusters, columns = features."""
    return z.groupby(labels).mean()


def _words(profile: pd.Series, features, very: float = 1.5) -> list[str]:
    out = []
    for f in features:
        high, low = FEATURE_WORDS.get(f, (f"high {f}", f"low {f}"))
        word = high if profile[f] > 0 else low
        out.append(("very " + word) if abs(profile[f]) >= very else word)
    return out


def draft_label(profiles: pd.DataFrame, c: int, threshold: float = 0.5, n: int = 3) -> str:
    """Plain words for cluster `c` from the features where it differs most from average.

    Only differences of at least `threshold` SDs count ("very" from 1.5 SDs); a cluster close
    to average on everything is "close to the average version". If another cluster would
    get the same words, the label adds what separates `c` from it."""
    def base(i):
        prof = profiles.loc[i]
        big = prof[prof.abs() >= threshold].abs().sort_values(ascending=False).index[:n]
        return ", ".join(_words(prof, big)) if len(big) else "close to the average version"

    label = base(c)
    twins = [i for i in profiles.index if i != c and base(i) == label]
    for t in twins:
        diff = profiles.loc[c] - profiles.loc[t]
        f = diff.abs().idxmax()
        more = "more" if diff[f] > 0 else "less"
        label += f" ({more} {f} than Cluster {t + 1})"
    return label


def typical_members(z: pd.DataFrame, labels: np.ndarray, n: int = 4) -> dict[int, list]:
    """The n songs closest to each cluster's centre: the best examples to listen to."""
    out = {}
    for c in range(labels.max() + 1):
        members = z[labels == c]
        dist = np.linalg.norm(members - members.mean(), axis=1)
        out[c] = list(members.index[np.argsort(dist)[:n]])
    return out
