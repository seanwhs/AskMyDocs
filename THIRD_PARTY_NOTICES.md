# Third-Party Notices

This project is 100% Free and Open-Source Software. No proprietary SDKs, paid
APIs, closed-source SaaS dependencies or unlicensed assets are used anywhere in
the toolchain, the website, or the documents.

## Code dependencies (website/) — MIT unless noted

| Package | License | Use |
|---|---|---|
| react, react-dom | MIT | UI runtime (React 19) |
| react-router-dom | MIT | Routing (v7) |
| three | MIT | 3D engine |
| @react-three/fiber | MIT | React renderer for three.js |
| @react-three/drei | MIT | 3D helpers (Text, OrbitControls) |
| lucide-react | ISC | Icons |
| clsx | MIT | Class composition |
| tailwind-merge | MIT | Class dedup |
| class-variance-authority | MIT (Apache-2.0 compatible) | Component variants |
| vite | MIT | Build tool |
| @vitejs/plugin-react | MIT | Vite React plugin |
| typescript | Apache-2.0 | Type checking |
| tailwindcss | MIT | Styling |
| postcss | MIT | CSS pipeline |
| autoprefixer | MIT | CSS vendor prefixes |

## Document toolchain

| Tool | License | Use |
|---|---|---|
| Python 3.12 | PSF | Tutorial language, generators |
| NumPy | BSD-3 | Vector math in AskMyDocs |
| FastAPI / uvicorn | MIT / BSD-3 | Serving (module 12) |
| SQLite (public domain) | Public domain | Vector store persistence |
| Docker (docker engine/CLI) | Apache-2.0 | Packaging (module 12) |
| GitHub Actions | MIT (actions/* components) | CI gate + Pages deploy |
| LibreOffice | MPL-2.0 | DOCX/PPTX → PDF conversion |
| python-docx / python-pptx | MIT / BSD | Document generation |
| docx (npm) | MIT | Document generation |
| Poppler (pdftoppm) | GPL-2.0/GPL-3.0 | PDF rendering for QA |
| pandoc | GPL-2.0+ | Source extraction |

## Fonts

The documents use Times New Roman/Arial/Consolas metric-compatible fallbacks
(Liberation fonts, SIL Open Font License 1.1, and DejaVu fonts, Bitstream Vera
license) when the named fonts are unavailable. The website uses system font
stacks only — no webfont downloads, no tracking.

## Content license

Book text, workbook, trainer/student guides, slide deck text and all figures in
books/ and training/ are © Sean Wong, licensed CC BY-SA 4.0
(https://creativecommons.org/licenses/by-sa/4.0/). You are free to share and
adapt with attribution and share-alike. All NimbusCloud sample data, queries,
timings and metrics are illustrative modeling parameters, not measurements of
any real system, vendor or agency; nothing in this repository is policy advice.

## Reference-archive audit statement

The learning-website patterns (tracks, missions, mastery progression) were
informed by a structural audit of an archived sample training site provided as
reference material only. All scraper artifacts (hts-cache/, capture logs,
.whtt project files, a nested duplicate root and a stubbed Pyodide runtime
captured as a 404 page) were stripped; no content, code, font binary or image
from that archive is shipped, linked or reproduced in this repository.
