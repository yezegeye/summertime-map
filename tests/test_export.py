import pandas as pd

import summertime.export as export


def test_label_file_keeps_your_labels(tmp_path, monkeypatch):
    monkeypatch.setattr(export, "CLUSTER_LABELS", tmp_path / "cluster_labels.csv")
    export.save_label_template({1: "quiet", 2: "loud"})
    t = pd.read_csv(export.CLUSTER_LABELS, dtype={"label": "string"})
    t.loc[t.cluster == 2, "label"] = "The party versions"
    t.to_csv(export.CLUSTER_LABELS, index=False)

    export.save_label_template({1: "quiet, sombre", 2: "loud", 3: "fast"})   # re-run, now 3 clusters
    assert export.load_cluster_labels(3) == {2: "The party versions"}
    t = pd.read_csv(export.CLUSTER_LABELS)
    assert list(t.cluster) == [1, 2, 3] and t.loc[0, "draft (for reference)"] == "quiet, sombre"


def test_labels_for_clusters_that_no_longer_exist_are_ignored(tmp_path, monkeypatch):
    monkeypatch.setattr(export, "CLUSTER_LABELS", tmp_path / "cluster_labels.csv")
    pd.DataFrame({"cluster": [1, 4], "label": ["a", "d"]}).to_csv(export.CLUSTER_LABELS, index=False)
    assert export.load_cluster_labels(3) == {1: "a"}
