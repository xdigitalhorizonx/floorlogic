/**
 * Bundles on a quote or invoice, and their Areas on a work order — the app at 355eda6
 * (index.html `_bundleAreasOf`, `_woStampAreas`, `_woFlattenLines`).
 *
 * A bundle is a header row in the materials list (`isBundle: true`, with a `bundleId`, a name
 * and the "Areas" typed on it — "living room & bathroom"); the lines in it carry the same
 * `bundleId`, materials and labor alike. Quotes and invoices keep the header rows; a work order
 * has no bundles, so its lines are the plain rows with the bundle's areas stamped on each
 * (unless the row has its own). Money never counts a header row: it has no quantity or price.
 */

export interface BundledRow {
  bundleId?: string;
  isBundle?: boolean;
  areas?: string | null;
  areasOwn?: boolean;
  _order?: number;
}

/** bundleId → the Areas typed on its header row (`_bundleAreasOf`). */
export function bundleAreasOf(rows: ReadonlyArray<BundledRow | null | undefined>): Record<string, string> {
  const m: Record<string, string> = {};
  (rows || []).forEach((r) => {
    if (r && r.isBundle && r.bundleId) {
      const a = String(r.areas == null ? '' : r.areas).trim();
      if (a) m[r.bundleId] = a;
    }
  });
  return m;
}

/** A line's own Areas win over its bundle's (`_woStampAreas`). Changes and returns the row. */
export function woStampAreas<T extends BundledRow>(c: T, areaOf: Readonly<Record<string, string>>): T {
  delete c.areasOwn;
  if (c.bundleId && areaOf[c.bundleId] && !String(c.areas == null ? '' : c.areas).trim()) c.areas = areaOf[c.bundleId]!;
  return c;
}

/**
 * Quote / invoice lines → work-order lines (`_woFlattenLines`): header rows dropped, each line
 * copied with its bundle's areas and without its bundle id. The bundle headers live in the
 * MATERIALS list (the Labor bundle's header too), so areas are read from there.
 */
export function woFlattenLines<M extends BundledRow, L extends BundledRow>(
  mats: ReadonlyArray<M | null | undefined>,
  labs: ReadonlyArray<L | null | undefined>,
): { materials: Array<Omit<M, 'bundleId' | 'isBundle'>>; labors: Array<Omit<L, 'bundleId' | 'isBundle'>> } {
  const areaOf = bundleAreasOf(mats);
  const flat = <R extends BundledRow>(r: R): Omit<R, 'bundleId' | 'isBundle'> => {
    const c = woStampAreas(JSON.parse(JSON.stringify(r)) as R, areaOf);
    delete c.bundleId;
    delete c.isBundle;
    return c;
  };
  return {
    materials: (mats || []).filter((x): x is M => !!x && !x.isBundle).map(flat),
    labors: (labs || []).filter((x): x is L => !!x && !x.isBundle).map(flat),
  };
}

/** Rows without their bundle header rows — what money is counted over. */
export function withoutBundleRows<R extends BundledRow>(rows: ReadonlyArray<R | null | undefined>): R[] {
  return (rows || []).filter((x): x is R => !!x && !x.isBundle);
}

export interface BundleGroup<M, L> {
  bundleId: string;
  /** The header row's name ("Materials", "Labor"). */
  name: string;
  areas: string;
  materials: M[];
  labors: L[];
}

/**
 * The bundles of one section in the order the builder lays rows out (`_order`), each with its
 * lines; `name` comes from `nameOf(header)`. Lines outside any bundle are returned in `loose`.
 */
export function bundleGroups<M extends BundledRow, L extends BundledRow>(
  mats: ReadonlyArray<M>,
  labs: ReadonlyArray<L>,
  nameOf: (header: M) => string,
): { groups: Array<BundleGroup<M, L>>; loose: { materials: M[]; labors: L[] } } {
  const ord = (r: BundledRow) => (typeof r._order === 'number' ? r._order : Number.MAX_SAFE_INTEGER);
  const headers = mats.filter((m) => m.isBundle && m.bundleId).slice().sort((a, b) => ord(a) - ord(b));
  const ids = new Set(headers.map((h) => h.bundleId!));
  const groups = headers.map((h) => ({
    bundleId: h.bundleId!,
    name: nameOf(h),
    areas: String(h.areas == null ? '' : h.areas).trim(),
    materials: mats.filter((m) => !m.isBundle && m.bundleId === h.bundleId).slice().sort((a, b) => ord(a) - ord(b)),
    labors: labs.filter((l) => !l.isBundle && l.bundleId === h.bundleId).slice().sort((a, b) => ord(a) - ord(b)),
  }));
  return {
    groups,
    loose: {
      materials: mats.filter((m) => !m.isBundle && !(m.bundleId && ids.has(m.bundleId))),
      labors: labs.filter((l) => !l.isBundle && !(l.bundleId && ids.has(l.bundleId))),
    },
  };
}
