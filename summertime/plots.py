"""Charts for the notebook (the website draws its own)."""
from __future__ import annotations

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from .analysis import ERAS, PCAResult, describe_axis

# Light-mode chart tokens (blue ordinal ramp, steps 250 -> 700, oldest = lightest).
SURFACE, INK, INK_2, MUTED, GRID = "#fcfcfb", "#0b0b0b", "#52514e", "#898781", "#e1e0d9"
ERA_COLORS = dict(zip(ERAS, ["#86b6ef", "#5598e7", "#2a78d6", "#1c5cab", "#0d366b"]))


def short_name(artist: str) -> str:
    return artist.split(";")[0].replace("The ", "").replace("Big Brother & Holding Company", "Big Brother")


def pca_map(df: pd.DataFrame, pca: PCAResult, eras: pd.Series, n_labels: int = 16, arrows: int = 6):
    """Scatter of every version on PC1/PC2, coloured by era, with feature arrows (a biplot)."""
    fig, ax = plt.subplots(figsize=(11, 8.5), facecolor=SURFACE)
    ax.set_facecolor(SURFACE)
    x, y = pca.coords["PC1"], pca.coords["PC2"]

    unknown = eras == "unknown"
    ax.scatter(x[unknown], y[unknown], s=70, facecolors=SURFACE, edgecolors=MUTED, linewidths=1.5,
               label="year unknown", zorder=3)
    for name in ERAS:
        m = eras == name
        if m.any():
            ax.scatter(x[m], y[m], s=80, color=ERA_COLORS[name], edgecolors=SURFACE, linewidths=2,
                       label=name, zorder=4)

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
    ax.set_title(f"{len(df)} versions of “Summertime”, mapped by how they sound", loc="left", color=INK, fontsize=14, pad=12)
    ax.axhline(0, color=GRID, lw=1, zorder=1)
    ax.axvline(0, color=GRID, lw=1, zorder=1)
    for side in ax.spines.values():
        side.set_color(GRID)
    ax.tick_params(colors=MUTED)
    ax.legend(title="recorded", frameon=False, loc="upper left", bbox_to_anchor=(1.01, 1), labelcolor=INK_2)
    fig.tight_layout()
    return fig, ax
