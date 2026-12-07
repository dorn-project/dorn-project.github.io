import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("robots.txt lists the website and documentation sitemaps", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(await response.text()).toContain(
    "Sitemap: https://dorn-project.github.io/sitemap.xml\nSitemap: https://dorn-project.github.io/docs/sitemap-index.xml\n",
  );
});

test("links, fragments, and generated assets resolve", async ({ page, request }) => {
  await page.goto("/");
  const links = await page.locator("a[href], link[href], img[src], meta[property='og:image']").evaluateAll(
    (elements) => elements.map((element) => {
      const target = element.getAttribute("href") ?? element.getAttribute("src") ?? element.content;
      const url = new URL(target, document.baseURI);
      const canonical = document.querySelector("link[rel=canonical]").href;
      if (url.href === canonical || element.matches("meta[property='og:image']")) {
        return new URL(url.pathname, document.baseURI).href;
      }
      return url.href;
    }),
  );
  links.push(new URL("/robots.txt", page.url()).href, new URL("/sitemap.xml", page.url()).href);
  const checks = await Promise.all([...new Set(links)].map(async (link) => {
    const url = new URL(link);
    if (url.hash && page.url() === link.split("#")[0]) {
      const found = await page.evaluate((id) => !!document.getElementById(id), url.hash.slice(1));
      return found ? null : link + " (missing fragment)";
    }
    try {
      const response = await request.get(link, { timeout: 10_000, maxRetries: 1 });
      return response.ok() ? null : link + " (HTTP " + response.status() + ")";
    } catch (error) {
      return link + " (" + error.message.split("\n")[0] + ")";
    }
  }));
  expect(checks.filter(Boolean)).toEqual([]);
});

test("mobile benchmarks show readable, proportional bars and commands scroll intact", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const table = page.getByRole("table", { name: "Median wall time, seconds" });
  const groups = page.locator(".bar-group");
  await expect(groups).toHaveCount(3);
  for (const [column, group] of (await groups.all()).entries()) {
    await expect(group).toBeVisible();
    await expect(group.locator(".bar-axis").locator("span").first()).toHaveText("0");
    const endpoint = parseFloat(await group.locator(".bar-axis").locator("span").last().textContent());
    const bars = group.locator(".bar-track");
    await expect(bars).toHaveCount(4);
    for (const [row, bar] of (await bars.all()).entries()) {
      const value = await table.getByRole("row").nth(row + 1).getByRole("cell").nth(column).textContent();
      const label = bar.locator("span").last();
      await expect(label).toHaveText(value);
      expect(await label.evaluate((span) => parseFloat(getComputedStyle(span).fontSize))).toBeGreaterThanOrEqual(12);
      const percent = await bar.locator(".bar-length").evaluate((span) => parseFloat(span.style.width));
      expect(percent * endpoint / 100).toBeCloseTo(parseFloat(value), 3);
      const [rendered, track] = await bar.evaluate((item) => [item.firstElementChild.getBoundingClientRect().width, item.clientWidth]);
      expect(Math.abs(rendered - track * percent / 100)).toBeLessThan(1);
    }
  }
  const command = page.locator(".commands pre").first();
  expect(await command.evaluate((pre) => getComputedStyle(pre).whiteSpace)).toBe("pre");
  expect(await command.evaluate((pre) => pre.scrollWidth > pre.clientWidth)).toBe(true);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Dorn home" })).toBeFocused();
  await command.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => command.evaluate((pre) => pre.scrollLeft)).toBeGreaterThan(0);
});

for (const [name, width, height, colorScheme] of [
  ["desktop", 1440, 1000, "light"],
  ["mobile", 375, 812, "dark"],
  ["tablet", 768, 1024, "light"],
  ["large desktop", 1920, 1080, "dark"],
]) {
  test(name + " benchmark content, layout, and accessibility", async ({ page, request }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    const example = page.getByRole("region", { name: "Offline locking example", exact: true });
    await expect(example).toBeVisible();
    expect(await example.evaluate((pre) => pre.scrollWidth - pre.clientWidth)).toBe(0);
    await expect(page.getByRole("region", { name: "Homebrew", exact: true })).toHaveText("brew install dorn-project/tap/dorn");
    for (const heading of ["Linux and macOS", "Windows PowerShell", "Build from a checkout"]) {
      const command = page.getByRole("region", { name: heading, exact: true });
      await expect(command).toBeVisible();
      if (name === "mobile" || heading === "Build from a checkout") {
        const overflow = await command.evaluate((pre) => pre.scrollWidth > pre.clientWidth);
        expect(overflow).toBe(name === "mobile");
      }
    }
    const table = page.getByRole("table", { name: "Median wall time, seconds" });
    await expect(table.getByRole("row")).toHaveCount(5);
    await expect(table.getByRole("rowheader").first()).toHaveText("Dorn");
    for (const cell of await table.getByRole("cell").all()) await expect(cell).toHaveText(/^\d+\.\d{3} s$/);
    const chart = page.locator(".chart img");
    await expect(page.getByRole("link", { name: "Open full-size chart" })).toHaveAttribute("href", await chart.getAttribute("src"));
    await expect(page.getByRole("img", { name: /median wall times/ })).toBeVisible();
    if (name !== "mobile") {
      await chart.scrollIntoViewIfNeeded();
      await expect(chart).toHaveJSProperty("complete", true);
      expect(await chart.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    }
    const image = await request.get(await chart.getAttribute("src"));
    const [, widthFromSvg, heightFromSvg] = (await image.text()).match(/\bviewBox="0 0 (\d+) (\d+)"/);
    await expect(chart).toHaveAttribute("width", widthFromSvg);
    await expect(chart).toHaveAttribute("height", heightFromSvg);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Install Dorn" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#install$/);
    const scan = await new AxeBuilder({ page }).analyze();
    expect(scan.violations).toEqual([]);
    expect(scan.incomplete.filter(({ id }) => id === "aria-prohibited-attr")).toEqual([]);

    if (process.env.SCREENSHOT_DIR) {
      await page.evaluate(() => document.activeElement.blur());
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, name + ".png"), fullPage: true });
    }
  });
}
