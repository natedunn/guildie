#!/usr/bin/env python3
"""Guild map art (routes/g/$region/$slug/map.tsx), one image per tab of
WORLD_MAPS in convex/shared/worldMap.ts, from WoW: Forever's game files (via
wago.tools):

- maps/azeroth.webp: the game's whole Azeroth map, with the continents' own
  maps (Kalimdor, Eastern Kingdoms) laid over it so every zone has its
  border; the Azeroth map has none. Each continent goes exactly where the
  game puts it (UiMapAssignment), and only its land (plus coast and name) is
  laid over: the land is the saturated paint inside the continent's zones,
  kept where it's joined to a zone's middle.
- maps/zephras-isle.webp: Zephras Isle's own map, as in game.

Each source map is 4x3 tiles of 256 px, of which the game shows the top-left
1002x668; the addon's positions (0-1) are relative to that. Run with
--dry-run, then copy the PLACES it prints into worldMap.ts if they changed.

The art is Blizzard's; it's kept out of the repository and served from R2
(the bucket behind assets.guildie.club). The page credits it.

Needs Pillow (reads BLP) and Wrangler logged in to the account with the
bucket:

    python3 -m venv /tmp/art && /tmp/art/bin/pip install pillow
    CLOUDFLARE_ACCOUNT_ID=<account> /tmp/art/bin/python apps/web/scripts/world-map-art.py [--dry-run]
"""

import csv
import io
import json
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

AZEROTH = 947
CONTINENTS = [1414, 1415]  # Kalimdor, Eastern Kingdoms
ZEPHRAS_ISLE = 2521
# Where each continent map's name is painted (on its 1002x668), kept with the land.
LABELS = {1414: (350, 322, 645, 365), 1415: (330, 360, 665, 450)}
LAND_SATURATION = 130  # 0-255: land is painted, sea and parchment are greyer
SCALE = 1.5  # the Azeroth image, over the game's 1002x668
BUCKET = "guildie-assets"
WIDTH, HEIGHT, TILE = 1002, 668, 256
USER_AGENT = "Guildie world map art (https://github.com/natedunn/guildie)"
CACHE = Path(tempfile.gettempdir()) / "guildie-map-tiles"


def get(url):
    for attempt in range(5):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                return res.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
        except (TimeoutError, socket.timeout, urllib.error.URLError):
            if attempt == 4:
                raise
        time.sleep(5 * (attempt + 1))


def table(name, build):
    text = get(f"https://wago.tools/db2/{name}/csv?build={build}").decode("utf-8")
    return list(csv.DictReader(io.StringIO(text)))


def game_file(file_id):
    """A game file by id, kept between runs (wago.tools limits how often we ask)."""
    path = CACHE / f"{file_id}.blp"
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        path.write_bytes(get(f"https://wago.tools/api/casc/{file_id}?download&branch=wowf"))
    return path.read_bytes()


