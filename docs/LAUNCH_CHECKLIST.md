# Launch checklist (owner only)

These steps are yours: each one publishes something, signs you up for something or costs money. Until you do them, the README links marked `REPLACE_WITH_…` do not work.

## 1. Publish the repository

1. Done 2026-12-19: public repository https://github.com/RaitonGG/commerceforge.
2. Done: the README and `deploy/hostinger/docker-compose.yml` point at it and at `ghcr.io/raitongg/commerceforge`.
3. The **Docker image** workflow (`.github/workflows/docker-image.yml`) runs the tests and publishes `ghcr.io/<owner>/commerceforge`. When it finishes for the first time, open GitHub → your profile → Packages → commerceforge → Package settings → **Change visibility → Public**. Hostinger cannot pull a private image.

## 2. Hostinger open-source partner program

Verified on https://www.hostinger.com/open-source-partners (2026-12-19):
- You earn **20% of the first purchase** made through your Deploy on Hostinger button.
- People who deploy through the button get **20% off**.
- Hostinger checks that your public repository is ready for one-click deployment.

1. Done 2026-12-19: joined the waitlist (the program is not open yet). Hostinger emails the account owner when it launches; then list the app and copy the referral code.
2. Done (2026-12-19): the README deploy button and `PROJECT_REFERRAL_LINKS.hostinger` carry referral code S7ZNOTABODCM.
3. Test the button yourself up to the checkout page, without buying.
4. To show Hostinger inside the app as well (Plan page, with a disclosure), set `AFFILIATE_HOSTINGER_URL` on your instance.

Before relying on it, read the affiliate agreement (https://www.hostinger.com/legal/affiliate-program-agreement): the cookie lasts up to 30 days, links must be on the sites you list in your affiliate profile (list the GitHub repository), and link cloaking is not allowed.

## 3. Shopify affiliate program (optional)

https://help.shopify.com/en/affiliates/about (applications are reviewed). It pays a fixed amount per merchant on a paid Basic, Grow or Advanced plan, after the trial: $150 in the US and many other countries, $25 elsewhere. Put your link in `AFFILIATE_SHOPIFY_URL`; the Build stage shows it with a disclosure.

## 4. Hosted service

1. Choose a domain and a host, and deploy with `COMMERCEFORGE_MODE=hosted` and `ALLOW_SIGNUP=true`.
2. Nothing to create by hand: the first checkout of each plan makes its product and price in Stripe (found again by lookup key `commerceforge_<plan>_eur_<cents>_month`). Changing a price in `config/plans.json` makes a new Stripe price; a `stripePriceId` set there still wins.
3. Replace the **Hosted** paragraph in `README.md` with the sign-up link, and point the four pricing buttons there.
4. Before charging anyone: terms of service, a privacy policy, a support address, and a live-key test with your own card.

## 5. Before you announce it

Verify at least AliExpress, the Shopify dev store and the Meta sandbox with [Testing with real accounts](TESTING_WITH_REAL_ACCOUNTS.md), then update the status column in `README.md` and `docs/PROVIDERS.md`.
