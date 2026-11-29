# C.L.I.P showcase website

The public site for the demo:
- an overview with a checkpoint visitors can answer;
- a product tour by role;
- privacy;
- the team.

It uses the app's own design language: its colour tokens, Atkinson Hyperlegible Next, the tick mark, lucide icons, unDraw illustrations, and the device, light and dark theme switch.

It is plain HTML, CSS and JavaScript with no build step and no dependencies.

## Preview

From anywhere:

```sh
python -m http.server 8090 --directory C:/Users/User/Documents/GitHub/_wtshow/showcase
```

Then open http://localhost:8090.

## Before publishing

1. **Demo film.** Add `assets/clip-demo.mp4`. Until then, the overview shows a note in its place and links to the product tour.
2. **Team photos.** Add square images named after each person in `assets/team/`, such as `shezin.webp` or `joel.jpg`. Each photo replaces that person's initial automatically.
3. **Sharing image.** Once the site has its address, make `og:image` absolute in each page's head. Social sites ignore relative image URLs. For example, `https://clip-showcase.netlify.app/assets/og-card.png`.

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
