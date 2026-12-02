"""Add new tracks from the Spotify playlist to data/songs.csv.

With SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET set (in the environment or in a
git-ignored .env file at the project root), the playlist is read through Spotify's
Web API, which returns every track. Spotify only lists a playlist's tracks to a
logged-in user, so the first run opens the browser to log in once; the login is
saved in .spotify_token.json (git-ignored). Without the keys it falls back to the
public embed page, which needs no key but only ever shows the first 100 tracks.

Existing rows, including any year or notes filled in by hand, are left alone, and
track IDs in data/skip.txt are never added.
"""
from __future__ import annotations

import json
import os
import re
import secrets
import time
import webbrowser
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

import httpx
import pandas as pd

from .data import ROOT, SONG_COLUMNS, SONGS, load_skip, spotify_id

DEFAULT_PLAYLIST = "3VVoHV6zHfcoJvqrtGrcED"
EMBED_LIMIT = 100   # the embed page never lists more tracks than this


def api_credentials() -> tuple[str, str] | None:
    """SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET from the environment, else from .env."""
    env = dict(os.environ)
    dotenv = ROOT / ".env"
    if dotenv.exists():
        for line in dotenv.read_text().splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.strip().startswith("#"):
                env.setdefault(key.strip(), value.strip().strip("'\""))
    cid, secret = env.get("SPOTIFY_CLIENT_ID"), env.get("SPOTIFY_CLIENT_SECRET")
    return (cid, secret) if cid and secret else None


# Read the playlist, and add songs to it (`python -m summertime.add`).
SCOPES = "playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private"
REDIRECT_URI = "http://127.0.0.1:8888/callback"   # must match the app's redirect URI
TOKEN_URL = "https://accounts.spotify.com/api/token"
TOKEN_CACHE = ROOT / ".spotify_token.json"         # git-ignored; holds the login, not the app keys


def _wait_for_login(client_id: str) -> str:
    """Open Spotify's consent page in the browser; return the code it redirects back with."""
    state = secrets.token_urlsafe(16)
    auth_url = "https://accounts.spotify.com/authorize?" + urlencode({
        "client_id": client_id, "response_type": "code", "redirect_uri": REDIRECT_URI,
        "scope": SCOPES, "state": state,
    })
    result: dict[str, str] = {}

    class Callback(BaseHTTPRequestHandler):
        def do_GET(self):
            query = parse_qs(urlparse(self.path).query)
            if query.get("state", [""])[0] == state:
                result.update({k: v[0] for k, v in query.items()})
            ok = "code" in result
            self.send_response(200 if ok else 400)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write("Logged in. You can close this tab.".encode() if ok
                             else f"Spotify login failed: {result.get('error', 'unknown error')}".encode())

        def log_message(self, *args):   # keep the terminal quiet
            pass

    url = urlparse(REDIRECT_URI)
    with HTTPServer((url.hostname, url.port), Callback) as server:
        print("Opening Spotify in your browser to log in (only needed once)...")
        print(f"If it doesn't open, visit:\n  {auth_url}")
        webbrowser.open(auth_url)
        server.timeout = 5
        deadline = time.monotonic() + 300
        while not result and time.monotonic() < deadline:
            server.handle_request()
    if "code" not in result:
        raise RuntimeError(f"Spotify login failed: {result.get('error', 'no code returned')}")
    return result["code"]


def _request_token(http: httpx.Client, client_id: str, client_secret: str, data: dict) -> dict:
    r = http.post(TOKEN_URL, data=data, auth=(client_id, client_secret))
    r.raise_for_status()
    return r.json()


def _save_login(refresh_token: str) -> None:
    TOKEN_CACHE.write_text(json.dumps({"refresh_token": refresh_token, "scope": SCOPES}))
    TOKEN_CACHE.chmod(0o600)


