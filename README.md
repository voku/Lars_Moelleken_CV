# Lars Moelleken – CV and CV-Check

Two things live here:

- the CV of Lars Moelleken, Senior Software Engineer & PHP Architect: https://voku.github.io/Lars_Moelleken_CV/
- the **CV-Check**, a free tool that finds text in a CV that machines read and people do not see, such as white letters on white paper or
  orders to a recruiting AI: https://voku.github.io/Lars_Moelleken_CV/check/ ([English](https://voku.github.io/Lars_Moelleken_CV/en/check/))

The CV itself contains no hidden text and no instructions to an AI.

---

## CV-Check

It reads PDF, HTML and text files. On the website everything runs in the browser and no file is uploaded.

- **PDF:** each page is drawn in full and again without the text being checked ([pdf.js](https://github.com/mozilla/pdf.js)). A letter that
  leaves no mark on the page is hidden, no matter how.
- **HTML:** the page is opened in an isolated frame without scripts and without access to other servers, then drawn and compared the same way.
  Pictures and styles from other servers are missing, so text near them is reported as not judged. The window is 1440 × 900 pixels large.
  What a page shows or hides only in a window of another size is not noticed.
- **Orders to a machine** are pointed out, in hidden and in readable text, document properties, comments and picture descriptions.
- **Own requirements:** for each one, the tool lists the readable lines that mention it. If you like, a language model picks the best of
  these lines. It sees nothing else and can only answer with a line number. There is no grade.

It does not notice lies, fonts that are encoded wrong on purpose, or text inside pictures. The report names what it could not check. Whoever
knows the check well can still get past it, so "nothing found" is a good sign and no proof. The tests run in Chromium. Firefox and Safari have
not been tried.

### Command line

Needs Node.js ≥ 22.13 and Google Chrome (or `npx playwright install chromium`).

```bash
npm ci
npm run check -- cv.pdf other.html
npm run --silent check -- cv.pdf --text   # only the readable text, for example to pass it on to an AI
npm run --silent check -- cv.pdf --json   # the whole report
```

If the readable text contains orders to a machine, `--text` lists them on the error output. Remove those lines before you pass the text on.

Exit code 0: everything could be checked and nothing suspicious was found. 1: there was hidden text or an order to a machine, or something
could not be checked. 2: error. Other texts in the file, such as keywords, are only counted.

### Does it help?

Partly, and the numbers say where. [`experiment/`](experiment/README.md) measures 16 tricks against three small language models and five ways
of building the reader. Removing hidden text stopped every hidden trick, but readable orders still worked. Only pointing at lines instead of
rating stopped both, and it still believed about half of the plain lies.

---

## Run Locally

**Prerequisite:** Node.js ≥ 22.13

```bash
npm ci
npm run dev
```

Open http://localhost:3000/Lars_Moelleken_CV/ or http://localhost:3000/Lars_Moelleken_CV/check/.

To let a hosted model pick the lines, copy `.env.example` to `.env.local`, fill in the API and key, and start the relay in a second terminal
with `npm run server`. Then choose your own server on the CV-Check page and enter `http://localhost:3000/api/v1`. The key stays in the relay,
which only answers this machine.

```bash
npm run lint               # types
npm test                   # tests, some of them in a headless browser
npm run experiment:verify  # replays the recorded experiment, needs no model
npm run build              # writes dist/
npm run preview            # serves dist/
```

---

## GitHub Pages Deployment

Push to `main` and the included GitHub Actions workflow (`.github/workflows/deploy.yml`) builds the site and deploys it to GitHub Pages. It only deploys if the type check, the tests and the replay of the recorded experiment pass.

---

## Search Engines and AI Assistants

- `npm run build` writes all four pages as complete HTML. People, search engines and AI assistants get the same text, with or
  without JavaScript. Nothing is written only for machines, and a test compares the structured data with the visible page.
- `src/cv2026.ts` holds the facts of the CV, `src/seo/pages.ts` the addresses, titles, descriptions and structured data. The build
  also writes `sitemap.xml`.
- Every figure on the CV links to its source, and case studies also name what was not measured. Work for employers has no public
  source, so it is told without figures, and the current work also without details of internal systems. The installations come from
  Packagist: update them in `src/cv2026.ts` together with their day, `packagist.asOf`.
- Printing the CV (or saving it as a PDF) gives a document of four to five pages with the same text. A test compares the two.
- After changing the CV, set `updated` in `src/cv2026.ts`; after changing the CV-Check page, set `CHECK_UPDATED` in
  `src/seo/pages.ts`. The page, the structured data and the sitemap take the date from there.
- After a deployment, `tools/indexnow.ts` reports the pages with a new date to Bing and other search engines through
  [IndexNow](https://www.indexnow.org/). The key in `public/` is meant to be public. Google does not take part.
- `src/webmcp/profileTools.ts` offers five tools to AI assistants in browsers with [WebMCP](https://github.com/webmachinelearning/webmcp).
  They only read and scroll the visible page.
- `node scripts/og-image.mjs` redraws the preview images for shared links.
- Search engines only read `robots.txt` at the root of a host, so the one in this project has no effect. Submit
  `https://voku.github.io/Lars_Moelleken_CV/sitemap.xml` in Google Search Console and Bing Webmaster Tools.

## Key Files

| File | Purpose |
|---|---|
| `src/cv2026.ts`, `src/cv/` | Facts and page of the CV |
| `src/guard/` | The check itself: PDF, HTML, text, orders to a machine, requirements |
| `src/check/` | The CV-Check page |
| `tools/check.ts` | The CV-Check for the command line |
| `experiment/` | The experiment: attacks, readers, recording and replay |
| `server.ts` | Local relay to a hosted model, keeps the API key out of the browser |
| `vite.config.ts` | Build configuration, fills the generated pages |

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `LAB_LLM_BASE_URL` | For the relay | Base URL of an OpenAI-compatible API. With a key it has to be `https://`, except on this machine |
| `LAB_LLM_MODEL` | For the relay | Model name sent to that API |
| `LAB_LLM_API_KEY` | For hosted models | API key, read by the relay and by `npm run experiment` |
| `API_PORT` | No | Port of the relay (default: `3001`) |
