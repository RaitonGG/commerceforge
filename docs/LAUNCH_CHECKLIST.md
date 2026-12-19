# Launch checklist (owner only)

These steps are yours: each one publishes something, signs you up for something or costs money. Until you do them, the README links marked `REPLACE_WITH_…` do not work.

## 1. Publish the repository

1. Create a public GitHub repository named `commerceforge` and push `main`.
2. Replace `REPLACE_WITH_GITHUB_OWNER` with your GitHub user or organization in:
   - `README.md` (the Deploy on Hostinger button and the `git clone` line)
   - `deploy/hostinger/docker-compose.yml` (the image name)
3. The **Docker image** workflow (`.github/workflows/docker-image.yml`) runs the tests and publishes `ghcr.io/<owner>/commerceforge`. When it finishes for the first time, open GitHub → your profile → Packages → commerceforge → Package settings → **Change visibility → Public**. Hostinger cannot pull a private image.

## 2. Hostinger open-source partner program

Verified on https://www.hostinger.com/open-source-partners (2026-12-19):
- You earn **20% of the first purchase** made through your Deploy on Hostinger button.
- People who deploy through the button get **20% off**.
- Hostinger checks that your public repository is ready for one-click deployment.

1. Apply with **Become a partner** on that page, using the public repository URL.
2. Replace `REPLACE_WITH_HOSTINGER_REFERRAL_CODE` in `README.md` with your referral code.
3. Test the button yourself up to the checkout page, without buying.
4. To show Hostinger inside the app as well (Plan page, with a disclosure), set `AFFILIATE_HOSTINGER_URL` on your instance.

Before relying on it, read the affiliate agreement (https://www.hostinger.com/legal/affiliate-program-agreement): the cookie lasts up to 30 days, links must be on the sites you list in your affiliate profile (list the GitHub repository), and link cloaking is not allowed.

## 3. Shopify affiliate program (optional)

https://help.shopify.com/en/affiliates/about (applications are reviewed). It pays a fixed amount per merchant on a paid Basic, Grow or Advanced plan, after the trial: $150 in the US and many other countries, $25 elsewhere. Put your link in `AFFILIATE_SHOPIFY_URL`; the Build stage shows it with a disclosure.

## 4. Hosted service

1. Choose a domain and a host, and deploy with `COMMERCEFORGE_MODE=hosted` and `ALLOW_SIGNUP=true`.
2. Create the three Stripe prices (test mode first) and put their IDs in `config/plans.json`.
3. Replace the **Hosted** paragraph in `README.md` with the sign-up link, and point the four pricing buttons there.
4. Before charging anyone: terms of service, a privacy policy, a support address, and a live-key test with your own card.

## 5. Before you announce it

Verify at least CJ, the Shopify dev store and the Meta sandbox with [Testing with real accounts](TESTING_WITH_REAL_ACCOUNTS.md), then update the status column in `README.md` and `docs/PROVIDERS.md`.
