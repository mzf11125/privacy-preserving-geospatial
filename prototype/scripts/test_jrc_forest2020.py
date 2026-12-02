#!/usr/bin/env python3
"""Tests for jrc_forest2020.py with tiny SYNTHETIC rasters written by the test itself (no real data).
Run: /home/zidan/Documents/Github/_raw-data/jrc-venv/bin/python -I prototype/scripts/test_jrc_forest2020.py
"""
import json, pathlib, subprocess, sys, tempfile, unittest
import numpy as np
import rasterio
from rasterio.transform import from_origin
from shapely.geometry import shape, Point

SCRIPT = pathlib.Path(__file__).resolve().parent / 'jrc_forest2020.py'
PX = 0.0001            # synthetic pixel, 9 x 9 block = 0.0009 deg cell (about 1 ha)
COLS, ROWS = 540, 450  # 60 cells wide, 50 cells tall per tile
BBOX = '100.0,-0.045,100.054,0.045'
TILES = 'N.tif,S.tif'


def write_tile(d, name, top, arr):
    with rasterio.open(d / name, 'w', driver='GTiff', width=COLS, height=ROWS, count=1, dtype='uint8', crs='EPSG:4326', transform=from_origin(100.0, top, PX, PX)) as ds:
        ds.write(arr, 1)


def cell_fill(arr, r0, r1, c0, c1, value=1):
    """fill whole 9x9 cells: rows r0..r1 and cols c0..c1 are CELL indices inside this tile"""
    arr[r0 * 9:r1 * 9, c0 * 9:c1 * 9] = value


def run(d, *extra):
    out = d / 'out.geojson'
    p = subprocess.run([sys.executable, '-I', str(SCRIPT), '--tiles-dir', str(d), '--out', str(out), '--bbox', BBOX, '--tiles', TILES, *extra], capture_output=True, text=True)
    return p, out


class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = pathlib.Path(self.tmp.name)
        self.n = np.zeros((ROWS, COLS), np.uint8)
        self.s = np.zeros((ROWS, COLS), np.uint8)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self):
        write_tile(self.d, 'N.tif', 0.045, self.n)
        write_tile(self.d, 'S.tif', 0.0, self.s)

    def feats(self, out):
        return json.loads(out.read_text())['features']

    def test_forest_across_tile_seam_is_one_polygon(self):
        cell_fill(self.n, 40, 50, 10, 30)  # bottom 10 cell rows of the north tile
        cell_fill(self.s, 0, 10, 10, 30)   # top 10 cell rows of the south tile
        self.write()
        p, out = run(self.d, '--min-ha', '3')
        self.assertEqual(p.returncode, 0, p.stderr)
        f = self.feats(out)
        self.assertEqual(len(f), 1)
        g = shape(f[0]['geometry'])
        self.assertTrue(g.is_valid)
        self.assertTrue(g.contains(Point(100.0 + 20 * 0.0009, 0.0)))  # the seam line itself is inside
        self.assertEqual(f[0]['geometry']['type'], 'MultiPolygon')
        self.assertAlmostEqual(f[0]['properties']['area_ha'], 400, delta=60)  # 20 x 20 cells of about 1 ha

    def test_small_blob_removed_by_min_area(self):
        cell_fill(self.n, 5, 6, 5, 6)  # one cell, about 1 ha
        cell_fill(self.n, 20, 30, 20, 30)  # 100 cells
        self.write()
        p, out = run(self.d, '--min-ha', '15')
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(len(self.feats(out)), 1)

    def test_block_fraction_threshold(self):
        # one cell with 5 of 9 columns forest (5/9 >= 0.5 -> forest), another with 4 of 9 (< 0.5 -> not forest)
        self.n[90:99, 90:95] = 1
        self.n[180:189, 180:184] = 1
        self.write()
        p, out = run(self.d, '--min-ha', '0.1')
        self.assertEqual(p.returncode, 0, p.stderr)
        f = self.feats(out)
        self.assertEqual(len(f), 1)
        c = shape(f[0]['geometry']).centroid
        self.assertAlmostEqual(c.x, 100.0 + 10.5 * 0.0009, delta=0.0005)  # the 5/9 cell at cell col 10
        self.assertAlmostEqual(c.y, 0.045 - 10.5 * 0.0009, delta=0.0005)

    def test_all_nonforest_gives_empty_valid_layer(self):
        self.write()
        p, out = run(self.d)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(self.feats(out), [])

    def test_unexpected_pixel_value_fails_closed(self):
        cell_fill(self.n, 20, 30, 20, 30)
        self.n[3, 3] = 255  # nodata like value
        self.write()
        p, out = run(self.d)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn('FAIL CLOSED', p.stderr + p.stdout)
        self.assertFalse(out.exists())

    def test_missing_tile_fails_closed(self):
        write_tile(self.d, 'N.tif', 0.045, self.n)  # S.tif missing
        p, out = run(self.d)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn('FAIL CLOSED', p.stderr + p.stdout)
        self.assertFalse(out.exists())

    def test_forest_touching_bbox_edge_is_clipped_to_bbox(self):
        cell_fill(self.n, 0, 10, 0, 10)  # top-left corner of the bbox
        self.write()
        p, out = run(self.d, '--min-ha', '3')
        self.assertEqual(p.returncode, 0, p.stderr)
        b = shape(self.feats(out)[0]['geometry']).bounds
        self.assertGreaterEqual(b[0], 100.0 - 1e-9)
        self.assertLessEqual(b[3], 0.045 + 1e-9)


if __name__ == '__main__':
    unittest.main(verbosity=2)
