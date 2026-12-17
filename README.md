# Summertime Map

One song, many interpretations. This project takes a fixed list of recordings of
George Gershwin's "Summertime" and uses unsupervised learning to map how they
differ. The melody is the same in every version, so whatever separates them on
the map comes from how each artist performs it: tempo, energy, instrumentation,
mood.

**See the map: https://yezegeye.github.io/summertime-map/**

## Status (December 2026)

- **161 versions** in the song list; 159 have a preview and audio features (two
  still have no preview on Deezer or iTunes).
- **The analysis is running end to end** on all of them: PCA map, K-Means, and
  validity checks. With 159 versions it finds **two stable, well-separated
  groups**: subdued / sombre / quiet (100 versions) and energetic / bright / loud
  (59). With the first 59 versions there were no reliable groups, only five
  tendencies.
- **Website v1 is live**, updated automatically whenever `site/` changes on
  `main`. The [first version](https://yezegeye.github.io/summertime-map/versions/v1/)
  (59 songs, 5 clusters) is kept for comparison.
- **Website v2 plays the previews**: turn the sound on, then rest on a point (or a
  cover on the wall at the top) for a moment to hear its 30-second preview; click
  to keep it playing. The version card also has a play button, and the opening
  phrase at the top plays when clicked. The page also got a new look.
- **The playlist sync reads every track** through Spotify's Web API (before, only
  the first 100).

**Next:**

- Fill in recording years: only 33 of the 159 have one, so the "do the groups
  follow era?" check is weak for now.
- Fix the previews still matched to the wrong recording (three Nina Simone
  versions share one; Big Brother's Carousel Ballroom set uses a different 1968
  concert).
- Write my own names for the two clusters (`data/cluster_labels.csv`) and update
  the notebook's written observations, which describe the 59-song map.

## Plan

1. **Notebook** (`notebooks/summertime.ipynb`, done): load the audio features for each
   version, standardize them, run PCA to 2-D, cluster with K-Means, check how
   valid the clusters are (silhouette score, stability across resamples), and
   draft a description of each cluster.
2. **Export** (done): write songs, coordinates, clusters, album covers and preview links
   to one JSON file for the website.
3. **Website v1** (`site/`, live): a static, interactive map. Hover a point to see its
   album cover; read what each cluster might represent and how much to trust it.
4. **Website v2** (live): after one click to enable sound, hovering a point for about a
   second plays a 30-second preview. Preview links expire, so the page asks Deezer
   (JSONP) or iTunes for a fresh one each time.
5. **Later:** add more jazz standards, working toward
   [Playlist Cartographer](../playlist-cartographer).

## The song list

`data/songs.csv` has one row per recording:

| column        | example                                                   |
|---------------|-----------------------------------------------------------|
| `artist`      | Ella Fitzgerald & Louis Armstrong                         |
| `title`       | Summertime                                                |
| `year`        | 1957 (year the performance was recorded, not the reissue) |
| `year_source` | where the year came from, e.g. "draft - verify", "Discogs" |
| `spotify_url` | https://open.spotify.com/track/...                        |
| `notes`       | optional, e.g. "instrumental", "live"                     |

The Spotify link gives the track ID used to look up audio features.

Years can't be filled in automatically: streaming services and databases list the
date of whichever reissue or compilation a track is on now (a 1939 Sidney Bechet
recording shows up as "2026 Remaster"). So they are entered by hand. Year is not
used for clustering; it's used afterwards, to check whether the sound-based groups
line up with era.

### Choosing features and adding hand labels

`summertime/config.py` lists the features the analysis uses and explains each
choice. Three audio features are left out by default: liveness and speechiness
barely vary across these recordings, and instrumentalness misreads horn-led jazz
(Miles Davis, Charlie Parker and Sidney Bechet all score as "vocal").

To add a **hand-labelled feature** (say, `instrumental`):

1. Add a column with that name to `data/songs.csv` and fill it in: numbers, or
   yes/no (read as 1/0). The playlist sync keeps columns you add.
2. Either add the name to `ANALYSIS_FEATURES` in `config.py` to cluster on it, or
   use it only to check the clusters in step 7 of the notebook
   (`association(labels, df["instrumental"])`).

Songs with a blank in any chosen feature are left out of the analysis, and the
notebook lists them.

### Adding songs

