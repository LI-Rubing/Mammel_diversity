/* year filter, shared by all views */
const TimeFilter = (() => {
  let domain = null;     // [first year, last year] in the data
  let range = null;      // selected years, null = all
  const listeners = [];

  // sort, round, keep inside the data
  function tidy(value) {
    if (value === null) return null;
    let [from, to] = value.map(Math.round).sort((x, y) => x - y);
    if (domain) {
      from = Math.max(domain[0], Math.min(domain[1], from));
      to = Math.max(domain[0], Math.min(domain[1], to));
      // everything selected is the same as no filter
      if (from === domain[0] && to === domain[1]) return null;
    }
    return [from, to];
  }

  function setRange(value) {
    const next = tidy(value);
    // nothing changed, don't redraw (brushing fires a lot)
    if (String(next) === String(range)) return;
    range = next;
    for (const listener of listeners) listener();
  }

  function setDomain(value) {
    domain = [...value].sort((a, b) => a - b);
    if (range) setRange(range);
  }

  function matches(species) {
    return !range || (species.year >= range[0] && species.year <= range[1]);
  }

  function filter(list) {
    return range ? list.filter(matches) : list;
  }

  return {
    setDomain, setRange, matches, filter,
    subscribe: listener => listeners.push(listener),
    getRange: () => range,
    getDomain: () => domain,
    reset: () => setRange(null),
  };
})();
