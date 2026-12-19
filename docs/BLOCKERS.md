# Blockers

Things this build could not finish or prove, and what unblocks each.

| Blocker | Effect | Unblocked by |
|---|---|---|
| No live Meta, TikTok, AliExpress, CJ, Shopify or Stripe account was used | Every live adapter is marked **Unverified**. Request shapes follow the official docs (see PROVIDER_RESEARCH.md) and are unit-tested against stubs, not real responses. | The owner connects each account in Integrations and runs its connection test; failures get fixed against the real response. |
| Meta Ad Library returns commercial ads only if they reached the EU or UK, and never spend or impressions for them | US-only ads are invisible; spend is always "Unavailable" for other advertisers' ads. | Nothing: this is Meta's policy. The UI says so. |
| TikTok Commercial Content API needs an approved application | TikTok ad research fails until approved. | Apply at TikTok for Developers. |
| TikTok ad creation needs a TikTok video ID | Launch creates the campaign and ad group; the ad itself needs the video uploaded in TikTok Ads Manager. | TikTok's file upload API with a hosted video; planned. |
| Meta ad creation uses a link ad with the creative's image, not the rendered video | Video creatives are rendered and downloadable, but the Meta ad is created from the still image. | Meta video upload (`/advideos`) wired to the signed media URL; planned. |
| Shopify theme upload is restricted | The store draft is products and pages, not a theme. | A Shopify theme exemption, or apply the brand in the Shopify theme editor. |
| Image, video and voice generation providers | The composer animates product images; there are no AI-generated scenes or voiceover audio. | Adding a provider adapter behind the existing `media` category. |
| No mail provider | No email verification or password reset. | SMTP or a mail API adapter. |
| License not chosen | The repository grants no license. | Owner decision. |
| Not published, not deployed | Runs locally; nothing pushed to GitHub or a host. | Owner approval to publish and to pay for hosting. |

## Time zones
Start and end dates are checked in UTC and sent to the ad platforms as UTC midnight. The ad account time zone is not read yet, so a user far west of UTC may see "start date is in the past" late in their evening.

## Polish not done
- Create: concept thumbnails are drawn from different frames; a sticky Approve bar on long concept pages.
- Browser-recorded videos have no seek index; re-encode with ffmpeg if a platform refuses one.
