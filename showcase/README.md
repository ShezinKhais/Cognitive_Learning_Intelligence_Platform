# C.L.I.P showcase website

The public site for the demo: an overview with a working checkpoint, a product tour by role, privacy, and the team. It uses the app's own design tokens, font (Atkinson Hyperlegible Next), lucide icons and unDraw illustrations, in light and dark themes.

It is plain HTML, CSS and JavaScript with no build step, so any static host can serve this folder as it is.

## Preview

```sh
python -m http.server 8090 --directory showcase
```

Then open http://localhost:8090.

## Content to add

- `assets/clip-demo.mp4`: the two-minute demo film. Until it is added, the play button on the overview shows only the poster image.
- Team photos: put square images in `assets/team/` and replace the initial in each `.face` on `team.html` with `<img src="assets/team/name.jpg" alt="">`.

## Screens

`assets/screens/` holds screenshots of the real app in light and dark (`name-light.webp`, `name-dark.webp`). The page shows the set that matches the current theme. They were captured from a local development run with the README's development accounts.
