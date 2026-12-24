# martinez-hub.github.io

Source for my personal research website, live at <https://martinez-hub.github.io>.

Static HTML and CSS with a small amount of vanilla JavaScript. No framework, no
build step, no dependencies.

## Pages

| File | Contents |
|---|---|
| `index.html` | Landing page: role, 3D model, research areas, recent news |
| `research.html` | Research projects and interests |
| `publications.html` | Publications, grouped by type |
| `news.html` | Dated announcements |
| `contact.html` | Contact form and collaboration interests |
| `students.html` | Index for the four student guides |
| `students-setup.html` | Setting up a machine, per operating system |
| `students-learn.html` | What to learn, in order |
| `students-practice.html` | Engineering habits and running experiments |
| `students-skills.html` | Reading, writing and talks |
| `projects.html` | Passion projects: Yggdrasil and the basketball work in Hoop Universe |
| `study.html` | The study: a 3D room where each object links to one of the pages above |
| `nba.html` | Redirect: the NBA predictions moved to [Hoop Universe](https://martinez-hub.github.io/hoopuniverse/predictions/) |
| `404.html` | Not-found page |

Everything else: `style.css` holds all styles, `main.js` all shared behavior,
`hero3d.js` the homepage's 3D model, `study.js` the 3D study, `assets/` the favicon,
profile image and 3D files, and `cv/` the CV linked from the nav.

## What main.js does

- Light and dark theme toggle, remembered in `localStorage`. Each page sets its
  initial theme from an inline script in `<head>`, so the page never flashes the
  wrong one before the stylesheet applies.
- The menu button on screens up to 1000px wide.
- Per-operating-system tabs and a copy button on the shell samples, used by the
  setup and practice pages.
- Google Analytics 4 events for CV downloads and outbound links.

## The 3D model

The homepage shows an armillary sphere with a small robot walking around its
globe. `hero3d.js` draws it with plain WebGL 2 and no library.

- `assets/armillary.bin` is the mesh, simplified from the CAD model and gzipped.
  The format is described at the top of `hero3d.js`.
- `assets/armillary.webp` is a still of the same view. It shows while the mesh
  loads, and stays if the browser lacks WebGL 2 or JavaScript is off.
- It stops drawing when it is off screen, has a pause button, and starts paused
  for visitors who prefer reduced motion.

Browsers block the mesh over `file://`, so serve the folder over HTTP to see the
live model and the study. Otherwise the stills show.

## The study

`study.html` is an optional 3D room, linked from the homepage model. `study.js` draws
it with plain WebGL 2 and no library, and nothing else on the site depends on it.

- The text and links live in `study.html`, one `<details data-spot="N">` per object.
  `SPOTS` at the top of `study.js` holds the matching camera view and the place where
  the robot stands.
- `assets/study/study.bin` is the room, modeled in Blender and gzipped. The format is
  described at the top of `study.js`.
- The potted tree is the real tree of the [Yggdrasil](https://github.com/martinez-hub/yggdrasil)
  project: its opening network after 390 updates, exported once and packed into
  `study.bin`. It does not follow later changes there. `study.js` draws its light live.
- `light-day.webp` and `light-night.webp` hold the room's light, computed ahead of
  time. The light theme shows the day and the dark theme shows the night.
- `still-day.webp` and `still-night.webp` show while the room loads, and stay if the
  browser lacks WebGL 2 or JavaScript is off. The list of links works either way.
- Like the homepage model, it stops drawing off screen, has a pause button, and starts
  paused for visitors who prefer reduced motion.

## Running it locally

Open `index.html` in a browser. Nothing to install, nothing to build.

Serving it over HTTP behaves more like production than `file://` does:

```bash
python3 -m http.server 8000
```

## Deploying

GitHub Pages builds from `main`, so a push to `main` publishes the site. There is
no staging branch: check a change locally before pushing it.

Pages link to `style.css?v=5` and `main.js?v=4`. After a change that needs both new
HTML and new styles or scripts, raise that number in every page, so returning
visitors don't get the old cached file.

## Changing the colors

The palette lives in two blocks at the top of `style.css`,
`:root[data-theme="light"]` and `:root[data-theme="dark"]`, which share the
variables `--bg`, `--surface`, `--text`, `--line` and `--accent`. Change both, or
one theme will look wrong. Fonts and column widths are set in the `:root` block
above them.

## License

Feel free to reuse this code for your own website. No attribution required.

## Questions

Open an issue.
