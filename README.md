# R0 Project Page

Official project page for **R0: Feed-Forward 3D Reconstruction for Arbitrary Central Cameras**.

- Project page: <https://viciyue.github.io/r0-project.github.io/>
- Source code: <https://github.com/AutoLab-SAI-SJTU/R0>
- Checkpoint: <https://huggingface.co/CristinaVici/R0>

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
[`AutoLab-SAI-SJTU/R0`, branch `page`](https://github.com/AutoLab-SAI-SJTU/R0/tree/page).
Its site content matches that branch; this preview retains its own `main`
deployment trigger and `https://viciyue.github.io/r0-project.github.io/` URL.

The six general-capability result tables and radar use the arXiv manuscript.
Source-table hashes and displayed values are recorded in
`assets/results/arxiv.json`.

## Interactive visualization

The four panels compare MapAnything, Pi3, VGGT-Ω, and R0. Shopping Arcade uses
the demo’s same 28 native fisheye frames. MapAnything and Pi3 were inferred at 518
pixels; VGGT-Ω uses the archived 416-pixel prediction. R0 uses the same
archive as the demo. Office is the arXiv qualitative figure’s 7-Scenes Dense
`office / seq-02` scene; its export contains 25 views. Courtyard
(Matterport3D `ARNzJeq3xxb / g01`) uses eight panoramic views, with a fresh
RGB-only prediction from the released `R0-518.pt` checkpoint. Scene manifests record input hashes and display normalization.
The Shopping Arcade and Office results are archived visualizations; the
Courtyard R0 result uses the released checkpoint. These displays are not
additional quantitative benchmark evaluations.
