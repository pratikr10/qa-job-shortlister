const normalize = value => (value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

// Group for display only. Each posting keeps its own ID, URL and location.
export function groupLocations(ranked) {
  const byRole = new Map();
  for (const job of ranked) {
    const key = JSON.stringify([normalize(job.company), normalize(job.title), Boolean(job.applied)]);
    if (!byRole.has(key)) byRole.set(key, []);
    byRole.get(key).push(job);
  }
  const alternatives = new Map();
  const nested = new Set();
  for (const jobs of byRole.values()) {
    const located = jobs.filter(job => job.company && job.location?.trim());
    if (new Set(located.map(job => normalize(job.location))).size < 2) continue;
    const [first, ...rest] = located;
    alternatives.set(first, rest);
    rest.forEach(job => nested.add(job));
  }
  return ranked.filter(job => !nested.has(job)).map(job => ({ ...job, alternatives: alternatives.get(job) || [] }));
}
