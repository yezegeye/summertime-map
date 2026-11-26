"""Which features the analysis uses. This is the one place to change them.

AUDIO FEATURES (computed from each preview; see summertime/features.py):
    danceability, energy, valence, tempo, loudness, acousticness,
    instrumentalness, speechiness, liveness

    Left out by default, and why:
    - liveness, speechiness: barely vary across these recordings (every clip reads as a
      sung studio take), and standardizing would blow their noise up to full weight.
    - instrumentalness: wrong for horn-led jazz. The model hears a lead trumpet or sax as
      a voice: Miles Davis, Charlie Parker, Stan Getz and Sidney Bechet all score as
      vocal. It gets keyboard/guitar instrumentals right, so it's half reliable at best,
      and with it in, the clusters partly reflect the model's mistakes.
    To put one back, add its name to ANALYSIS_FEATURES.

HAND-LABELLED FEATURES:
    1. Add a column to data/songs.csv, e.g. `instrumental`, and fill it in per song.
       Values can be numbers, or yes/no (read as 1/0). The playlist sync keeps any
       column you add.
    2. Add the column name to ANALYSIS_FEATURES to cluster on it, or leave it out and use
       it only to *check* the clusters (notebook step 7: "does X explain the groups?").
    Songs with the column still blank are left out of the analysis (the notebook lists
    them), so label every song before relying on the results.
    Note: a yes/no column separates songs sharply, so as a clustering feature it tends
    to dominate K-Means (groups become "yes vs. no"). Using it as a check is often better.
"""

ANALYSIS_FEATURES = ["danceability", "energy", "valence", "tempo", "loudness", "acousticness"]

# Plain words used when describing clusters: feature -> (word if above average, word if below).
# Add an entry when you add a hand-labelled feature; otherwise "high X" / "low X" is used.
FEATURE_WORDS = {
    "energy": ("energetic", "subdued"),
    "loudness": ("loud", "quiet"),
    "valence": ("bright, happy-sounding", "sombre"),
    "danceability": ("steady, danceable groove", "loose, free-flowing rhythm"),
    "tempo": ("fast", "slow"),
    "acousticness": ("acoustic", "electric / produced"),
    "instrumentalness": ("instrumental-sounding", "vocal-led"),
    "instrumental": ("instrumental", "sung"),
}
