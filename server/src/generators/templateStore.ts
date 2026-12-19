import type { GenContext } from './context.js';
import { rng, pick, money } from './context.js';
import type { StoreContent } from './schemas.js';
import { tokens } from '../core/grouping.js';

/**
 * Template store generator: a complete, honest first draft with no AI call.
 * Copy is built only from facts the project holds (product words, supplier
 * variants, delivery window, price). No testimonials, scarcity or claims.
 */

const PALETTES = {
  clean: [
    { primary: '#1F3A5F', accent: '#E07A3F', background: '#FAFAF7', surface: '#FFFFFF', text: '#16181D' },
    { primary: '#2F5D50', accent: '#E3B23C', background: '#F7F7F2', surface: '#FFFFFF', text: '#15191A' },
  ],
  bold: [
    { primary: '#111111', accent: '#FF5A36', background: '#F2EFEA', surface: '#FFFFFF', text: '#111111' },
    { primary: '#20124D', accent: '#F2C14E', background: '#FFFCF5', surface: '#FFFFFF', text: '#120B2A' },
  ],
  soft: [
    { primary: '#7A5C61', accent: '#D9A7A0', background: '#FBF6F3', surface: '#FFFFFF', text: '#2C2326' },
    { primary: '#4E6E81', accent: '#F4C095', background: '#F6F8F7', surface: '#FFFFFF', text: '#1D2A31' },
  ],
};

const FONTS = {
  clean: { display: 'Inter', body: 'Inter' },
  bold: { display: 'Archivo Black', body: 'Inter' },
  soft: { display: 'Fraunces', body: 'Nunito Sans' },
};

const ROOTS = ['Aero', 'Loom', 'Kind', 'Nook', 'Tidy', 'Glow', 'Brisk', 'Calm', 'Hale', 'Neat', 'Easy', 'True', 'Fable', 'Juno', 'Mild', 'Wren'];
const ENDS = ['ly', 'form', 'well', 'nest', 'co', 'lab', 'house', 'kit', 'works', 'goods'];

function cap(s: string) { return s.charAt(0).toUpperCase() + s.slice(1); }

export function brandNames(ctx: GenContext): string[] {
  const r = rng(ctx.seed * 7 + 3);
  const words = tokens(ctx.product.name).filter(w => w.length >= 3 && w.length <= 7);
  const names = new Set<string>();
  for (const w of words.slice(0, 3)) names.add(cap(w) + pick(r, ENDS));
  while (names.size < 6) names.add(pick(r, ROOTS) + pick(r, ENDS));
  return [...names].slice(0, 6);
}

