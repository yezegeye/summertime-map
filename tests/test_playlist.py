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


def test_api_tracks_follows_pages_and_skips_non_tracks():
    import httpx
    from summertime.playlist import api_tracks

    def song(tid, name):
        return {"id": tid, "type": "track", "name": name, "duration_ms": 181_400,
                "artists": [{"name": "Ella Fitzgerald"}, {"name": "Louis Armstrong"}]}

    pages = {
        # Newer responses put the track under "item", older ones under "track".
        "first": {"items": [{"item": song(A, "Summertime")}, {"item": None},
                            {"item": {"id": C, "type": "episode", "name": "x", "duration_ms": 1, "artists": []}}],
                  "next": "https://api.spotify.com/v1/next-page"},
        "second": {"items": [{"track": song(B, "Summertime (live)")}], "next": None},
    }

    def handler(request):
        assert request.headers["Authorization"] == "Bearer t"
        return httpx.Response(200, json=pages["second" if "next-page" in str(request.url) else "first"])

    with httpx.Client(transport=httpx.MockTransport(handler), headers={"Authorization": "Bearer t"}) as http:
        tracks = api_tracks(http, "P" * 22)
    assert tracks == [
        {"artist": "Ella Fitzgerald;Louis Armstrong", "title": "Summertime", "duration_s": 181,
         "spotify_url": URL.format(A)},
        {"artist": "Ella Fitzgerald;Louis Armstrong", "title": "Summertime (live)", "duration_s": 181,
         "spotify_url": URL.format(B)},
    ]
