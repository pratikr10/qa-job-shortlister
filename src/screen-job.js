import { monthsWorked, maxRequestedYears, skills } from './qa-profile.js';

const coreTools = new Set(['Playwright', 'TypeScript', 'REST Assured', 'Selenium', 'Java', 'Cucumber / BDD', 'REST API testing', 'TestNG', 'JUnit', 'JavaScript', 'SQL']);
const testTools = /\b(?:playwright|selenium|cucumber|testng|junit|appium|cypress|pytest|rest[\s-]*assured|jmeter|uft|tosca|webdriver|testcomplete|katalon|postman)\b/i;
const softwareTest = /\b(?:software test\w*|manual testing|regression testing|functional testing|automation testing|test automation|automated tests?(?: scripts?)?|defect tracking|api test\w*|web test\w*|sdlc|stlc|test cases?|integration test\w*)\b/i;
const industrial = /\b(?:supplier quality|welding|fabrication|construction|packing|manufacturing|moulding|molding|inprocess|incoming quality|mechanical|civil|mep|pharma\w*|laboratory|metallurgy|six sigma|ppap|apqp|iatf|iso 9001|qaqc|qa\s*\/\s*qc|quality control|inspection|power transmission)\b/i;
const outside = /\b(?:sales executive|recruiter|bpo|call cent(?:er|re)|material testing|food safety|chemical|qc inspector|lab testing executive|trainer|freelance developers)\b/i;
const digital = /\b(?:jenkins|sql|git|agile|devops|full.stack|javascript|software (?:development|solutions)|api|docker|linux|mobile applications|database testing|test management|security testing|continuous integration)\b/i;

export function screen(c) {
  const title = c.title.replace(/_/g, ' ');
  const text = title + ', ' + c.skills;
  if (c.applied) return;
  const explicit = /\b(?:sdet|(?:qa|test|testing|quality)\s*[-/]?\s*automation|automation\s+(?:qa|quality|test(?:er|ing)?)|(?:engineer|developer) in test|software test(?:er|ing)?)\b/i.test(title);
  const qaTitle = /\b(?:qa|qae|qe|sqa|test|tester|testing|quality|playwright|selenium)\b/i.test(title);
  const generic = /^(?:(?:junior|senior|associate|software|automation|technology|quality) )?(?:engineer|analyst|consultant)(?: [i1-3]+)?$/i.test(title.trim());
  const tooling = testTools.test(text);
  const software = softwareTest.test(text) || tooling || digital.test(text);
  const clearlySoftware = explicit || tooling || /\b(?:api testing|web testing|test automation|automated test scripts|selenium automation)\b/i.test(text);
  if (outside.test(title) || (industrial.test(text) && !clearlySoftware)) return;
  if (!(explicit || (qaTitle && software) || (generic && tooling && softwareTest.test(c.skills)))) return;
  const min = c.min == null || c.min === '' ? null : Number(c.min);
  if (min != null && min > maxRequestedYears) return;
  const matches = [...skills].filter(([,pattern]) => pattern.test(text)).map(([name]) => name);
  const core = matches.filter(s => coreTools.has(s)).length;
  const auto = explicit || /\b(?:automat(?:ed|ion)|sdet|playwright|selenium)\b/i.test(text);
  const specialist = /\b(?:hardware|firmware|embedded|telecom|sap|etl|performance|mainframe|accessibility)\b/i.exec(title)?.[0];
  const senior = /\b(?:senior|lead|principal|manager|architect|head|sr)\b/i.test(title);
  let tier = 1;
  if (specialist || senior || !auto || min == null || min > 3 || !qaTitle && !explicit) tier = 2;
  else if (core >= 2 && min <= 2) tier = 0;
  const score = (explicit ? 5 : 0) + (auto ? 3 : 0) + Math.min(6,core)*2 + Math.min(10,matches.length)/2 +
    (matches.includes('Playwright') ? 3 : 0) + (matches.includes('REST Assured') ? 3 : 0) -
    (min ?? 3)*2 - (senior ? 3 : 0) - (specialist ? 2 : 0);
  const roleReason = explicit ? 'Software testing or QA automation title' : qaTitle ? 'QA/testing title with software testing evidence' : 'Testing tools and practices on a broader engineering card';
  const experienceReason = min == null ? 'minimum experience unclear' : min <= monthsWorked/12 ? 'minimum fits your 21 months' : 'stretch from 21 months to a ' + min + '-year minimum';
  const reason = [roleReason, experienceReason, c.preferredExperience ? 'preferred: ' + c.preferredExperience : '', specialist ? specialist + ' focus' : '', senior ? 'senior-level title' : ''].filter(Boolean).join(' · ');
  const expRange = min != null && c.max != null && c.max !== '' ? min + '–' + c.max + ' years' : c.experience;
  return { ...c, experience: expRange, tier, score, matches, reason };
}
