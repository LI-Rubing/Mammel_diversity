/* One shared, inclusive description-year filter for every atlas view.
 * null means the complete dataset. The original species array is never mutated.
 */
const TimeFilter = (() => {
  let domain = null;
  let range = null;
  const listeners = new Set();
  const copy = value => value ? [...value] : null;

  function normalize(value) {
    if (value === null) return null;
    if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) {
      throw new TypeError("TimeFilter expects [startYear, endYear] or null");
    }
    let [a, b] = value.map(Math.round).sort((x, y) => x - y);
    if (domain) {
      const clamp = y => Math.max(domain[0], Math.min(domain[1], y));
      a = clamp(a); b = clamp(b);
      if (a === domain[0] && b === domain[1]) return null;
    }
    return [a, b];
  }

  function setRange(value, source = "external") {
    const next = normalize(value);
    if ((!next && !range) || (next && range && next[0] === range[0] && next[1] === range[1])) return false;
    range = next;
    // One broken view should not prevent the remaining views from updating.
    for (const listener of [...listeners]) {
      try { listener(copy(range), source); }
      catch (error) { console.error("TimeFilter listener failed:", error); }
    }
    return true;
  }

  function setDomain(value) {
    if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) {
      throw new TypeError("TimeFilter expects a valid year domain");
    }
    domain = value.map(Math.round).sort((a, b) => a - b);
    if (range) setRange(range, "domain");
  }

  function matches(species) {
    return !range || (species.year >= range[0] && species.year <= range[1]);
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    setDomain, setRange, matches, subscribe,
    getRange: () => copy(range),
    getDomain: () => copy(domain),
    filter: species => range ? species.filter(matches) : species,
    reset: (source = "reset") => setRange(null, source)
  };
})();
