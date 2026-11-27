# Repository Guidelines

This repository follows the **"Method in the Cloud, Data at Local"** architectural invariant:

- **Git Repository = Method & Documentation Only**: Only source code, scripts, schemas, config templates, style metadata catalogs (`*.json`), tests, and markdown documentation (`docs/`) belong here.
- **External `DATA_ROOT` = Data & Media Assets Only**: All reference images, raw scans, generated media, datasets, caches, and runtime outputs live strictly outside this repository (default local reference folder: `/home/antigravity/pen_ink_references/`, configurable via CLI flags or environment variables).
- Never commit binary media (`*.jpg`, `*.png`, `*.psd`, etc.) or secrets to Git.
