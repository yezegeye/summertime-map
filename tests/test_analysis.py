"""The clustering checks should find groups that exist, and refuse to find groups that don't."""
import numpy as np
import pandas as pd

from summertime.analysis import choose_k, era, era_association, kmeans, pick_k, stability, standardize

FEATS = ["energy", "a", "b", "c"]


def frame(X):
    return pd.DataFrame(X, columns=FEATS)


def blobs(centres, per=20, spread=0.5, seed=0):
    rng = np.random.default_rng(seed)
    return frame(np.vstack([rng.normal(c, spread, size=(per, len(FEATS))) for c in centres]))


def test_finds_three_real_groups():
    z = blobs([[0, 0, 0, 0], [5, 5, 0, 0], [0, 5, 5, 5]])
    scores = choose_k(z, ks=range(2, 6), n_null=40, n_boot=40)
    assert pick_k(scores) == 3
    assert stability(z, kmeans(z, 3), n_boot=40).min() > 0.9


def test_refuses_to_find_groups_in_one_blob():
    rng = np.random.default_rng(1)
    z = frame(rng.multivariate_normal(np.zeros(4), np.eye(4) + 0.5, size=60))
    assert pick_k(choose_k(z, ks=range(2, 6), n_null=40, n_boot=40)) is None


def test_clusters_numbered_from_lowest_energy():
    z = blobs([[6, 0, 0, 0], [-6, 0, 0, 0], [0, 0, 0, 0]])
    labels = kmeans(z, 3)
    means = z.groupby(labels)["energy"].mean()
    assert list(means.index) == [0, 1, 2] and means.is_monotonic_increasing


def test_standardize_gives_mean_0_sd_1():
    rng = np.random.default_rng(2)
    df = pd.DataFrame({"tempo": rng.normal(120, 20, 50), "energy": rng.uniform(0, 1, 50)})
    z = standardize(df, ["tempo", "energy"])
    assert np.allclose(z.mean(), 0) and np.allclose(z.std(ddof=0), 1)


def test_era_association_detects_a_perfect_link_and_ignores_unknowns():
    labels = np.array([0] * 10 + [1] * 10 + [0, 1])
    eras = pd.Series(["1950s"] * 10 + ["2000s+"] * 10 + ["unknown", "unknown"])
    _, v, p = era_association(labels, eras, n_perm=500)
    assert v > 0.99 and p < 0.01


def test_era_bins():
    assert era(1935) == "1930s–40s" and era(1969) == "1960s" and era(1988) == "1970s–90s"
    assert era(pd.NA) == "unknown"


def test_hand_labels_yes_no_and_blanks():
    from summertime.analysis import feature_values, usable_songs
    df = pd.DataFrame({"energy": [0.2, 0.8, 0.5], "instrumental": ["yes", "No", None]})
    vals = feature_values(df, ["energy", "instrumental"])
    assert vals["instrumental"].tolist()[:2] == [1.0, 0.0] and pd.isna(vals["instrumental"].iloc[2])
    ok, skipped = usable_songs(df, ["energy", "instrumental"])
    assert len(ok) == 2 and len(skipped) == 1


def test_hand_label_typos_are_caught():
    import pytest
    from summertime.analysis import feature_values
    with pytest.raises(ValueError, match="maybe"):
        feature_values(pd.DataFrame({"instrumental": ["yes", "maybe"]}), ["instrumental"])


def test_draft_labels_never_identical():
    from summertime.analysis import draft_label
    profiles = pd.DataFrame({"energy": [0.7, 2.0, -1.0], "loudness": [0.7, 0.8, -1.2],
                             "danceability": [-0.5, 1.2, 0.0]})
    labels = [draft_label(profiles, c) for c in profiles.index]
    assert len(set(labels)) == 3
    assert labels[1].startswith("very energetic")
