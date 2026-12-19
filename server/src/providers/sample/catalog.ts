/**
 * FICTIONAL sample catalogue. Every brand, advertiser, product and number here
 * is invented for the guided demo. Nothing is scraped or copied from real ads.
 * Shown everywhere with a "Sample data" badge; sample projects cannot publish.
 */

export interface SampleProduct {
  slug: string;
  name: string;
  category: string;
  keywords: string[];
  attributes: string[];
  art: ArtSpec;
  ads: SampleAd[];
  offers: SampleOffer[];
}

export interface ArtSpec { kind: 'neckfan' | 'lamp' | 'blender' | 'roller' | 'organizer' | 'bottle'; colors: string[]; }

export interface SampleAd {
  advertiser: string;
  domain: string;
  path: string;
  platform: 'meta' | 'tiktok';
  headline: string;
  body: string;
  cta: string;
  format: 'image' | 'video';
  durationS?: number;
  startDaysAgo: number;
  stoppedDaysAgo?: number;
  countries: string[];
  language: string;
  reach?: [number, number | null];
  bg: string;
}

export interface SampleOffer {
  id: string;
  title: string;
  supplier: string;
  price: number;           // cents
  shipping: number | null; // cents
  delivery: [number, number] | null;
  rating: number | null;
  reviews: number | null;
  orders: number | null;
  supplierRating: number | null;
  moq: number;
  variants: { name: string; options: string[] }[];
  inventory: number | null;
  returns: string | null;
}

