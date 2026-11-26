"""Step 9: everything the website needs, in one file (site/data.json).

    python -m summertime.export      # re-runs the whole analysis, then writes the file

The notebook calls `build` and `write` directly with the results it already has.
Preview links aren't stored: they expire within hours, so the website asks Deezer or
iTunes for a fresh one using each song's `source` and `source_id`.
"""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from .analysis import (PCAResult, choose_k, cluster_profiles, cluster_summary, describe_axis, draft_label, era,
                       era_association, kmeans, pick_k, run_pca, stability, standardize, typical_members,
                       usable_songs)
from .config import ANALYSIS_FEATURES
from .data import DATA, FEATURES, ROOT
from .matching import performers

SITE_DATA = ROOT / "site" / "data.json"
CLUSTER_LABELS = DATA / "cluster_labels.csv"   # your names for the clusters (blank = use the draft)


def load_cluster_labels(k: int) -> dict[int, str]:
    """Hand-written labels from data/cluster_labels.csv, by cluster number (1-based)."""
    if not CLUSTER_LABELS.exists():
        return {}
    t = pd.read_csv(CLUSTER_LABELS, dtype={"label": "string"})
    return {int(r.cluster): r.label for r in t.itertuples() if pd.notna(r.label) and str(r.label).strip()
            and 1 <= int(r.cluster) <= k}


def save_label_template(drafts: dict[int, str]) -> None:
    """Make sure data/cluster_labels.csv has a row per cluster, keeping any labels already written."""
    old = pd.read_csv(CLUSTER_LABELS, dtype={"label": "string"}) if CLUSTER_LABELS.exists() else None
    rows = []
    for c, draft in drafts.items():
        mine = None
        if old is not None and c in set(old["cluster"]):
            mine = old.loc[old["cluster"] == c, "label"].iloc[0]
        rows.append({"cluster": c, "label": mine if pd.notna(mine) else "", "draft (for reference)": draft})
    pd.DataFrame(rows).to_csv(CLUSTER_LABELS, index=False)


def _clean(v):
    """JSON-safe value: NaN/NA -> None, numpy numbers -> Python numbers."""
    if v is None or (not isinstance(v, str) and pd.isna(v)):
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating, float)):
        return round(float(v), 4)
    return v


def build(df: pd.DataFrame, z: pd.DataFrame, pca: PCAResult, scores: pd.DataFrame, k: int,
          labels: np.ndarray, summary: pd.DataFrame, profiles: pd.DataFrame, typical: dict[int, list],
          era_test: tuple, names: dict[int, str], drafts: dict[int, str]) -> dict:
    _, v, p = era_test
    fallback = bool(scores.loc[k, "weakest_cluster_stability"] < 0.75)
    return {
        "generated": date.today().isoformat(),
        "song_count": len(df),
        "features_used": list(z.columns),
        "map": {
            "axes": [
                {"name": pc, "share_of_variation": _clean(pca.explained[i]),
                 "summary": describe_axis(pca.loadings[pc]),
                 "loadings": {f: _clean(pca.loadings.loc[f, pc]) for f in pca.loadings.index}}
                for i, pc in enumerate(pca.loadings.columns)
            ],
        },
        "clustering": {
            "k": int(k),
            "chosen_by_fallback": fallback,
            "note": ("No number of groups gave clusters that are all stable; these are tendencies within a "
                     "continuous spread." if fallback else "Every cluster is at least fairly stable."),
            "k_scores": [{"k": int(kk), **{c: _clean(r[c]) for c in
                          ["silhouette", "no_structure_95", "weakest_cluster_stability", "beats_no_structure"]}}
                         for kk, r in scores.iterrows()],
            "era_test": {"cramers_v": _clean(v), "p_value": _clean(p), "songs_with_year": int(df["year"].notna().sum()),
                         "follows_era": bool(p < 0.05)},
        },
        "clusters": [
            {
                "id": c + 1,
                "label": names.get(c + 1) or drafts[c + 1],
                "draft_label": drafts[c + 1],
                "label_is_draft": not names.get(c + 1),
                "verdict": summary.iloc[c]["verdict"],
                "size": int(summary.iloc[c]["songs"]),
                "stability": _clean(summary.iloc[c]["stability"]),
                "silhouette": _clean(summary.iloc[c]["silhouette"]),
                "profile": {f: _clean(profiles.loc[c, f]) for f in profiles.columns},
                "typical": [df.loc[i, "track_id"] for i in typical[c]],
            }
            for c in range(k)
        ],
        "songs": [
            {
                "id": r["track_id"],
                "performer": performers(r["artist"])[0],
                "artists": r["artist"].split(";"),
                "title": r["title"],
                "year": _clean(r["year"]),
                "year_is_draft": None if pd.isna(r["year"]) else str(r.get("year_source", "")).startswith("draft"),
                "era": era(r["year"]),
                "album": _clean(r["album"]),
                "cover": _clean(r["cover"]),
                "spotify_url": r["spotify_url"],
                "preview": {"source": r["source"], "id": int(r["source_id"])},
                "notes": _clean(r.get("notes")),
                "x": _clean(pca.coords.loc[i, "PC1"]),
                "y": _clean(pca.coords.loc[i, "PC2"]),
                "cluster": int(labels[i]) + 1,
                "features": {f: _clean(r[f]) for f in FEATURES},
                "z": {f: _clean(z.loc[i, f]) for f in z.columns},
            }
            for i, r in df.iterrows()
        ],
    }


def write(data: dict, path: Path = SITE_DATA) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    return path


def main() -> None:
    from .features import load_dataset

    df, skipped = usable_songs(load_dataset())
    if len(skipped):
        print(f"Left out ({len(skipped)}): blank in a chosen feature")
    z = standardize(df)
    pca = run_pca(z)
    print("Choosing k (about a minute)...")
    scores = choose_k(z)
    k = pick_k(scores)
    if k is None:
        raise SystemExit("No k beats no-structure data; nothing to cluster. (The website needs clusters.)")
    labels = kmeans(z, k)
    summary = cluster_summary(z, labels, stability(z, labels))
    profiles = cluster_profiles(z, labels)
    drafts = {c + 1: draft_label(profiles, c) for c in range(k)}
    save_label_template(drafts)
    data = build(df, z, pca, scores, k, labels, summary, profiles, typical_members(z, labels),
                 era_association(labels, df["year"].map(era)), load_cluster_labels(k), drafts)
    path = write(data)
    print(f"Wrote {path.relative_to(ROOT)}: {len(df)} songs, {k} clusters")


if __name__ == "__main__":
    main()
