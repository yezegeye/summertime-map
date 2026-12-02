"""Add songs to your Spotify playlist, then bring the data up to date:

    python -m summertime.add <track link> [<track link> ...]

Takes Spotify track links (or IDs), adds the ones not already in the playlist to the
end of it, and runs the update so they land in data/songs.csv with audio features.
Needs the Spotify keys in .env (see README); the first run asks you to log in.
"""
from __future__ import annotations

import re
import sys

from . import update
from .playlist import DEFAULT_PLAYLIST, add_to_playlist, api_credentials


def main(argv: list[str]) -> None:
    if not argv:
        sys.exit(__doc__)
    creds = api_credentials()
    if not creds:
        sys.exit("Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env first (see README).")
    ids = []
    for arg in argv:
        m = re.search(r"([A-Za-z0-9]{22})", arg)
        if not m:
            sys.exit(f"Not a Spotify track link or ID: {arg}")
        ids.append(m.group(1))
    added = add_to_playlist(DEFAULT_PLAYLIST, ids, *creds)
    print(f"Added {len(added)} track(s) to the playlist"
          + (f" ({len(ids) - len(added)} were already in it)" if len(added) < len(ids) else "") + "\n")
    update.main([])


if __name__ == "__main__":
    main(sys.argv[1:])