export function generateStoreTemplate(ctx: GenContext): StoreContent {
  const r = rng(ctx.seed);
  const style = ctx.style ?? pick(r, ['clean', 'bold', 'soft'] as const);
  const nameOptions = brandNames(ctx);
  const brandName = ctx.brand?.name ?? nameOptions[0];
  const palette = ctx.brand?.palette ?? pick(r, PALETTES[style]);
  const productName = ctx.product.name;
  const lower = productName.toLowerCase();
  const price = money(ctx.priceCents, ctx.currency);
  const delivery = ctx.supplier?.deliveryDays;
  const deliveryLine = delivery ? `Orders usually arrive in ${delivery.min}–${delivery.max} business days after dispatch.` : 'Delivery times depend on your address; we confirm the estimate at checkout.';
  const attrs = [...ctx.product.attributes];
  const variants = ctx.supplier?.variants ?? [];
  const category = ctx.product.category ?? 'everyday essentials';

  const benefitPool = [
    { title: 'Made for daily use', body: `A ${lower} designed to slot into your routine without fuss.` },
    ...attrs.slice(0, 3).map(a => ({ title: cap(a), body: `${cap(a)} as listed in the product specifications.` })),
    { title: 'Simple to start', body: 'Unbox, charge or set up, and use. No app or account required unless noted.' },
    { title: 'Support from real people', body: `Questions before or after you buy? Write to ${brandName} support and we will answer.` },
  ];
  const benefits = benefitPool.slice(0, 4);

  const taglines = [`Everyday ${lower}, done simply.`, `A better ${lower} for the way you live.`, `${cap(lower)} — thoughtfully chosen.`];
  const tagline = ctx.brand?.tagline ?? pick(r, taglines);
  const headline = pick(r, [`Meet the ${productName}`, `${productName}, made simple`, `Your new ${lower}`]);
  const legalName = `[${brandName} legal business name]`;

  const content: StoreContent = {
    brand: {
      name: brandName,
      nameOptions,
      tagline,
      positioning: `${brandName} sells one well-chosen ${lower} for people who want ${category.toLowerCase()} that simply work. Clear information, honest delivery times and responsive support are the differentiators.`,
      audience: `Shoppers in ${ctx.market === 'US' || ctx.market === 'UK' ? `the ${ctx.market}` : ctx.market} who discovered the product through social video and want a straightforward store to buy from.`,
      voice: ctx.brand?.voice ?? pick(r, ['Calm, direct and practical', 'Warm, plain-spoken and helpful', 'Confident, brief and specific']),
      palette,
      typography: FONTS[style],
      visualDirection: style === 'bold' ? 'High-contrast product shots on flat colour, large type, generous whitespace.' : style === 'soft' ? 'Warm neutral backgrounds, rounded shapes, lifestyle framing.' : 'Bright, neutral backgrounds, crisp product photography and restrained colour.',
      domainIdeas: [`${brandName.toLowerCase()}.com`, `get${brandName.toLowerCase()}.com`, `${brandName.toLowerCase()}shop.com`, `${brandName.toLowerCase()}.co`],
    },
    style,
    product: {
      title: productName,
      subtitle: tagline,
      description: `The ${productName} from ${brandName}. ${attrs.length ? `Key details: ${attrs.join(', ')}.` : ''} ${variants.length ? `Available in ${variants.map(v => `${v.options.length} ${v.name.toLowerCase()} option${v.options.length === 1 ? '' : 's'}`).join(' and ')}.` : ''} ${deliveryLine}`.replace(/\s+/g, ' ').trim(),
      benefits,
      specs: [
        ...attrs.map(a => ({ label: 'Feature', value: a })),
        ...variants.map(v => ({ label: v.name, value: v.options.join(', ') })),
        { label: 'Delivery', value: delivery ? `${delivery.min}–${delivery.max} business days` : 'Confirmed at checkout' },
      ].slice(0, 10),
      variants,
      priceCents: ctx.priceCents,
      currency: ctx.currency,
    },
    home: { headline, subhead: `${tagline} ${price ? `${price}.` : ''} ${delivery ? `Arrives in ${delivery.min}–${delivery.max} business days.` : ''}`.replace(/\s+/g, ' ').trim(), cta: pick(r, ['Shop now', 'Get yours', 'See details']) },
    howItWorks: [
      { title: 'Choose your option', body: variants.length ? `Pick your ${variants[0].name.toLowerCase()} and add it to your cart.` : 'Add it to your cart.' },
      { title: 'We ship it', body: deliveryLine },
      { title: 'Use it every day', body: 'Follow the quick-start guide in the box.' },
    ],
    faq: [
      { q: 'How long does delivery take?', a: deliveryLine },
      { q: 'Can I return it?', a: ctx.supplier?.returns ? `Yes. See our returns policy for the conditions and how to start a return.` : 'Yes. See our returns policy for the conditions and how to start a return.' },
      { q: 'Which options are available?', a: variants.length ? variants.map(v => `${v.name}: ${v.options.join(', ')}`).join('. ') + '.' : 'One standard version.' },
      { q: 'How do I contact you?', a: `Use the contact page to reach ${brandName} support.` },
    ],
    pages: {
      about: `${brandName} started with a simple idea: find one genuinely useful ${lower}, describe it honestly, and look after the people who buy it. We work with manufacturing partners to bring it to you. [Add how and when you answer customer messages.]`,
      contact: `Email: [support@your-domain]\nWe reply within two business days. Please include your order number if you have one.`,
      shipping: `DRAFT — review before publishing.\n\nWe ship to ${ctx.market} and other listed countries. ${deliveryLine} Processing takes 1–3 business days. You will receive a tracking link by email once your order ships. Customs duties for destinations outside the shipping origin may apply; we show them at checkout where we can.`,
      returns: `DRAFT — review before publishing.\n\nYou can request a return within [number] days of delivery. Items must be unused and in original packaging. To start a return, contact us with your order number. Refunds are issued to the original payment method after we receive the item. Statutory consumer rights in your country are not affected.`,
      privacy: `DRAFT — review with a qualified advisor before publishing.\n\n${legalName} ("we") processes personal data to fulfil orders, provide support and, with your consent, send marketing. We share data with payment, shipping and hosting providers only as needed to deliver these services. You can request access, correction or deletion by contacting [privacy@your-domain]. Describe your cookie use, legal bases and retention periods here.`,
      terms: `DRAFT — review with a qualified advisor before publishing.\n\nThese terms govern purchases from ${legalName}. Prices are shown in ${ctx.currency} and include or exclude taxes as indicated at checkout. Orders are accepted when we send a shipping confirmation. Add your governing law, liability terms and dispute process here.`,
    },
    seo: {
      title: `${productName} | ${brandName}`.slice(0, 70),
      description: `${tagline} ${delivery ? `Delivered in ${delivery.min}–${delivery.max} business days.` : ''}`.replace(/\s+/g, ' ').trim().slice(0, 160),
      handle: productName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    },
    images: { hero: ctx.images[0] ?? null, gallery: ctx.images.slice(0, 6) },
    notices: [
      'Policy pages are drafts with placeholders. Have them reviewed for your jurisdiction before publishing.',
      'Brand names and domains are suggestions. Check trademarks and domain availability before use.',
      'No reviews, ratings, discounts or stock levels were added. Add them only if they are real.',
    ],
  };
  return content;
}

/** Regenerate one section with a new seed while leaving the rest untouched. */
export const STORE_SECTIONS = ['brand', 'home', 'product', 'howItWorks', 'faq', 'pages', 'seo'] as const;
export type StoreSection = (typeof STORE_SECTIONS)[number];

export function regenerateSection(current: StoreContent, section: StoreSection, ctx: GenContext): StoreContent {
  const fresh = generateStoreTemplate({ ...ctx, brand: section === 'brand' ? null : { name: current.brand.name, palette: current.brand.palette, voice: current.brand.voice, tagline: current.brand.tagline }, style: current.style });
  return { ...current, [section]: fresh[section] };
}
