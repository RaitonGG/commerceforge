# Privacy notes for operators

This is for whoever runs a CommerceForge server (the hosted service or a self-hosted install). It lists where workspace data goes. Use it when writing the privacy policy customers see.

## AI processing

- **CommerceForge AI** (the built-in Flash, Dropshipper, Retailer and image models) runs on the **Google Gemini API** with the operator's API key. When a workspace turns on "Let AI write drafts with your project data", the product, supplier facts, prices and saved reference ads for that request are sent to Google. Credentials and payment data are never sent.
- A workspace that connects its own AI provider (Anthropic, OpenAI, Gemini, OpenRouter, an OpenAI-compatible endpoint) sends that data to the provider it chose, on its own account. Ollama runs locally and sends nothing out.
- With AI drafting off, nothing is sent to any AI provider.

Under the GDPR, Google is a processor of the hosted service. Name it in the privacy policy's list of processors, with Stripe (payments) and the hosting provider.

## Payments

Hosted subscriptions and AI credit top-ups are paid through **Stripe**, in euros. CommerceForge stores only Stripe's customer and subscription IDs. Card details never reach the CommerceForge server.

## Ad platforms, suppliers and stores

Meta, TikTok, AliExpress and Shopify receive only the requests a workspace makes with its own connected account, or with the server's AliExpress key on hosted plans.
