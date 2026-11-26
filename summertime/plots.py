"""Charts for the notebook (the website draws its own)."""
from __future__ import annotations

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from .analysis import ERAS, PCAResult, describe_axis

# Light-mode chart tokens (blue ordinal ramp, steps 250 -> 700, oldest = lightest).
SURFACE, INK, INK_2, MUTED, GRID = "#fcfcfb", "#0b0b0b", "#52514e", "#898781", "#e1e0d9"
ERA_COLORS = dict(zip(ERAS, ["#86b6ef", "#5598e7", "#2a78d6", "#1c5cab", "#0d366b"]))
# Categorical palette in fixed order. Only the first three stay distinguishable for every
# pair in a scatter plot (including for colour-blind readers), so each cluster also gets
# its own marker shape: identity never rests on colour alone.
CLUSTER_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"]
CLUSTER_MARKERS = ["o", "s", "^", "D", "v", "P", "X", "*"]


def short_name(artist: str) -> str:
    """First performer (never the composer), shortened for a chart label."""
    from .matching import performers
    name = performers(artist)[0]
    return {"Big Brother & The Holding Company": "Big Brother & Janis Joplin",
            "Me First and the Gimme Gimmes": "Me First & the Gimme Gimmes"}.get(name, name)


def pca_map(df: pd.DataFrame, pca: PCAResult, groups: pd.Series, colors: dict[str, str],
            legend_title: str, title: str | None = None, n_labels: int = 16, arrows: int = 6,
            markers: dict[str, str] | None = None):
    """Scatter of every version on PC1/PC2 with feature arrows (a biplot).

    `groups` gives each song's group (an era, a cluster...), drawn in `colors[group]`;
    songs whose group isn't in `colors` are drawn as hollow grey circles ("unknown").
    """
    fig, ax = plt.subplots(figsize=(11, 8.5), facecolor=SURFACE)
    ax.set_facecolor(SURFACE)
    x, y = pca.coords["PC1"], pca.coords["PC2"]
    groups = pd.Series(groups, index=x.index)

    unknown = ~groups.isin(list(colors))
    if unknown.any():
        ax.scatter(x[unknown], y[unknown], s=70, facecolors=SURFACE, edgecolors=MUTED, linewidths=1.5,
                   label="unknown", zorder=3)
    for name, color in colors.items():
        m = groups == name
        if m.any():
            ax.scatter(x[m], y[m], s=80, color=color, edgecolors=SURFACE, linewidths=2,
                       marker=(markers or {}).get(name, "o"), label=name, zorder=4)

    # Label the versions farthest from the centre, skipping any whose label would land on
    # one already placed; the rest stay unlabelled to avoid clutter.
    xspan, yspan = np.ptp(x), np.ptp(y)
    placed = []
    for i in np.hypot(x, y).sort_values(ascending=False).index:
        if len(placed) == n_labels:
            break
        name = short_name(df.loc[i, "artist"])
        # Approximate label box in data units: starts just right of the point.
        box = (x[i], x[i] + 0.0105 * xspan * len(name), y[i], y[i] + 0.035 * yspan)
        if any(box[0] < b[1] and b[0] < box[1] and box[2] < b[3] and b[2] < box[3] for b in placed):
            continue
        placed.append(box)
        ax.annotate(name, (x[i], y[i]), xytext=(6, 4), textcoords="offset points",
                    fontsize=9, color=INK_2, zorder=5)

    # Feature arrows: direction a song moves when that feature goes up. Scaled so the
    # longest arrow fits inside the data on every side.
    L = pca.loadings[["PC1", "PC2"]]
    length = np.hypot(L["PC1"], L["PC2"])
    scale = 0.75 * min(x.max(), -x.min(), y.max(), -y.min()) / length.max()
    strongest = length.sort_values(ascending=False).index[:arrows]
    angle = np.degrees(np.arctan2(L["PC2"], L["PC1"]))
    labelled = []   # arrows within 10 degrees of each other share one label
    for f in strongest:
        dx, dy = L.loc[f, "PC1"] * scale, L.loc[f, "PC2"] * scale
        ax.annotate("", (dx, dy), (0, 0), arrowprops=dict(arrowstyle="->", color=MUTED, lw=1.2), zorder=2)
        twin = next((g for g in labelled if abs(angle[g[0]] - angle[f]) < 10), None)
        if twin:
            twin.append(f)
        else:
            labelled.append([f])
    for group in labelled:
        f = max(group, key=lambda g: length[g])
        dx, dy = L.loc[f, "PC1"] * scale, L.loc[f, "PC2"] * scale
        ax.text(dx * 1.12, dy * 1.12, " / ".join(group), color=MUTED, fontsize=9, ha="center", va="center",
                style="italic", zorder=2)

    ev = pca.explained
    ax.set_xlabel(f"PC1 ({ev[0]:.0%} of variation): {describe_axis(pca.loadings['PC1'])}", color=INK_2)
    ax.set_ylabel(f"PC2 ({ev[1]:.0%} of variation): {describe_axis(pca.loadings['PC2'])}", color=INK_2)
    ax.set_title(title or f"{len(df)} versions of “Summertime”, mapped by how they sound",
                 loc="left", color=INK, fontsize=14, pad=12)
    ax.axhline(0, color=GRID, lw=1, zorder=1)
    ax.axvline(0, color=GRID, lw=1, zorder=1)
    for side in ax.spines.values():
        side.set_color(GRID)
    ax.tick_params(colors=MUTED)
    ax.legend(title=legend_title, frameon=False, loc="upper left", bbox_to_anchor=(1.01, 1), labelcolor=INK_2)
    fig.tight_layout()
    return fig, ax