1. Add them to the Spotify playlist, by hand or with
   `python -m summertime.add <track link> ...`, which adds the links to the end of
   the playlist (skipping any already there) and then runs the update below.

   The update reads the playlist through Spotify's Web API when it has a key, and
   otherwise through Spotify's public embed page, which **only shows the first 100
   tracks**. To read the whole playlist, create a free app at
   https://developer.spotify.com/dashboard (any name; redirect URI
   `http://127.0.0.1:8888/callback`, which isn't used) and put its keys in a `.env`
   file at the project root (git-ignored):

   ```
   SPOTIFY_CLIENT_ID=...
   SPOTIFY_CLIENT_SECRET=...
   ```

   The first run opens your browser to log in to Spotify (Spotify only lists a
   playlist's tracks to a logged-in user). The login is saved in
   `.spotify_token.json`, also git-ignored, so later runs don't ask again.
2. Run `python -m summertime.update`. It adds new tracks to `songs.csv` (rows
   you've edited are left alone; track IDs in `data/skip.txt` are never added),
   matches them to a preview on Deezer or iTunes, computes their audio features,
   and lists anything worth checking, such as a matched recording whose length
   differs from Spotify's.
3. Re-run the notebook.

To fix a wrong match, edit that row's `source` and `source_id` in
`data/matches.csv` and delete the song's row from `data/features.csv` so it is
re-analyzed.

### Naming the clusters

Notebook step 8 drafts a description of each cluster from its features and lists
its most typical songs. Write your own names in the `label` column of
`data/cluster_labels.csv` (blank rows use the draft) and re-run. The website shows
your labels; re-check them whenever the song list or features change, since the
clusters can change too.

## Where the data comes from

- **Song list:** my own Spotify playlist, read through Spotify's Web API (or its
  public embed page when no key is set). Other people's playlists and discussions
  that helped me find versions are credited in [CREDITS.md](CREDITS.md).
- **Previews and album covers:** Spotify no longer gives new apps preview clips,
  so these come from Deezer, or Apple's iTunes Search API when Deezer doesn't have
  a recording. Each song is matched by artist, title and length.
- **Audio features** (danceability, energy, valence, tempo, loudness,
  acousticness, instrumentalness, speechiness, liveness): computed from each
  30-second preview by [ReccoBeats](https://reccobeats.com)' audio-analysis
  endpoint, the same way for every song, so the map describes the excerpt rather
  than the whole track. (Spotify closed its own audio-features endpoint to new
  apps in November 2024, and ReccoBeats' full-track database covers only some of
  these recordings.)

## Project layout

```
data/
  songs.csv        the song list (the only file edited by hand)
  skip.txt         playlist tracks to leave out
  matches.csv      the Deezer/iTunes recording matched to each song
  features.csv     audio features per song
  cluster_labels.csv  your names for the clusters (blank = use the draft)
summertime/        Python package
  config.py        which features the analysis uses (edit here)
  data.py          paths, feature list, loading the song list
  playlist.py      reads the Spotify playlist
  matching.py      matches songs to Deezer/iTunes recordings
  features.py      previews -> audio features
  update.py        `python -m summertime.update`: all of the above in one go
  add.py           `python -m summertime.add`: adds songs to the playlist, then updates
  analysis.py      standardizing, PCA, K-Means, cluster checks and labels
  plots.py         the notebook's charts
  export.py        `python -m summertime.export`: writes site/data.json
notebooks/
  summertime.ipynb the analysis, step by step
tests/             tests for matching, playlist sync and the analysis
site/              the website: index.html, style.css, app.js, data.json
  versions/v1/     the first published version, kept as it was
.github/workflows/pages.yml  publishes site/ to GitHub Pages on every push to main
CREDITS.md         outside sources that helped me find versions
```

## Running locally

```bash
conda env create -f environment.yml
conda activate summertime
python -m summertime.update          # bring data up to date with the playlist
jupyter lab notebooks/summertime.ipynb
python -m summertime.export          # rebuild site/data.json without the notebook
python -m http.server -d site 8000   # view the website at http://localhost:8000
pytest                               # run the tests
```

The website is plain HTML, CSS and JavaScript in `site/` (no build step), reading
`site/data.json`. Add `#<spotify track id>` to open with that version selected.

After changing `app.js` or `style.css`, raise the `?v=` number where
`index.html` loads them, so browsers fetch the new file instead of a cached one.
