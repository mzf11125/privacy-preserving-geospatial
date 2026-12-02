/** Catalogue of stable reason codes. `severity` drives the verdict:
 * fail -> Fail, review -> Review, info -> recorded only. Messages are plain
 * language (Indonesian for the UI, English alongside) and take structured data. */

const fmt = (n, d = 2) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
const fmtId = (n, d = 2) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: d });
const via = (d) => (d?.overlay ? ` (${d.overlay})` : '');

export const REASON_CATALOGUE = {
  missing_geometry: {
    severity: 'fail',
    id: () => 'Geometri plot tidak ada.',
    en: () => 'The plot has no geometry.',
  },
  invalid_geometry: {
    severity: 'fail',
    id: () => 'Poligon tidak valid (tidak tertutup, bukan Polygon/MultiPolygon, atau kurang dari 3 titik).',
    en: () => 'The polygon is not valid (not closed, not a Polygon/MultiPolygon, or fewer than 3 points).',
  },
  coordinate_out_of_range: {
    severity: 'fail',
    id: () => 'Koordinat di luar rentang yang mungkin (lintang -90..90, bujur -180..180).',
    en: () => 'A coordinate is outside the possible range (latitude -90..90, longitude -180..180).',
  },
  too_few_vertices: {
    severity: 'fail',
    id: (d) => `Poligon hanya memiliki ${d?.distinct ?? 0} titik berbeda, minimal 3 diperlukan.`,
    en: (d) => `The polygon has only ${d?.distinct ?? 0} distinct vertices; at least 3 are required.`,
  },
  duplicate_vertices: {
    severity: 'info',
    id: (d) => `${d?.count ?? 0} titik ganda ditemukan dan dibersihkan otomatis.`,
    en: (d) => `${d?.count ?? 0} duplicate vertices were found and removed automatically.`,
  },
  self_intersection: {
    severity: 'fail',
    id: (d) => `Garis batas saling berpotongan sendiri (${d?.count ?? 1} titik potong), seperti bentuk pita.`,
    en: (d) => `The boundary crosses itself (${d?.count ?? 1} crossing point(s)), like a bow-tie.`,
  },
  invalid_polygon: {
    severity: 'fail',
    id: () => 'Bentuk poligon tidak sah (misalnya lubang di luar batas atau cincin bersinggungan).',
    en: () => 'The polygon shape is not valid (for example a hole outside the boundary or touching rings).',
  },
  outside_indonesia: {
    severity: 'fail',
    id: () => 'Plot berada di luar wilayah Indonesia.',
    en: () => 'The plot lies outside Indonesia.',
  },
  swapped_lat_lng: {
    severity: 'fail',
    id: () => 'Lintang dan bujur sepertinya tertukar. Urutan yang benar adalah [bujur, lintang].',
    en: () => 'Latitude and longitude look swapped. The correct order is [longitude, latitude].',
  },
  area_too_small: {
    severity: 'fail',
    id: (d) => `Luas terukur ${fmtId(d?.measured, 4)} ha, di bawah batas minimum ${fmtId(d?.min)} ha.`,
    en: (d) => `Measured area ${fmt(d?.measured, 4)} ha is below the minimum of ${fmt(d?.min)} ha.`,
  },
  area_too_large: {
    severity: 'review',
    id: (d) => `Luas terukur ${fmtId(d?.measured)} ha melebihi batas wajar ${fmtId(d?.max)} ha. Perlu ditinjau.`,
    en: (d) => `Measured area ${fmt(d?.measured)} ha exceeds the plausible maximum of ${fmt(d?.max)} ha. Needs review.`,
  },
  too_large: {
    severity: 'fail',
    id: (d) => `Geometri terlalu besar untuk diproses (${d?.what ?? 'elemen'}: ${d?.count ?? 0}, batas ${d?.max ?? 0}). Plot ditolak tanpa diproses.`,
    en: (d) => `The geometry is too large to process (${d?.what ?? 'items'}: ${d?.count ?? 0}, limit ${d?.max ?? 0}). The plot is refused without processing.`,
  },
  unsupported_geometry_type: {
    severity: 'fail',
    id: (d) => `Jenis geometri tidak didukung (${d?.type ?? 'tidak diketahui'}). Hanya Polygon dan MultiPolygon. Plot ditolak tanpa diproses.`,
    en: (d) => `The geometry type is not supported (${d?.type ?? 'unknown'}). Only Polygon and MultiPolygon are accepted. The plot is refused without processing.`,
  },
  high_risk_intersection: {
    severity: 'fail',
    id: (d) => `Beririsan dengan area kehilangan hutan pasca-2020${via(d)}.`,
    en: (d) => `Overlaps an area of post-2020 forest loss${via(d)}.`,
  },
  loss_minor_overlap: {
    severity: 'review',
    id: (d) => `Sebagian kecil plot (${fmtId(d?.overlapHa, 2)} ha, ${fmtId(d?.overlapPct, 1)}%) beririsan dengan area kehilangan hutan pasca-2020${via(d)}. Di bawah batas penolakan, perlu ditinjau (data Hansen juga mencakup penanaman ulang kebun).`,
    en: (d) => `A small part of the plot (${fmt(d?.overlapHa, 2)} ha, ${fmt(d?.overlapPct, 1)}%) overlaps post-2020 forest loss${via(d)}. Below the rejection threshold, needs review (Hansen loss also includes plantation replanting).`,
  },
  protected_area_intersection: {
    severity: 'review',
    id: (d) => `Beririsan dengan kawasan lindung atau baseline hutan${via(d)}.`,
    en: (d) => `Overlaps a protected area or forest baseline${via(d)}.`,
  },
  unauthorized_land_use: {
    severity: 'fail',
    id: (d) => `Plot berada sepenuhnya di dalam kawasan lindung${via(d)} (cakupan ${fmtId((d?.coverage ?? 0) * 100, 1)}%). Indikasi penggunaan lahan tanpa izin. PROKSI INDIKATIF, tanpa kekuatan hukum (OSM, tidak resmi).`,
    en: (d) => `The plot lies entirely inside a protected area${via(d)} (coverage ${fmt((d?.coverage ?? 0) * 100, 1)}%). Indicates unauthorized land use. INDICATIVE PROXY, no legal authority (OpenStreetMap, not the official boundary).`,
  },
  concession_proxy_match: {
    severity: 'info',
    id: (d) => `Plot berada di dalam konsesi yang tercatat dengan status hukum ${d?.legalStat ?? '-'}. PROKSI INDIKATIF, tanpa kekuatan hukum, bukan pemeriksaan izin.`,
    en: (d) => `The plot lies inside a recorded concession with legal status ${d?.legalStat ?? '-'}. INDICATIVE PROXY, no legal authority, not a permit check.`,
  },
  no_concession_match: {
    severity: 'review',
    id: () => 'Plot tidak berada di dalam konsesi yang dikenal. Data konsesi publik tidak lengkap, jadi ketiadaan bukan bukti pelanggaran. PROKSI INDIKATIF, tanpa kekuatan hukum. Perlu ditinjau.',
    en: () => 'The plot is not inside any known concession. The public compilation is incomplete, so absence is not proof of illegality. INDICATIVE PROXY, no legal authority. Needs review.',
  },
  concession_partial_overlap: {
    severity: 'review',
    id: (d) => `Plot hanya sebagian (${fmtId((d?.coverage ?? 0) * 100, 1)}%) berada di dalam konsesi yang dikenal. PROKSI INDIKATIF, tanpa kekuatan hukum. Perlu ditinjau.`,
    en: (d) => `Only part of the plot (${fmt((d?.coverage ?? 0) * 100, 1)}%) lies inside known concessions. INDICATIVE PROXY, no legal authority. Needs review.`,
  },
  concession_status_unknown: {
    severity: 'review',
    id: () => 'Plot berada di dalam konsesi, tetapi status hukumnya tidak tercatat ("no data"). PROKSI INDIKATIF, tanpa kekuatan hukum. Perlu ditinjau.',
    en: () => 'The plot lies inside a concession but its legal status is not recorded ("no data"). INDICATIVE PROXY, no legal authority. Needs review.',
  },
  legality_layer_unavailable: {
    severity: 'review',
    id: () => 'Layer konsesi tidak tersedia, legalitas tidak dapat diperiksa. PROKSI INDIKATIF, tanpa kekuatan hukum.',
    en: () => 'The concession layer is unavailable, legality cannot be checked. INDICATIVE PROXY, no legal authority.',
  },
  legality_unrated: {
    severity: 'review',
    id: (d) => `Legalitas plot tidak dapat dinilai (${d?.why ?? 'tidak diketahui'}). PROKSI INDIKATIF, tanpa kekuatan hukum.`,
    en: (d) => `The plot cannot be rated for legality (${d?.why ?? 'unknown'}). INDICATIVE PROXY, no legal authority.`,
  },
  outside_supported_region: {
    severity: 'review',
    id: (d) => `Plot berada di luar wilayah dukungan (${d?.region ?? 'batas rujukan'}). PROKSI INDIKATIF, tanpa kekuatan hukum. Perlu ditinjau.`,
    en: (d) => `The plot lies outside the supported region (${d?.region ?? 'reference boundary'}). INDICATIVE PROXY, no legal authority. Needs review.`,
  },
  area_mismatch: {
    severity: 'review',
    id: (d) => `Luas terukur ${fmtId(d?.measured)} ha berbeda jauh dari luas yang dilaporkan ${fmtId(d?.registered)} ha.`,
    en: (d) => `Measured area ${fmt(d?.measured)} ha differs strongly from the declared ${fmt(d?.registered)} ha.`,
  },
  declared_area_invalid: {
    severity: 'review',
    id: () => 'Luas yang dilaporkan bukan angka yang sah. Perlu ditinjau.',
    en: () => 'The declared area is present but is not a finite number. Needs review.',
  },
  duplicate_polygon: {
    severity: 'fail',
    id: (d) => `Duplikat dengan ${d?.plot_id} (${Math.round((d?.ratio ?? 1) * 100)}% tumpang tindih).`,
    en: (d) => `Duplicate of ${d?.plot_id} (${Math.round((d?.ratio ?? 1) * 100)}% overlap).`,
  },
  plot_overlap: {
    severity: 'review',
    id: (d) => `Tumpang tindih dengan ${d?.plot_id} (~${Math.round((d?.ratio ?? 0) * 100)}%).`,
    en: (d) => `Overlaps ${d?.plot_id} (~${Math.round((d?.ratio ?? 0) * 100)}%).`,
  },
  outside_layer_coverage: {
    severity: 'review',
    id: (d) => `Plot berada di luar cakupan data layer referensi${d?.layers?.length ? ` (${d.layers.join(', ')})` : ''}; area ini belum tercakup oleh data rujukan, sehingga tidak dapat diskrining.`,
    en: (d) => `The plot lies outside the reference-layer data coverage${d?.layers?.length ? ` (${d.layers.join(', ')})` : ''}; this area is not covered by the reference data, so it cannot be screened.`,
  },
  layer_unavailable: {
    severity: 'review',
    id: (d) => `Layer rujukan belum tersedia${d?.layers?.length ? `: ${d.layers.join(', ')}` : ''}; verifikasi tidak dapat memastikan hasil bersih tanpa layer tersebut.`,
    en: (d) => `Reference layer(s) unavailable${d?.layers?.length ? `: ${d.layers.join(', ')}` : ''}; verification cannot confirm a clean result without them.`,
  },
  document_check_unavailable: {
    severity: 'review',
    id: (d) => `Dokumen ${d?.label} belum dapat diperiksa (${d?.error}). Pemeriksaan legalitas diperlukan sebelum plot ini dapat diterima.`,
    en: (d) => `Document ${d?.label} could not be checked (${d?.error}). A legality check is required before this plot can be accepted.`,
  },
  document_unavailable: {
    severity: 'info',
    id: (d) => `Dokumen ${d?.label} tidak dapat dianalisis: ${d?.error}`,
    en: (d) => `Document ${d?.label} could not be analysed: ${d?.error}`,
  },
  document_issue_high: {
    severity: 'review',
    id: (d) => `${d?.label}: ${d?.description}`,
    en: (d) => `${d?.label}: ${d?.description}`,
  },
  document_issue_medium: {
    severity: 'info',
    id: (d) => `${d?.label}: ${d?.description}`,
    en: (d) => `${d?.label}: ${d?.description}`,
  },
  document_issue_accumulated: {
    severity: 'review',
    id: (d) => `${d?.count} isu dokumen tingkat sedang.`,
    en: (d) => `${d?.count} medium-severity document issues.`,
  },
};

export function reasonSeverity(code) {
  return REASON_CATALOGUE[code]?.severity ?? 'review';
}

/** Build a structured reason { code, severity, message, messageEn, data }. */
export function makeReason(code, data = {}) {
  const entry = REASON_CATALOGUE[code];
  if (!entry) return { code, severity: 'review', message: code, messageEn: code, data };
  return { code, severity: entry.severity, message: entry.id(data), messageEn: entry.en(data), data };
}