class Game:
    def __init__(self):
        build = json.loads(get("https://wago.tools/api/builds"))["wowf"][0]["version"]
        self.art_of = {int(r["UiMapID"]): r["UiMapArtID"] for r in table("UiMapXMapArt", build)}
        self.tiles = table("UiMapArtTile", build)
        self.maps = {int(r["ID"]): r for r in table("UiMap", build)}
        self.assignments = {}
        for r in table("UiMapAssignment", build):
            self.assignments.setdefault(int(r["UiMapID"]), []).append(r)

    def image(self, ui_map):
        """A map's art as the game shows it: 1002x668."""
        art = self.art_of[ui_map]
        mine = [t for t in self.tiles if t["UiMapArtID"] == art and t["LayerIndex"] == "0"]
        rows = max(int(t["RowIndex"]) for t in mine) + 1
        cols = max(int(t["ColIndex"]) for t in mine) + 1
        sheet = Image.new("RGB", (cols * TILE, rows * TILE))
        for t in mine:
            tile = Image.open(io.BytesIO(game_file(t["FileDataID"]))).convert("RGB")
            sheet.paste(tile.resize((TILE, TILE)), (int(t["ColIndex"]) * TILE, int(t["RowIndex"]) * TILE))
        return sheet.crop((0, 0, WIDTH, HEIGHT))

    def rect(self, child, parent):
        """Where a map sits on another (same world), as (left, top, right, bottom) from 0 to 1; None if not on it."""
        c = self.assignments[child][0]
        p = next((r for r in self.assignments.get(parent, []) if r["MapID"] == c["MapID"]), None)
        if not p:
            return None
        f = lambda r, k: float(r[k])  # noqa: E731

        # The game's maps run x along the world's -Y and y along its -X.
        def on_parent(wx, wy):
            u = f(p, "UiMin_0") + (f(p, "Region_4") - wy) / (f(p, "Region_4") - f(p, "Region_1")) * (
                f(p, "UiMax_0") - f(p, "UiMin_0")
            )
            v = f(p, "UiMin_1") + (f(p, "Region_3") - wx) / (f(p, "Region_3") - f(p, "Region_0")) * (
                f(p, "UiMax_1") - f(p, "UiMin_1")
            )
            return u, v

        return on_parent(f(c, "Region_3"), f(c, "Region_4")) + on_parent(f(c, "Region_0"), f(c, "Region_1"))

    def land(self, continent, image):
        """The continent's land (and coast and name) on its own map, as a soft mask."""
        sat = image.convert("HSV").split()[1]
        sat = sat.point(lambda s: 255 if s > LAND_SATURATION else 0).filter(ImageFilter.MedianFilter(5))
        zones = [
            r
            for z, m in self.maps.items()
            if m["ParentUiMapID"] == str(continent) and m["Type"] == "3" and z in self.assignments
            for r in [self.rect(z, continent)]
            if r
        ]
        inside = Image.new("L", image.size, 0)
        draw = ImageDraw.Draw(inside)
        for x0, y0, x1, y1 in zones:
            draw.rectangle((x0 * WIDTH - 4, y0 * HEIGHT - 4, x1 * WIDTH + 4, y1 * HEIGHT + 4), fill=255)
        sat = Image.composite(sat, inside, inside)
        ImageDraw.Draw(sat).rectangle((0, 0, WIDTH - 1, HEIGHT - 1), outline=0, width=30)  # the burnt edge
        sat = sat.filter(ImageFilter.MinFilter(3))
        for x0, y0, x1, y1 in zones:
            x, y = round((x0 + x1) / 2 * WIDTH), round((y0 + y1) / 2 * HEIGHT)
            if 0 <= x < WIDTH and 0 <= y < HEIGHT and sat.getpixel((x, y)) == 255:
                ImageDraw.floodfill(sat, (x, y), 128)
        mask = sat.point(lambda v: 255 if v == 128 else 0)
        if continent in LABELS:
            ImageDraw.Draw(mask).rounded_rectangle(LABELS[continent], radius=18, fill=255)
        return mask.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(2))


def main():
    dry = "--dry-run" in sys.argv[1:]
    game = Game()
    size = (round(WIDTH * SCALE), round(HEIGHT * SCALE))
    azeroth = game.image(AZEROTH).resize(size, Image.LANCZOS)
    print("PLACES on Azeroth (worldMap.ts):")
    for continent in CONTINENTS:
        x0, y0, x1, y1 = game.rect(continent, AZEROTH)
        print(f"  {continent}: [{x0:.5f}, {y0:.5f}, {x1:.5f}, {y1:.5f}],")
        image = game.image(continent)
        box = (round(x0 * size[0]), round(y0 * size[1]), round((x1 - x0) * size[0]), round((y1 - y0) * size[1]))
        azeroth.paste(
            image.resize(box[2:], Image.LANCZOS), box[:2], game.land(continent, image).resize(box[2:], Image.LANCZOS)
        )
    out = Path(tempfile.mkdtemp(prefix="world-map-art-"))
    files = {"azeroth.webp": azeroth, "zephras-isle.webp": game.image(ZEPHRAS_ISLE)}
    for name, image in files.items():
        image.save(out / name, "WEBP", quality=86, method=6)
        if not dry:
            subprocess.run(
                [
                    "npx", "wrangler", "r2", "object", "put", f"{BUCKET}/maps/{name}",
                    "--file", str(out / name), "--content-type", "image/webp",
                    "--cache-control", "public, max-age=604800", "--remote",
                ],
                check=True,
                stdout=subprocess.DEVNULL,
            )
    print(f"Images in {out}")


if __name__ == "__main__":
    main()
