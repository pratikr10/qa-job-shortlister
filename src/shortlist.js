import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { prepareLinkedIn, textFolder as folder } from './storage.js';
import { writeShortlist } from './shortlist-report.js';

const words = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen'];
const yearsPattern = /\b(\d+(?:\.\d+)?)\s*(\+)?(?:\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?)\s*(\+)?)?\s*(?:years?\(s\)|years?|yrs?\.?|months?)\b/gi;

function experience(title, body) {
  const required = [], preferred = [];
  let preferredSection = false;
  for (const source of [title, ...body.split('\n')]) {
    const line = source.trim().replace(/^[-•]\s*/, '');
    if (!line) continue;
    if (/^(?:preferred (?:qualifications|skills|experience)|nice.to.have|desirable qualifications)\s*:?$/i.test(line)) preferredSection = true;
    else if (/^(?:(?:basic|minimum|required) qualifications|must.have|responsibilities|requirements.*|qualifications|about .+|education|experience|skills required)\s*:?$/i.test(line)) preferredSection = false;
    const numeric = line.replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)\b/gi, word => words.indexOf(word.toLowerCase()))
      .replace(/years of experience\s*:\s*(\d+(?:\s*[-–]\s*\d+)?)\s*$/i, 'experience: $1 years');
    const examples = [];
    for (const m of numeric.matchAll(yearsPattern)) {
      const before = numeric.slice(0, m.index).split(/[;.!?]\s+/).pop().slice(-115);
      const after = numeric.slice(m.index + m[0].length).replace(/^\(s\)/, '').slice(0, 115);
      if (/^\s*(?:of\s+)?(?:full.time education|education|schooling|age|company history|operation as a company)/i.test(after)) continue;
      if (/(?:for (?:over |more than )?|founded |last |past )$/i.test(before) && !/^\s*of (?:relevant |professional )?experience/i.test(after)) continue;
      const context = /\b(?:experience|exp|minimum|at least|must have|hands.on|expertise)\b/i.test(before.slice(-55)) ||
        /^\s*['’]?\s*(?:(?:of |in |as |with )?(?:\w+[\s/-]+){0,5}(?:experience|engineering|testing|automation|development|working|leading|building|scripting)|in\s+(?:QA|SDET|IT|software)|of\s+(?:QA|SDET|hands.on))/i.test(after);
      const skillDuration = /(?:test(?:ing)?|QA|engineering|analys(?:t|is)|development)\b.{0,30}[(–-]\s*$/i.test(before);
      if (!context && !skillDuration && source !== title && !(m.index < 4 && (m[2] || m[3] || /^\s*(?:$|[(:])/.test(after)))) continue;
      const months = /months/i.test(m[0]);
      const min = /\b(?:up to|at most)\s*$/i.test(before) ? 0 : Number(m[1]) / (months ? 12 : 1);
      const label = (min === 0 && Number(m[1]) ? 'up to ' : '') + m[0].trim().replace(/year\(s$/i,'years');
      examples.push({ min, label, preferred: preferredSection || /(?:preferred|desirable|nice.to.have)\s*[:(]?\s*$/i.test(before) || /^\s*(?:of experience\s*)?(?:is\s+)?preferred/i.test(after) });
    }
    // Alternative degree/experience routes are not cumulative. Use the bachelor's route for this résumé.
    if (examples.length > 1 && /\bor\b/i.test(line) && /bachelor|master|ph\.?d/i.test(line)) {
      const bachelorClause = numeric.split(/\bor\b/i).find(clause => /bachelor/i.test(clause) && /\d+\s*\+?\s*(?:years?|yrs?)/i.test(clause));
      const selected = bachelorClause && examples.find(item => bachelorClause.includes(item.label));
      if (selected) examples.splice(0, examples.length, selected);
    }
    for (const item of examples) (item.preferred ? preferred : required).push(item);
  }
  const strongest = list => list.sort((a,b) => b.min - a.min)[0];
  return { required: strongest(required), preferred: strongest(preferred) };
}

function evaluate(data, id) {
  const boundary = '\n\nAbout the job\n\n';
  const at = data.indexOf(boundary);
  if (at < 0) throw new Error('Missing description in ' + id);
  const fields = new Map(data.slice(0, at).split('\n').map(line => {
    const colon = line.indexOf(': ');
    return [line.slice(0, colon), line.slice(colon + 2)];
  }));
  const title = fields.get('Job role'), company = fields.get('Company'), body = data.slice(at + boundary.length);
  if (!title || !company || fields.get('Job ID') !== id) throw new Error('Invalid job header in ' + id);
  const exp = experience(title, body);
  const applied = /application submitted/i.test(fields.get('Application status at capture') || '');
  const external = fields.get('Company apply URL');
  const url = [external,fields.get('LinkedIn apply destination'),fields.get('LinkedIn job URL')].find(link => /^https?:\/\//i.test(link || ''));
  if (!url) throw new Error('Missing application link in ' + id);
  const method = fields.get('Application method');
  const linkLabel = external === url ? 'Employer application' : method === 'LinkedIn Easy Apply' ? 'Open Easy Apply on LinkedIn' : 'Open LinkedIn job';
  return {
    id, title, company, applied, skills: body, min: exp.required?.min,
    experience: exp.required?.label, preferredExperience: exp.preferred?.label,
    url, linkLabel, location: fields.get('Location'), workplace: fields.get('Work arrangement'),
  };
}

export async function loadLinkedInListings() {
  prepareLinkedIn();
  const files = (await readdir(folder)).filter(f => /^\d+\.txt$/.test(f));
  const jobs = [];
  for (const file of files) {
    const data = (await readFile(join(folder,file),'utf8')).replace(/\r\n/g,'\n');
    jobs.push(evaluate(data,file.slice(0,-4)));
  }
  return jobs;
}
if (import.meta.main) await writeShortlist('LinkedIn', await loadLinkedInListings(), 'Screened from saved job descriptions');