def era_map(df, pca, eras):
    return pca_map(df, pca, eras, ERA_COLORS, legend_title="recorded")


def cluster_map(df, pca, labels, names: list[str]):
    groups = pd.Series([names[l] for l in labels])
    colors = dict(zip(names, CLUSTER_COLORS))
    return pca_map(df, pca, groups, colors, legend_title="cluster",
                   title=f"{len(df)} versions of “Summertime”, grouped by K-Means",
                   markers=dict(zip(names, CLUSTER_MARKERS)))


def k_choice_chart(scores: pd.DataFrame):
    """Silhouette per k against the range a cluster-free blob reaches."""
    fig, ax = plt.subplots(figsize=(8, 4.5), facecolor=SURFACE)
    ax.set_facecolor(SURFACE)
    k = scores.index.to_numpy()
    ax.fill_between(k, scores["no_structure_mean"], scores["no_structure_95"], color=GRID, lw=0,
                    label="no-structure data (mean to 95th percentile)")
    ax.plot(k, scores["silhouette"], color=CLUSTER_COLORS[0], lw=2, marker="o", ms=8,
            markeredgecolor=SURFACE, markeredgewidth=2, label="these songs", zorder=3)
    for kk, row in scores.iterrows():
        ax.annotate(f"{row['silhouette']:.2f}", (kk, row["silhouette"]), xytext=(0, 9),
                    textcoords="offset points", ha="center", fontsize=9, color=INK_2)
    ax.set_xticks(k)
    ax.set_xlabel("number of clusters (k)", color=INK_2)
    ax.set_ylabel("silhouette score (higher = better separated)", color=INK_2)
    ax.set_title("Which k shows real groups? Only where the line clears the grey band", loc="left",
                 color=INK, fontsize=12, pad=10)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.tick_params(colors=MUTED)
    ax.grid(axis="y", color=GRID, lw=0.8)
    ax.set_axisbelow(True)
    ax.legend(frameon=False, labelcolor=INK_2, loc="upper right")
    fig.tight_layout()
    return fig, ax


def profile_chart(profiles: pd.DataFrame, names: list[str]):
    """One panel per cluster: how far its average sits above/below the average version, per feature."""
    k, feats = len(profiles), list(profiles.columns)
    order = profiles.abs().max().sort_values().index            # most distinguishing features on top
    cols = min(k, 3)
    rows = int(np.ceil(k / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(4.2 * cols, 4.0 * rows), sharey=True, facecolor=SURFACE,
                             squeeze=False)
    for ax in axes.flat[k:]:
        ax.set_visible(False)
    lim = np.ceil(profiles.abs().to_numpy().max() * 2) / 2 + 0.25
    for ax, (c, row), name, color in zip(axes.flat, profiles.iterrows(), names, CLUSTER_COLORS):
        ax.set_facecolor(SURFACE)
        vals = row[order]
        ax.barh(range(len(feats)), vals, height=0.6, color=color, zorder=3)
        ax.axvline(0, color="#c3c2b7", lw=1, zorder=2)
        for y, v in enumerate(vals):
            ax.text(v + (0.06 if v >= 0 else -0.06), y, f"{v:+.1f}", va="center",
                    ha="left" if v >= 0 else "right", fontsize=8.5, color=INK_2, zorder=4)
        ax.set_xlim(-lim, lim)
        ax.set_yticks(range(len(feats)), order, color=INK_2)
        ax.set_title(name, loc="left", color=INK, fontsize=11)
        ax.grid(axis="x", color=GRID, lw=0.8, zorder=1)
        ax.tick_params(colors=MUTED, length=0)
        for side in ax.spines.values():
            side.set_visible(False)
        ax.set_xlabel("SDs from the average version", color=MUTED, fontsize=9)
    fig.suptitle("What sets each cluster apart", x=0.01, ha="left", color=INK, fontsize=13)
    fig.tight_layout()
    return fig, axes