def user_access_token(http: httpx.Client, client_id: str, client_secret: str) -> str:
    """An access token for the logged-in user: refreshed from the saved login when there is
    one, otherwise by logging in through the browser (once, and again if SCOPES grows)."""
    saved = json.loads(TOKEN_CACHE.read_text()) if TOKEN_CACHE.exists() else {}
    if saved.get("refresh_token") and set(SCOPES.split()) <= set(saved.get("scope", "").split()):
        try:
            tok = _request_token(http, client_id, client_secret,
                                 {"grant_type": "refresh_token", "refresh_token": saved["refresh_token"]})
            if tok.get("refresh_token"):   # Spotify sometimes rotates it
                _save_login(tok["refresh_token"])
            return tok["access_token"]
        except httpx.HTTPStatusError:
            pass   # login revoked or expired: log in again
    code = _wait_for_login(client_id)
    tok = _request_token(http, client_id, client_secret,
                         {"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT_URI})
    _save_login(tok["refresh_token"])
    return tok["access_token"]


def api_tracks(http: httpx.Client, playlist_id: str) -> list[dict]:
    """Every track in the playlist, following Spotify's pages of 100. `http` must already
    carry the user's access token."""
    url, params = f"https://api.spotify.com/v1/playlists/{playlist_id}/items", {"limit": 100}
    tracks = []
    while url:
        r = http.get(url, params=params)
        r.raise_for_status()
        page = r.json()
        for entry in page["items"]:
            t = entry.get("item") or entry.get("track")   # newer responses call it "item"
            if t and t.get("type") == "track" and t.get("id"):
                tracks.append({
                    "artist": ";".join(a["name"] for a in t["artists"]),
                    "title": t["name"],
                    "duration_s": round(t["duration_ms"] / 1000),
                    "spotify_url": "https://open.spotify.com/track/" + t["id"],
                })
        url, params = page.get("next"), None   # `next` already carries the query
    return tracks


def all_playlist_tracks(playlist_id: str, client_id: str, client_secret: str) -> list[dict]:
    with httpx.Client(timeout=20) as http:
        http.headers["Authorization"] = f"Bearer {user_access_token(http, client_id, client_secret)}"
        return api_tracks(http, playlist_id)


def add_to_playlist(playlist_id: str, track_ids: list[str], client_id: str, client_secret: str) -> list[str]:
    """Append tracks to the end of the playlist, leaving out any already in it.
    Returns the IDs that were added."""
    with httpx.Client(timeout=20) as http:
        http.headers["Authorization"] = f"Bearer {user_access_token(http, client_id, client_secret)}"
        have = {spotify_id(t["spotify_url"]) for t in api_tracks(http, playlist_id)}
        todo = list(dict.fromkeys(t for t in track_ids if t not in have))
        for i in range(0, len(todo), 100):   # Spotify takes up to 100 per request
            r = http.post(f"https://api.spotify.com/v1/playlists/{playlist_id}/items",
                          json={"uris": [f"spotify:track:{t}" for t in todo[i:i + 100]]})
            r.raise_for_status()
    return todo


def fetch_once(http: httpx.Client, playlist_id: str) -> list[dict]:
    r = http.get(f"https://open.spotify.com/embed/playlist/{playlist_id}")
    r.raise_for_status()
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', r.text, re.S)
    if not m:
        raise RuntimeError("Couldn't read the playlist page (Spotify may have changed its layout).")
    entity = json.loads(m.group(1))["props"]["pageProps"]["state"]["data"]["entity"]
    return [
        {
            # Artists are separated by a comma plus a (sometimes non-breaking) space.
            "artist": re.sub(r",\s*", ";", t["subtitle"]),
            "title": t["title"],
            "duration_s": round(t["duration"] / 1000),
            "spotify_url": "https://open.spotify.com/track/" + t["uri"].rsplit(":", 1)[-1],
        }
        for t in entity.get("trackList", [])
        if t.get("uri", "").startswith("spotify:track:")
    ]


def playlist_tracks(playlist_id: str, attempts: int = 6) -> tuple[list[dict], list[int]]:
    """The playlist's tracks, plus the track counts of every version Spotify returned.

    Spotify serves the embed page from caches that can be hours out of date: requests
    a few seconds apart have returned 12, 35, 56 and 60 tracks for the same playlist.
    So the page is fetched several times and the largest version is used, which is the
    newest one as long as songs are only being added. (To drop a song, use skip.txt.)
    """
    versions = []
    with httpx.Client(headers={"User-Agent": "Mozilla/5.0"}, follow_redirects=True, timeout=20) as http:
        for i in range(attempts):
            versions.append(fetch_once(http, playlist_id))
            if i < attempts - 1:
                time.sleep(0.5)
    return max(versions, key=len), [len(v) for v in versions]


@dataclass
class SyncResult:
    in_playlist: int
    versions_seen: list[int]   # track counts Spotify returned across attempts
    added: list[str]
    gone: list[str]   # in songs.csv but no longer in the playlist (left in place)
    source: str = "api"   # "api" or "embed"
    truncated: bool = False   # embed page hit its 100-track limit; later tracks weren't seen


def add_new_tracks(songs: pd.DataFrame, tracks: list[dict], skip: set[str]) -> tuple[pd.DataFrame, list[dict]]:
    """Append playlist tracks not yet in `songs` (and not skipped). Every existing row and
    column is kept as is, including columns added by hand (e.g. a hand label)."""
    have = set(songs["spotify_url"].map(spotify_id))
    new = [t for t in tracks if spotify_id(t["spotify_url"]) not in have | skip]
    if not new:
        return songs, []
    extra = [c for c in songs.columns if c not in SONG_COLUMNS]
    merged = pd.concat([songs, pd.DataFrame(new)], ignore_index=True)
    return merged.reindex(columns=SONG_COLUMNS + extra), new


def sync(playlist_id: str = DEFAULT_PLAYLIST) -> SyncResult:
    if SONGS.exists():
        songs = pd.read_csv(SONGS, dtype={"year": "Int64"}, keep_default_na=True)
    else:
        songs = pd.DataFrame(columns=SONG_COLUMNS)
    creds = api_credentials()
    tracks = None
    if creds:
        try:
            tracks = all_playlist_tracks(playlist_id, *creds)
            versions_seen, source = [len(tracks)], "api"
        except httpx.HTTPStatusError as e:
            # Spotify only lists tracks of playlists you own or collaborate on.
            if e.response.status_code != 403:
                raise
    if tracks is None:
        tracks, versions_seen = playlist_tracks(playlist_id)
        source = "embed"
    truncated = source == "embed" and len(tracks) >= EMBED_LIMIT
    songs, new = add_new_tracks(songs, tracks, load_skip())
    if new:
        songs.to_csv(SONGS, index=False)

    # With a cut-off list we can't tell a removed song from one past track 100.
    in_playlist = {spotify_id(t["spotify_url"]) for t in tracks}
    gone = songs.iloc[0:0] if truncated else songs[~songs["spotify_url"].map(spotify_id).isin(in_playlist)]
    return SyncResult(
        in_playlist=len(tracks),
        versions_seen=versions_seen,
        added=[f"{t['artist']} - {t['title']}" for t in new],
        gone=[f"{r.artist} - {r.title}" for r in gone.itertuples()],
        source=source,
        truncated=truncated,
    )
