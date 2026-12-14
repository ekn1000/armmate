const { test, expect } = require("@playwright/test");
const contacts = require("../site-config.js");
const seo = require("../seo.js");
const content = require("../scripts/search-content.cjs");

for (const language of seo.languages) {
  test(`${language}: service and contact pages are crawlable with working local assets`, async ({
    browser,
  }) => {
    // This single case navigates every route in two languages.
    test.setTimeout(90_000);
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const failures = [];
    page.on("response", (response) => {
      if (response.status() >= 400) failures.push(response.url());
    });
    for (const family of Object.keys(seo.contentPaths)) {
      const route = seo.contentPaths[family][language];
      await page.goto("http://127.0.0.1:4187/" + route);
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1")).toHaveText(content[family][language].h1);
      await expect(page).toHaveTitle(content[family][language].title);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        seo.contentPageUrl(family, language),
      );
      const alternatives = await page
        .locator('link[rel="alternate"][hreflang]')
        .evaluateAll((links) =>
          Object.fromEntries(links.map((link) => [link.hreflang, link.href])),
        );
      expect(alternatives).toEqual({
        ...Object.fromEntries(
          seo.languages.map((lang) => [lang, seo.contentPageUrl(family, lang)]),
        ),
        "x-default": seo.contentPageUrl(family, "hy"),
      });
      await expect(page.locator('[data-channel="telegram"]')).toHaveAttribute(
        "href",
        "https://t.me/armmate_support",
      );
      await expect(page.locator('[data-channel="email"]')).toHaveAttribute(
        "href",
        "mailto:armmate.support@gmail.com",
      );
      await expect(
        page.locator(
          "form:not([data-review-form]), input, textarea:not(#review-text), select, a[href^='tel:']",
        ),
      ).toHaveCount(0);
      await expect(page.locator("[data-review-form]")).toHaveCount(
        family === "contact" ? 1 : 0,
      );
      if (family === "contact") {
        await expect(page.locator("[data-review-form]")).toBeHidden();
        await expect(page.locator("#reviews noscript a")).toHaveAttribute(
          "href",
          `mailto:${contacts.email}?subject=${encodeURIComponent(content.contact[language].review.emailSubject)}`,
        );
        const quoteCards = page.locator("#reviews .review-quotes blockquote");
        const originals = content.contact[language].review.customerReviews;
        await expect(quoteCards).toHaveText(
          originals.map(({ quote }) => quote),
        );
        expect(
          await quoteCards.evaluateAll((cards) =>
            cards.map((card) => card.lang),
          ),
        ).toEqual(originals.map(({ language }) => language));
      }
      const schema = JSON.parse(
        await page.locator("#structured-data").textContent(),
      );
      expect(
        schema["@graph"].some(
          (item) =>
            item["@type"] ===
            (family === "contact"
              ? "ContactPage"
              : family === "about"
                ? "AboutPage"
                : "WebPage"),
        ),
      ).toBe(true);
      if (family === "about") {
        const about = schema["@graph"].find(
          (item) => item["@type"] === "AboutPage",
        );
        const organization = schema["@graph"].find(
          (item) => item["@type"] === "Organization",
        );
        expect(about.mainEntity).toEqual({ "@id": organization["@id"] });
        expect(organization.mainEntityOfPage).toBe(
          seo.contentPageUrl("about", language),
        );
      }
      const faq = schema["@graph"].find((item) => item["@type"] === "FAQPage");
      expect(
        faq.mainEntity.map((item) => [item.name, item.acceptedAnswer.text]),
      ).toEqual(content[family][language].faq);
      const breadcrumbs = JSON.parse(
        await page.locator("#breadcrumbs-data").textContent(),
      );
      expect(breadcrumbs.itemListElement.map((item) => item.item)).toEqual([
        seo.pageUrl(language),
        seo.contentPageUrl(family, language),
      ]);
      await expect(
        page.locator(".content-related-link:not(.content-destination-link)"),
      ).toHaveCount(3);
      await expect(page.locator(".content-destination-link")).toHaveCount(
        family === "planning" ? 6 : 0,
      );
      await expect(page.locator("#faq details")).toHaveCount(
        content[family][language].faq.length,
      );
      const other = language === "en" ? "ru" : "en";
      await page.locator(`[data-lang="${other}"]`).click();
      await expect(page).toHaveURL(
        new RegExp("/" + seo.contentPaths[family][other] + "$"),
      );
    }
    expect(failures).toEqual([]);
    await context.close();
  });
}

