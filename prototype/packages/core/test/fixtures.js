export const square = (lng, lat, d = 0.002) => ({
  type: 'Polygon',
  coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]],
});

const feat = (name, geometry) => ({ type: 'Feature', properties: { name }, geometry });

/** Small injected hazard layers near Siak, Riau. */
export const layers = {
  post2020Loss: [feat('Loss A', square(102.0, 0.5, 0.02))],
  forestBaselines: [feat('Forest B', square(101.5, 0.3, 0.05))],
  protectedAreas: [
    // MultiPolygon with a hole: the hole is NOT protected.
    feat('Protected C', {
      type: 'MultiPolygon',
      coordinates: [
        [
          [[101.0, 0.0], [101.1, 0.0], [101.1, 0.1], [101.0, 0.1], [101.0, 0.0]],
          [[101.04, 0.04], [101.04, 0.06], [101.06, 0.06], [101.06, 0.04], [101.04, 0.04]],
        ],
        [[[101.3, 0.0], [101.4, 0.0], [101.4, 0.1], [101.3, 0.1], [101.3, 0.0]]],
      ],
    }),
  ],
};

export const cleanSquare = () => square(101.5, 0.1);
export const plot = (extra = {}) => ({ plot_id: 'T', geometry: cleanSquare(), area: 4.9, ...extra });
