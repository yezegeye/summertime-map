import pandas as pd

from summertime.playlist import add_new_tracks

URL = "https://open.spotify.com/track/{}"
A, B, C = "A" * 22, "B" * 22, "C" * 22


def track(tid, artist="X"):
    return {"artist": artist, "title": "Summertime", "duration_s": 180, "spotify_url": URL.format(tid)}


def test_keeps_hand_added_columns_and_edits():
    songs = pd.DataFrame([{**track(A), "year": 1957, "year_source": "Discogs", "notes": "checked",
                           "instrumental": "no"}])
    merged, new = add_new_tracks(songs, [track(A), track(B)], skip=set())
    assert [t["spotify_url"] for t in new] == [URL.format(B)]
    assert "instrumental" in merged.columns
    first = merged.iloc[0]
    assert (first["year"], first["year_source"], first["notes"], first["instrumental"]) == (1957, "Discogs", "checked", "no")
    assert pd.isna(merged.iloc[1]["instrumental"])   # new song: label still to fill in


def test_skip_list_and_no_change():
    songs = pd.DataFrame([track(A)])
    merged, new = add_new_tracks(songs, [track(A), track(C)], skip={C})
    assert new == [] and merged is songs
