# Dorn website

Source for [dorn-project.github.io](https://dorn-project.github.io/). Vite+
prerenders the homepage as static HTML, with no JavaScript required in the
browser.

The build reads the logos, comparison samples, and benchmark chart from one
revision of [Dorn main](https://github.com/dorn-project/dorn). Set
`DORN_SOURCE_DIR` to a local Dorn checkout to build against local sources.

The Pages workflow builds the site, checks links and accessibility, and deploys
the verified output from `main`. The Playwright suite also accepts `SITE_URL`
to check a deployed site and `SCREENSHOT_DIR` to save desktop and mobile
screenshots.