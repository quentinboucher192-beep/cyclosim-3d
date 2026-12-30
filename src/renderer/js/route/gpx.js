// Parse GPX / TCX files into a list of [lat, lon, ele|null] points.

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function byTag(root, tag) {
  return Array.from(root.getElementsByTagNameNS('*', tag));
}

function firstText(root, tag) {
  const el = byTag(root, tag)[0];
  return el ? el.textContent.trim() : '';
}

export function parseTrackFile(text, fileName = 'parcours') {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Fichier illisible : ' + fileName);
  const baseName = fileName.replace(/\.(gpx|tcx|xml)$/i, '');
  const points = [];
  let name = '';

  // GPX tracks, then routes
  let pts = byTag(doc, 'trkpt');
  if (!pts.length) pts = byTag(doc, 'rtept');
  if (pts.length) {
    const meta = byTag(doc, 'metadata')[0];
    name = (meta && firstText(meta, 'name')) || '';
    if (!name) {
      const trk = byTag(doc, 'trk')[0] || byTag(doc, 'rte')[0];
      if (trk) {
        const n = Array.from(trk.children).find((c) => c.localName === 'name');
        name = n ? n.textContent.trim() : '';
      }
    }
    for (const p of pts) {
      const lat = num(p.getAttribute('lat'));
      const lon = num(p.getAttribute('lon'));
      if (lat === null || lon === null) continue;
      const eleEl = Array.from(p.children).find((c) => c.localName === 'ele');
      points.push([lat, lon, eleEl ? num(eleEl.textContent) : null]);
    }
  } else {
    // TCX
    for (const tp of byTag(doc, 'Trackpoint')) {
      const lat = num(firstText(tp, 'LatitudeDegrees'));
      const lon = num(firstText(tp, 'LongitudeDegrees'));
      if (lat === null || lon === null) continue;
      const alt = firstText(tp, 'AltitudeMeters');
      points.push([lat, lon, alt ? num(alt) : null]);
    }
    name = firstText(doc, 'Name') || firstText(doc, 'Id') || '';
  }

  if (points.length < 2) throw new Error('Aucun point GPS trouvé dans ' + fileName);
  const hasElevation = points.some((p) => p[2] !== null);
  return { name: name || baseName, points, hasElevation };
}

const xmlEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

// GPX 1.1 track from [lat, lon, ele|null] points.
export function toGpx(name, points) {
  const pts = points
    .map((p) => `      <trkpt lat="${(+p[0]).toFixed(7)}" lon="${(+p[1]).toFixed(7)}">${Number.isFinite(p[2]) ? `<ele>${(+p[2]).toFixed(1)}</ele>` : ''}</trkpt>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="CycloSim 3D" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xmlEsc(name)}</name></metadata>
  <trk>
    <name>${xmlEsc(name)}</name>
    <type>cycling</type>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}