const EU = ['DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'PL', 'IE', 'BE', 'AT'];

export const SAMPLE_PRODUCTS: SampleProduct[] = [
  {
    slug: 'bladeless-neck-fan', name: 'Bladeless Neck Fan', category: 'Personal cooling',
    keywords: ['neck', 'fan', 'bladeless', 'portable', 'rechargeable'], attributes: ['3 speeds', 'USB-C'],
    art: { kind: 'neckfan', colors: ['#E9EEF2', '#2F6E8E', '#F3B34C'] },
    ads: [
      { advertiser: 'Breezely', domain: 'breezely-shop.example', path: '/products/bladeless-neck-fan', platform: 'meta', headline: 'Hands-free cooling for your commute', body: 'No blades to catch your hair. Three speeds, up to 16 hours per charge.', cta: 'Shop now', format: 'video', durationS: 21, startDaysAgo: 64, countries: ['DE', 'NL', 'AT'], language: 'en', reach: [120000, 140000], bg: '#DDE8EE' },
      { advertiser: 'Breezely', domain: 'breezely-shop.example', path: '/products/bladeless-neck-fan?utm_source=fb&variant=white', platform: 'meta', headline: 'The fan you wear', body: 'Summer at the bus stop just got bearable. Bladeless, quiet, USB-C.', cta: 'Shop now', format: 'image', startDaysAgo: 41, countries: ['FR', 'BE'], language: 'en', reach: [45000, 52000], bg: '#F4E3C9' },
      { advertiser: 'CoolCollar Co.', domain: 'coolcollar.example', path: '/products/bladeless-neck-fan-pro', platform: 'tiktok', headline: 'POV: it is 34 degrees and you are fine', body: 'Bladeless neck fan, three speeds. Link in bio.', cta: 'Learn more', format: 'video', durationS: 15, startDaysAgo: 33, countries: ['DE', 'FR', 'IT'], language: 'en', reach: [100000, 1000000], bg: '#E4EEE7' },
      { advertiser: 'Nordwind Goods', domain: 'nordwind.example', path: '/products/neck-fan-bladeless', platform: 'meta', headline: 'Bladeless neck fan, 50% quieter*', body: '*Compared with our previous model. Three speeds, 4000 mAh.', cta: 'Shop now', format: 'video', durationS: 28, startDaysAgo: 22, countries: ['SE', 'PL'], language: 'en', reach: [30000, 35000], bg: '#E7E4F0' },
      { advertiser: 'CoolCollar Co.', domain: 'coolcollar.example', path: '/products/bladeless-neck-fan-pro', platform: 'tiktok', headline: 'Gym, desk, festival', body: 'One fan for all three. Bladeless and rechargeable.', cta: 'Shop now', format: 'video', durationS: 12, startDaysAgo: 12, countries: ['ES', 'IT'], language: 'en', reach: [10000, 100000], bg: '#F2E6E0' },
      { advertiser: 'Summit Daily', domain: 'summitdaily.example', path: '/products/wearable-neck-fan', platform: 'meta', headline: 'Wearable neck fan with 3 speeds', body: 'Stay cool on the go. Free shipping over 30.', cta: 'Shop now', format: 'image', startDaysAgo: 9, stoppedDaysAgo: 2, countries: ['IE'], language: 'en', bg: '#E6EDF5' },
      { advertiser: 'CoolCollar Co.', domain: 'coolcollar.example', path: '/products/bladeless-neck-fan-pro', platform: 'tiktok', headline: 'Day 3 of the heatwave check-in', body: 'Still wearing it. Still quiet. Three speeds, bladeless.', cta: 'Shop now', format: 'video', durationS: 18, startDaysAgo: 4, countries: ['DE', 'AT'], language: 'en', reach: [10000, 100000], bg: '#E2ECF2' },
      { advertiser: 'Kühl & Co', domain: 'kuehlco.example', path: '/products/bladeless-neck-fan-pro', platform: 'meta', headline: 'Cool air where you need it', body: 'Bladeless neck fan with three speeds. Ships from the EU.', cta: 'Shop now', format: 'image', startDaysAgo: 2, countries: ['DE'], language: 'en', reach: [8000, 9500], bg: '#EDE6DA' },
    ],
    offers: [
      { id: 'NF-1001', title: 'Bladeless Neck Fan Portable Rechargeable 4000mAh 3 Speeds USB-C Wearable', supplier: 'Shenzhen Aerolite Store', price: 712, shipping: 189, delivery: [7, 12], rating: 4.7, reviews: 2140, orders: 9800, supplierRating: 96.4, moq: 1, variants: [{ name: 'Color', options: ['White', 'Sage', 'Black'] }], inventory: 5200, returns: '15-day return, buyer pays shipping' },
      { id: 'NF-1002', title: 'Neck Fan Bladeless Hanging Portable Mini Fan 3 Speed', supplier: 'CoolMade Official', price: 598, shipping: 312, delivery: [10, 18], rating: 4.5, reviews: 880, orders: 3100, supplierRating: 94.1, moq: 1, variants: [{ name: 'Color', options: ['White', 'Pink'] }], inventory: 900, returns: 'Free return within 15 days' },
      { id: 'NF-1003', title: 'Bladeless Neck Fan 5000mAh Digital Display 5 Speeds', supplier: 'Breeze Factory Direct', price: 1145, shipping: 0, delivery: [6, 10], rating: 4.8, reviews: 412, orders: 1500, supplierRating: 97.8, moq: 1, variants: [{ name: 'Color', options: ['White', 'Grey'] }], inventory: 1800, returns: '15-day return' },
      { id: 'NF-1004', title: 'Portable Neck Fan Wearable Bladeless Cooling', supplier: 'Global Gadget Hub', price: 655, shipping: null, delivery: null, rating: null, reviews: null, orders: null, supplierRating: 89.0, moq: 2, variants: [{ name: 'Color', options: ['White'] }], inventory: null, returns: null },
      { id: 'NF-1005', title: 'Desk Fan USB Clip Mini Fan Quiet', supplier: 'HomeAir Store', price: 420, shipping: 150, delivery: [9, 15], rating: 4.4, reviews: 3300, orders: 12000, supplierRating: 95.0, moq: 1, variants: [{ name: 'Color', options: ['Blue', 'White'] }], inventory: 7000, returns: '15-day return' },
    ],
  },
  {
    slug: 'sunset-projection-lamp', name: 'Sunset Projection Lamp', category: 'Home decor',
    keywords: ['sunset', 'lamp', 'projection', 'led', 'ambient'], attributes: ['180 degree rotation', 'USB'],
    art: { kind: 'lamp', colors: ['#2B2A33', '#F08A4B', '#FFD08A'] },
    ads: [
      { advertiser: 'Golden Hour Home', domain: 'goldenhourhome.example', path: '/products/sunset-projection-lamp', platform: 'tiktok', headline: 'Golden hour, every evening', body: 'Turn any wall into a sunset. 16 colours, remote included.', cta: 'Shop now', format: 'video', durationS: 18, startDaysAgo: 120, countries: ['FR', 'DE', 'NL', 'BE'], language: 'en', reach: [1000000, 10000000], bg: '#2E2B36' },
      { advertiser: 'Lumière Atelier', domain: 'lumiere-atelier.example', path: '/products/sunset-lamp', platform: 'meta', headline: 'The calm-down lamp', body: 'Soft sunset light for reading corners and bedrooms.', cta: 'Shop now', format: 'image', startDaysAgo: 75, countries: ['FR', 'BE'], language: 'en', reach: [220000, 260000], bg: '#F6E2D3' },
      { advertiser: 'Golden Hour Home', domain: 'goldenhourhome.example', path: '/products/sunset-projection-lamp', platform: 'meta', headline: 'Your room, but golden hour', body: 'Rotates 180 degrees. Plugs into USB.', cta: 'Shop now', format: 'video', durationS: 24, startDaysAgo: 58, countries: ['DE', 'AT'], language: 'en', reach: [310000, 360000], bg: '#2B2A33' },
      { advertiser: 'Cosy Corners', domain: 'cosycorners.example', path: '/products/sunset-projection-lamp-rgb', platform: 'tiktok', headline: 'Room makeover for under 30', body: 'Sunset lamp + fairy lights. Full tour on our page.', cta: 'Learn more', format: 'video', durationS: 31, startDaysAgo: 40, countries: ['ES', 'IT'], language: 'en', reach: [100000, 1000000], bg: '#33282E' },
      { advertiser: 'Hygge Lane', domain: 'hyggelane.example', path: '/products/sunset-lamp', platform: 'meta', headline: 'Sunset lamp, Nordic edition', body: 'Matte black stand, warm light.', cta: 'Shop now', format: 'image', startDaysAgo: 26, countries: ['SE', 'DK'], language: 'en', reach: [18000, 21000], bg: '#E9E3DA' },
    ],
    offers: [
      { id: 'SL-2001', title: 'Sunset Projection Lamp LED 16 Colors Remote Rainbow Night Light 180 Degree Rotation USB', supplier: 'Lightwave Official Store', price: 489, shipping: 210, delivery: [8, 14], rating: 4.6, reviews: 5600, orders: 41000, supplierRating: 95.7, moq: 1, variants: [{ name: 'Style', options: ['Sunset Red', 'Rainbow', '16 Colors + Remote'] }], inventory: 12000, returns: '15-day return' },
      { id: 'SL-2002', title: 'Sunset Lamp Projector Atmosphere Light USB', supplier: 'Nightglow Store', price: 355, shipping: 290, delivery: [12, 20], rating: 4.3, reviews: 1200, orders: 8800, supplierRating: 92.0, moq: 1, variants: [{ name: 'Style', options: ['Sunset Red'] }], inventory: 3000, returns: null },
      { id: 'SL-2003', title: 'Sunset Projection Lamp Aluminium Premium 16 Colors App Control', supplier: 'Lumen Craft Factory', price: 1290, shipping: 0, delivery: [6, 9], rating: 4.9, reviews: 310, orders: 900, supplierRating: 98.2, moq: 1, variants: [{ name: 'Finish', options: ['Black', 'Silver'] }], inventory: 600, returns: 'Free return within 15 days' },
    ],
  },
  {
    slug: 'portable-blender-bottle', name: 'Portable Blender Bottle', category: 'Kitchen',
    keywords: ['portable', 'blender', 'bottle', 'smoothie', 'rechargeable'], attributes: ['380ml', 'USB-C'],
    art: { kind: 'blender', colors: ['#F1F4EE', '#5E8C61', '#E9546B'] },
    ads: [
      { advertiser: 'BlendGo', domain: 'blendgo.example', path: '/products/portable-blender-bottle', platform: 'tiktok', headline: 'Smoothie at your desk in 30 seconds', body: 'Rechargeable portable blender. Rinse and go.', cta: 'Shop now', format: 'video', durationS: 14, startDaysAgo: 16, countries: ['DE', 'PL'], language: 'en', reach: [10000, 100000], bg: '#EAF1E8' },
      { advertiser: 'FitPour', domain: 'fitpour.example', path: '/products/portable-blender', platform: 'meta', headline: 'Protein shakes without the lumps', body: '380 ml, six blades, USB-C.', cta: 'Shop now', format: 'image', startDaysAgo: 8, countries: ['NL'], language: 'en', bg: '#F7E7EA' },
      { advertiser: 'BlendGo', domain: 'blendgo.example', path: '/products/portable-blender-bottle', platform: 'tiktok', headline: 'Office smoothie, no queue', body: 'Charge by USB-C, blend in the bottle, rinse.', cta: 'Shop now', format: 'video', durationS: 11, startDaysAgo: 6, countries: ['DE', 'NL'], language: 'en', reach: [10000, 100000], bg: '#E8F0EC' },
      { advertiser: 'MorningMix', domain: 'morningmix.example', path: '/products/portable-blender-bottle', platform: 'meta', headline: 'Your blender fits in your bag', body: 'Six blades, 380 ml, about 15 blends per charge.', cta: 'Shop now', format: 'image', startDaysAgo: 3, countries: ['FR', 'BE'], language: 'en', reach: [12000, 14000], bg: '#F5EBDD' },
    ],
    offers: [
      { id: 'PB-3001', title: 'Portable Blender Bottle 380ml USB-C Rechargeable Smoothie Juicer 6 Blades', supplier: 'KitchenPal Store', price: 645, shipping: 260, delivery: [9, 16], rating: 4.5, reviews: 1900, orders: 15000, supplierRating: 94.8, moq: 1, variants: [{ name: 'Color', options: ['Green', 'Pink', 'White'] }], inventory: 4000, returns: '15-day return' },
      { id: 'PB-3002', title: 'Mini Juicer Cup Portable', supplier: 'Juicy Direct', price: 390, shipping: 240, delivery: [12, 22], rating: 4.1, reviews: 700, orders: 5000, supplierRating: 90.5, moq: 1, variants: [{ name: 'Color', options: ['Pink'] }], inventory: 1200, returns: null },
    ],
  },
  {
    slug: 'pet-hair-remover-roller', name: 'Pet Hair Remover Roller', category: 'Pets',
    keywords: ['pet', 'hair', 'remover', 'roller', 'reusable'], attributes: ['self-cleaning', 'no refills'],
    art: { kind: 'roller', colors: ['#F3EEE6', '#7A5CC0', '#3F3A52'] },
    ads: [
      { advertiser: 'FurAway', domain: 'furaway.example', path: '/products/pet-hair-remover-roller', platform: 'meta', headline: 'One sofa. Zero fur.', body: 'Reusable roller, no sticky sheets. Empties in one click.', cta: 'Shop now', format: 'video', durationS: 19, startDaysAgo: 210, countries: ['DE', 'FR', 'NL', 'SE'], language: 'en', reach: [800000, 900000], bg: '#EFE9F7' },
      { advertiser: 'Paw & Order', domain: 'pawandorder.example', path: '/products/fur-roller', platform: 'tiktok', headline: 'My cat vs. this roller', body: 'Self-cleaning, no refills.', cta: 'Shop now', format: 'video', durationS: 22, startDaysAgo: 95, countries: ['FR', 'ES'], language: 'en', reach: [1000000, 10000000], bg: '#F4EFE6' },
      { advertiser: 'FurAway', domain: 'furaway.example', path: '/products/pet-hair-remover-roller', platform: 'tiktok', headline: 'Before / after: the black sofa', body: 'Reusable pet hair roller.', cta: 'Shop now', format: 'video', durationS: 11, startDaysAgo: 47, countries: ['DE', 'IT'], language: 'en', reach: [100000, 1000000], bg: '#E9E4F3' },
      { advertiser: 'Tidy Tails', domain: 'tidytails.example', path: '/products/pet-hair-remover-roller', platform: 'meta', headline: 'Refill-free pet hair roller', body: 'Better for the planet and your couch.', cta: 'Shop now', format: 'image', startDaysAgo: 30, countries: ['IE', 'BE'], language: 'en', reach: [60000, 70000], bg: '#F2EEE8' },
    ],
    offers: [
      { id: 'PH-4001', title: 'Pet Hair Remover Roller Reusable Self Cleaning Lint Roller Dog Cat Fur Sofa', supplier: 'PetNest Official', price: 298, shipping: 175, delivery: [8, 13], rating: 4.8, reviews: 8900, orders: 76000, supplierRating: 97.1, moq: 1, variants: [{ name: 'Color', options: ['Purple', 'Grey'] }], inventory: 20000, returns: '15-day return' },
      { id: 'PH-4002', title: 'Lint Roller Pet Hair Reusable', supplier: 'CleanCo', price: 210, shipping: 230, delivery: [14, 25], rating: 4.2, reviews: 2300, orders: 18000, supplierRating: 91.3, moq: 3, variants: [{ name: 'Color', options: ['Blue'] }], inventory: 8000, returns: null },
    ],
  },
];

export const SAMPLE_COUNTRIES = EU;
