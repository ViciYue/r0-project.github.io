# R0 Project Page

Official project page for **R0: Feed-Forward 3D Reconstruction for Arbitrary Central Cameras**.

- Project page: <https://viciyue.github.io/r0-project.github.io/>
- Source code: <https://github.com/ViciYue/R0>

The site is a build-free static page. It includes the paper overview, a reconstruction demo video, interactive point-cloud comparisons, qualitative results, and quantitative result tables.

The reconstruction video is available at `#demo` with native playback controls,
including seeking and fullscreen. The MP4 is served from this site, independently
of the code repository's raw-file access.

Deployment uses GitHub Pages. In repository **Settings → Pages**, select
**GitHub Actions** as the source, then run **Deploy project page** from Actions
or push to `main`. Enabling Pages for the first time requires repository settings
access; the workflow intentionally does not change repository visibility.

## Preview synchronization

This repository previews the website maintained in
[`ViciYue/R0`, branch `page`](https://github.com/ViciYue/R0/tree/page).
Its site content matches that branch; this preview retains its own `main`
deployment trigger and `https://viciyue.github.io/r0-project.github.io/` URL.

The six general-capability result tables and radar use the arXiv manuscript.
Source-table hashes and displayed values are recorded in
`assets/results/arxiv.json`.
