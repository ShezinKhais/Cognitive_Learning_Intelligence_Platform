# C.L.I.P showcase website

The public site for the demo:
- an overview with a checkpoint visitors can answer;
- a product tour by role;
- privacy;
- the team.

It uses the app's own design language: its colour tokens, Atkinson Hyperlegible Next, the tick mark, lucide icons, unDraw illustrations, and the device, light and dark theme switch.

It is plain HTML, CSS and JavaScript with no build step and no dependencies.

## Preview

From the repository root:

```sh
python backend/scripts/serve_showcase.py
```

Then open http://localhost:8090. The server listens on this machine only.

## Before publishing

Once the site has its address, make `og:image` absolute in each page's head (for example `https://clip-showcase.netlify.app/assets/og-card.png`); social sites ignore relative image URLs.

The film is `assets/clip-explainer.mp4` (2 minutes 27, captions in `assets/clip-explainer.vtt`) with its poster `assets/clip-explainer-poster.webp`. Team photos are square crops in `assets/team/`. The local Python preview server can't seek in the film; Netlify can.

## Motion

`assets/motion.css` and `motion.js` give the overview its opening sequence, reveal sections as they scroll in, build the infographics, count up the numbers and show a reading progress bar. `assets/pieces.css` and `pieces.js` hold the interactive pieces adapted from the team's first draft: the feature ticker, the class grid toggle, the 60-minute lecture timeline, the privacy data flow and the tilting team cards. Everything is still and fully visible when the visitor's system asks for reduced motion, and nothing is hidden without JavaScript.

## Live demo button

`assets/site-config.js` holds the address of the running app. Set `liveDemo.on` to `true` on demo day, when the tunnel is up, and redeploy; a "Try the live app" button then appears on the overview and on How it's built. Set it back to `false` afterwards so visitors are not sent to a tunnel that is down.

## Deploying to Netlify

The folder is ready to deploy as it is:

- **`_headers`** sets the security headers and caching. The security headers include a content security policy. The page's one inline script is allowed by its hash; if you change that script, update the hash.
- **`404.html`** is served for any missing page.
- **`robots.txt`** allows indexing.

You can deploy it in either of two ways:

- **Drag and drop:** drop this `showcase` folder on Netlify's deploy page.
- **From the repository:** create a site from the repo and set both the base directory and the publish directory to `showcase`. There is no build command.

## Screens

`assets/screens/` holds screenshots of the real app in light and dark. Each comes in two sizes:
- `name-light.webp` and `name-dark.webp`, full size, 2880 px wide;
- `-1200` versions for smaller screens.

Pages pick the size that suits the device and the set that matches the visitor's theme. Clicking a screenshot opens it full size.

The screens were captured from a local development run using the development accounts.
