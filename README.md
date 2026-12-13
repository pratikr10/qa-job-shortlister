# QA Job Shortlister

Search LinkedIn and Naukri, rank QA and automation roles against your skills and location preferences, and track applications across both platforms.

Run the full workflow from the project directory in PowerShell with your signed-in Chrome profile open.

```powershell
npm run jobs
Invoke-Item ".\captures\shortlists\combined-shortlist.md"
```

The first command searches both sites, converts LinkedIn job descriptions to text, ranks each source and rebuilds the [combined application queue](captures/shortlists/combined-shortlist.md). It stops after writing the reports. Applications are a separate step.

## First-time setup

Use Node.js 24.2 or newer, npm and Google Chrome. Run `npm ci` once after cloning. If your signed-in debugging profile is already running on port 9222, reuse it. Otherwise launch Chrome with a dedicated profile.

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="C:\ChromeDebugProfile"
```

Sign in to LinkedIn and Naukri in that window and leave it open. For another port, set the appropriate variables in the same PowerShell session as npm.

```powershell
$env:LINKEDIN_CDP_ENDPOINT = "http://127.0.0.1:9333"
$env:NAUKRI_CDP_ENDPOINT = "http://127.0.0.1:9333"
```

## Daily workflow

1. LinkedIn searches for **Automation test engineer** posted in the **Past 24 hours**. It visits result pages, saves each job description as HTML by ID, converts it to text and writes the LinkedIn shortlist. Only IDs returned by this run enter the new snapshot.
2. Naukri searches for **Automation test engineer, SDET, Quality engineer** together, with **Last 1 day** and **3 years** selected. It saves cards across all result pages and ranks the structured data directly. A completed search replaces the previous card snapshot.
3. The combined report merges the saved jobs, groups likely duplicates and excludes pending and submitted groups. Use this report when choosing what to apply for. The individual reports use the submission flags available in each capture.

To change the LinkedIn search for one run, supply a query and optionally a posting window. The supported windows are `Past 24 hours`, `Past week` and `Past month`. Naukri keeps its own search settings in [capture-naukri.js](src/capture-naukri.js).

```powershell
npm run jobs -- "SDET" "Past 24 hours"
```

To rerun conversion and rebuild all three reports from saved data without opening Chrome, use the offline option.

```powershell
npm run jobs -- --offline
```

Each live run starts in an empty temporary directory. Once both searches, conversion and ranking succeed, the command replaces the generated HTML, text, Naukri cards and all three reports. A failed search leaves the previous published results available. Wait for `Ready: captures/shortlists/combined-shortlist.md` before using the new report. Both modes run without calling a language model.

Running `npm run capture` separately replaces LinkedIn HTML and clears the previous converted text on success. Run `npm run convert` before ranking. Standalone capture commands leave reports in place until you regenerate them. Offline mode reuses saved files and makes no freshness check.

## Local files

```text
captures/
  linkedin/
    html/<job-id>.html
    text/<job-id>.txt
  naukri/
    cards.json
  shortlists/
    linkedin-shortlist.md
    naukri-shortlist.md
    combined-shortlist.md
data/
  applications.sqlite
  screening-answers.json
```

The first full or offline run moves numeric HTML files from `captures/` and numeric text files from `captures/text/` into the LinkedIn folders. It also moves an existing tracker and screening answers from `captures/` to `data/`. If both old and new copies exist, resolve the reported conflict before continuing. Close applications using the old database before migrating. Older Naukri installations can still read the most recent completed `cards-*` directory when there is no `cards.json`.

Both directories are Git-ignored. Back up **`data/`** when changing machines or clearing search results. The tracker is created when building the combined queue. The optional screening answers file is a private reference for application forms. Check dated values such as remaining notice before reusing them.

## Ranking and duplicate checks

The [QA profile](src/qa-profile.js) uses 21 months of experience and accepts roles asking for up to six years as a stretch. Partial automation skill matches are included. LinkedIn uses full descriptions and Naukri uses card fields. The reports prioritize Pune, Mumbai, Bengaluru, Hyderabad and then other locations. Within each location, résumé fit determines order.

The tracker matches platform IDs and recognized job-specific employer URLs, including Workday requisitions. A normalized company and title also share one application slot across cities. This may group separate vacancies. Retitled postings can escape matching if they lack a common identifier. Check the employer portal for earlier applications before submitting.

## Track one application at a time

Use the tracking ID from the combined report in place of the example below. The last section of the report lists application history.

| When | Command |
| --- | --- |
| Check the local history | `npm run applications -- check linkedin:1234567890` |
| Reserve a job before filling the form | `npm run applications -- start linkedin:1234567890` |
| Record a confirmed submission, including an earlier one | `npm run applications -- confirm linkedin:1234567890` |
| Reopen a pending job after verifying it was never submitted | `npm run applications -- release linkedin:1234567890` |

For Naukri use an ID such as `naukri:123456789012`. If a board redirects to an employer, append the quoted job-specific URL to `start` or `confirm` to associate that destination with the listing. If the result of submitting is unclear, leave it pending until the portal or a receipt confirms the outcome. The three commands that change status also rebuild the combined report. The read-only `check` works with the database alone.

## Individual commands

| Command | Purpose |
| --- | --- |
| `npm start` | Check the Chrome connection by opening LinkedIn |
| `npm run capture -- "Automation test engineer" "Past 24 hours"` | Capture LinkedIn HTML |
| `npm run convert` | Extract role, company, location, application route, links and description |
| `npm run shortlist` | Rank saved LinkedIn text |
| `npm run capture:naukri` | Refresh the Naukri snapshot |
| `npm run shortlist:naukri` | Rank saved Naukri cards |
| `npm run shortlist:combined` | Rebuild the combined queue from saved text, cards and history |

## Troubleshooting

- **Chrome connection failed.** Run `(Invoke-RestMethod 'http://127.0.0.1:9222/json/version').Browser` and check the configured port and profile.
- **Capture interrupted.** Check the signed-in tabs for verification prompts and review any failed IDs. LinkedIn selectors live in [locators.js](src/locators.js).
- **Employer link unavailable.** Use the board listing to find the destination. Some captures omit the external application URL.
- **Missing Naukri snapshot.** Run `npm run capture:naukri` before rebuilding offline.