for (const width of [320, 768, 1440])
  test(`content navigation, contacts and layout at ${width}px`, async ({
    page,
  }) => {
    // The timeout covers the complete route/language matrix, not one page.
    test.setTimeout(120_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    for (const language of seo.languages) {
      for (const family of Object.keys(seo.contentPaths)) {
        await page.goto("/" + seo.contentPaths[family][language]);
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${family}/${language}/${width}`,
        ).toBe(true);
        await page.locator("#contact-widget summary").click();
        await expect(page.locator("#quick-channel-links a")).toHaveCount(3);
        await expect(
          page.locator('[data-quick-channel="telegram"]'),
        ).toHaveAttribute("href", "https://t.me/armmate_support");
        await page.keyboard.press("Escape");
        await expect(page.locator("#quick-contact-panel")).toBeHidden();
        if (width === 320) {
          await page.locator(".menu-toggle").click();
          await expect(page.locator("#navigation")).toBeVisible();
          await page.locator("#navigation a").first().click();
          expect(new URL(page.url()).pathname).toBe("/" + seo.paths[language]);
          expect(new URL(page.url()).hash).toBe("#services");
        }
      }
    }
    expect(errors).toEqual([]);
  });

test("home-page service links follow the selected language", async ({
  page,
}) => {
  await page.goto("/");
  for (const language of seo.languages) {
    await page.locator(`[data-lang="${language}"]`).click();
    for (const family of [
      "about",
      "assistance",
      "companion",
      "contact",
      "planning",
    ]) {
      const href = await page
        .locator(`[data-content-link="${family}"]:not([data-content-fragment])`)
        .getAttribute("href");
      expect(new URL(href, page.url()).pathname).toBe(
        "/" + seo.contentPaths[family][language],
      );
    }
  }
});

test("the homepage previews original reviews and links directly to the full list", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const language of seo.languages) {
    const originals = content.contact[language].review.customerReviews;
    await page.goto("/" + seo.paths[language]);
    const preview = page.locator("#home-review-quotes blockquote");
    const sample = originals.slice(0, 3);
    await expect(preview).toHaveText(sample.map(({ quote }) => quote));
    expect(
      await preview.evaluateAll((cards) => cards.map((card) => card.lang)),
    ).toEqual(sample.map(({ language: original }) => original));
    await page
      .locator('.home-reviews [data-content-fragment="#customer-reviews"]')
      .click();
    await expect(page).toHaveURL(
      new RegExp(
        "/" + seo.contentPaths.contact[language] + "#customer-reviews$",
      ),
    );
    await expect(page.locator("#customer-reviews blockquote")).toHaveCount(
      originals.length,
    );
    await expect(page.locator("#customer-reviews-title")).toBeInViewport();
  }
  await context.close();
});

test("review links open the localized form and prepare a private email", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.protocol === "mailto:") {
        document.body.dataset.testReviewEmail = this.href;
        return;
      }
      click.call(this);
    };
  });

  const notes = {
    hy: "Շնորհակալություն։\nՕգնեցիք ճշտել երթուղին։",
    ru: "Спасибо!\nПомогли уточнить маршрут.",
    en: "Thank you!\nThe route & timing were helpful.",
  };
  for (const language of seo.languages) {
    const copy = content.contact[language].review;
    await page.goto("/" + seo.paths[language]);
    await page.locator('[data-content-fragment="#reviews"]').click();
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe(
      "/" + seo.contentPaths.contact[language] + "#reviews",
    );
    const section = page.locator("#reviews");
    await expect(section.getByRole("heading", { level: 2 })).toHaveText(
      copy.title,
    );
    await expect(
      section.getByRole("link", { name: copy.mapsLink }),
    ).toHaveAttribute("href", contacts.googleMapsProfile);
    const field = section.getByRole("textbox", { name: copy.label });
    const send = section.getByRole("button", { name: copy.openEmail });
    await field.fill("   ");
    await send.click();
    await expect(field).toHaveValue("");
    expect(
      await page.locator("body").getAttribute("data-test-review-email"),
    ).toBeNull();
    await field.fill(notes[language]);
    await send.click();
    const email = new URL(
      await page.locator("body").getAttribute("data-test-review-email"),
    );
    expect(email.pathname).toBe(contacts.email);
    expect(email.searchParams.get("subject")).toBe(copy.emailSubject);
    expect(email.searchParams.get("body")).toBe(
      notes[language].replace(/\n/g, "\r\n"),
    );
  }
});
