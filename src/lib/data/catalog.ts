/**
 * Static catalogue definition for the synthetic retailer. Everything numeric
 * here is a "ground-truth" parameter the generator uses; the dashboard then
 * re-estimates them from the generated transactions (e.g. elasticity).
 */

export interface SubcategoryDef {
  name: string;
  priceRange: [number, number];
  /** Yearly seasonal amplitude (0..1) and peak day-of-year. */
  season: [number, number];
  products: string[];
}

export interface CategoryDef {
  name: string;
  short: string;
  share: number;
  margin: number;
  /** True own-price elasticity used to generate demand. */
  elasticity: number;
  /** Unit-cost inflation per year (fraction). */
  costInflation: number;
  leadTimeDays: number;
  /** Basket quantity extra (Poisson mean on top of 1). */
  qtyExtra: number;
  subcategories: SubcategoryDef[];
}

export const REGIONS = ['North America', 'Europe', 'Asia Pacific', 'Latin America'] as const;
export const REGION_SHORT = ['NA', 'EU', 'APAC', 'LATAM'] as const;
export const REGION_WEIGHTS = [0.42, 0.3, 0.18, 0.1];
/** Annual growth by region. */
export const REGION_GROWTH = [0.14, 0.09, 0.38, 0.22];

export const CHANNELS = ['Online', 'Mobile App', 'Retail Stores', 'Marketplace'] as const;
export const CHANNEL_WEIGHTS = [0.36, 0.22, 0.3, 0.12];
export const CHANNEL_GROWTH = [0.1, 0.42, 0.02, 0.18];
/** Visit → order conversion by channel (stores = footfall conversion). */
export const CHANNEL_CONVERSION = [0.026, 0.034, 0.19, 0.058];
/** Daily marketing budget by channel (USD) at the start of the period. */
export const CHANNEL_MARKETING = [5200, 3100, 1600, 2300];

export const STORE_CITIES: string[][] = [
  ['New York Flagship', 'Chicago Loop', 'Austin Domain', 'Seattle Pike', 'Toronto Queen St'],
  ['London Soho', 'Berlin Mitte', 'Paris Marais', 'Amsterdam Centrum', 'Madrid Salamanca'],
  ['Sydney CBD', 'Singapore Orchard', 'Tokyo Shibuya', 'Melbourne Collins'],
  ['São Paulo Paulista', 'Mexico City Polanco', 'Bogotá Zona T'],
];

export const CATEGORIES: CategoryDef[] = [
  {
    name: 'Apparel',
    short: 'APP',
    share: 0.2,
    margin: 0.58,
    elasticity: -1.55,
    costInflation: 0.03,
    leadTimeDays: 30,
    qtyExtra: 0.35,
    subcategories: [
      { name: 'Tops', priceRange: [22, 75], season: [0.08, 160], products: ['Essential Crew Tee', 'Linen Camp Shirt', 'Merino Henley', 'Oxford Button-Down', 'Ribbed Tank', 'Heavyweight Pocket Tee', 'Silk Blend Blouse'] },
      { name: 'Bottoms', priceRange: [45, 120], season: [0.05, 250], products: ['Tapered Chino', 'Relaxed Selvedge Denim', 'Tech Jogger', 'Pleated Wide Trouser', 'Utility Cargo Pant', 'Linen Drawstring Short'] },
      { name: 'Outerwear', priceRange: [85, 260], season: [0.55, 340], products: ['Down Puffer Jacket', 'Waxed Field Coat', 'Wool Overcoat', 'Packable Rain Shell', 'Sherpa Fleece', 'Quilted Liner Vest'] },
    ],
  },
  {
    name: 'Footwear',
    short: 'FTW',
    share: 0.13,
    margin: 0.5,
    elasticity: -1.3,
    costInflation: 0.03,
    leadTimeDays: 35,
    qtyExtra: 0.05,
    subcategories: [
      { name: 'Sneakers', priceRange: [70, 180], season: [0.1, 240], products: ['Court Classic Low', 'Trail Runner GTX', 'Knit Everyday Trainer', 'Retro Suede Racer', 'Canvas High-Top', 'Cloudstep Walker'] },
      { name: 'Boots', priceRange: [120, 240], season: [0.5, 330], products: ['Chelsea Leather Boot', 'Lug-Sole Hiker', 'Shearling Winter Boot', 'Desert Chukka', 'Waterproof Duck Boot'] },
      { name: 'Sandals', priceRange: [30, 90], season: [0.65, 185], products: ['Cork Footbed Slide', 'Sport Strap Sandal', 'Woven Espadrille', 'Recovery Flip Flop', 'Leather Fisherman Sandal'] },
    ],
  },
  {
    name: 'Home & Kitchen',
    short: 'HOM',
    share: 0.14,
    margin: 0.46,
    elasticity: -1.15,
    costInflation: 0.035,
    leadTimeDays: 28,
    qtyExtra: 0.2,
    subcategories: [
      { name: 'Cookware', priceRange: [35, 260], season: [0.18, 335], products: ['Enameled Dutch Oven', 'Carbon Steel Skillet', 'Tri-Ply Saucepan Set', "Chef's Knife 8in", 'Ceramic Bakeware Trio', 'Cast Iron Griddle'] },
      { name: 'Decor', priceRange: [18, 140], season: [0.22, 320], products: ['Stoneware Vase', 'Linen Throw Pillow', 'Beeswax Candle Set', 'Walnut Wall Shelf', 'Woven Storage Basket', 'Brass Table Lamp'] },
      { name: 'Bedding', priceRange: [45, 220], season: [0.15, 20], products: ['Percale Sheet Set', 'Washed Linen Duvet', 'Down Alternative Pillow', 'Waffle Knit Blanket', 'Organic Cotton Towel Set', 'Silk Pillowcase'] },
    ],
  },
  {
    name: 'Beauty & Care',
    short: 'BTY',
    share: 0.12,
    margin: 0.66,
    elasticity: -0.85,
    costInflation: 0.02,
    leadTimeDays: 21,
    qtyExtra: 0.45,
    subcategories: [
      { name: 'Skincare', priceRange: [14, 68], season: [0.06, 350], products: ['Hydrating Serum', 'Daily Mineral SPF 50', 'Gentle Gel Cleanser', 'Retinol Night Cream', 'Vitamin C Brightener', 'Barrier Repair Balm', 'Clay Detox Mask'] },
      { name: 'Fragrance', priceRange: [38, 120], season: [0.35, 345], products: ['Cedar & Vetiver EDP', 'Neroli Bloom EDT', 'Amber Musk Parfum', 'Sea Salt Mist', 'Fig Leaf Cologne'] },
      { name: 'Haircare', priceRange: [12, 45], season: [0.05, 180], products: ['Repair Bond Shampoo', 'Weightless Conditioner', 'Scalp Scrub', 'Leave-In Mist', 'Argan Styling Oil', 'Sea Salt Texture Spray'] },
    ],
  },
  {
    name: 'Electronics',
    short: 'ELC',
    share: 0.15,
    margin: 0.38,
    elasticity: -1.85,
    costInflation: 0.05,
    leadTimeDays: 42,
    qtyExtra: 0.05,
    subcategories: [
      { name: 'Audio', priceRange: [45, 320], season: [0.3, 335], products: ['Pulse ANC Earbuds', 'Studio Over-Ear Headphones', 'Portable BT Speaker', 'Smart Home Speaker', 'Sport Open-Ear Buds', 'Vinyl Turntable Mini'] },
      { name: 'Wearables', priceRange: [60, 380], season: [0.32, 5], products: ['Fit Band 3', 'Smartwatch Active 44mm', 'Smart Ring Gen 2', 'Kids GPS Watch', 'Sleep Tracker Pad'] },
      { name: 'Accessories', priceRange: [15, 90], season: [0.18, 240], products: ['65W GaN Charger', 'MagSafe Power Bank', 'Braided USB-C Cable 2m', 'Laptop Sleeve 14in', 'Wireless Charging Pad', 'Travel Adapter Pro'] },
    ],
  },
  {
    name: 'Sports & Outdoors',
    short: 'SPT',
    share: 0.11,
    margin: 0.42,
    elasticity: -1.4,
    costInflation: 0.03,
    leadTimeDays: 35,
    qtyExtra: 0.15,
    subcategories: [
      { name: 'Fitness', priceRange: [20, 180], season: [0.35, 10], products: ['Adjustable Dumbbell Pair', 'Cork Yoga Mat', 'Resistance Band Kit', 'Smart Jump Rope', 'Foam Roller Pro', 'Kettlebell 12kg'] },
      { name: 'Camping', priceRange: [30, 340], season: [0.6, 175], products: ['2-Person Ultralight Tent', 'Down Sleeping Bag', 'Insulated Camp Mug', 'Trekking Pole Pair', 'LED Lantern', 'Hydration Pack 15L'] },
      { name: 'Cycling', priceRange: [25, 220], season: [0.45, 150], products: ['Commuter Helmet', 'Rechargeable Bike Light Set', 'Padded Cycling Short', 'Mini Floor Pump', 'Frame Bag'] },
    ],
  },
  {
    name: 'Toys & Games',
    short: 'TOY',
    share: 0.07,
    margin: 0.48,
    elasticity: -1.2,
    costInflation: 0.025,
    leadTimeDays: 45,
    qtyExtra: 0.3,
    subcategories: [
      { name: 'Toys', priceRange: [15, 95], season: [0.9, 350], products: ['Wooden Train Set', 'Magnetic Tile Kit 64pc', 'Plush Explorer Bear', 'RC Stunt Car', 'Kids Art Easel', 'STEM Robot Kit'] },
      { name: 'Board Games', priceRange: [20, 70], season: [0.8, 352], products: ['Settlers Strategy Game', 'Party Word Game', 'Co-op Mystery Box', 'Family Card Classic', 'Chess Set Walnut'] },
      { name: 'Puzzles', priceRange: [14, 45], season: [0.7, 10], products: ['1000pc Coastal Puzzle', '500pc Botanical Puzzle', '3D Wooden Puzzle', 'Kids Floor Puzzle', 'Brain Teaser Set'] },
    ],
  },
  {
    name: 'Grocery & Gourmet',
    short: 'GRC',
    share: 0.08,
    margin: 0.33,
    elasticity: -0.65,
    costInflation: 0.045,
    leadTimeDays: 14,
    qtyExtra: 0.9,
    subcategories: [
      { name: 'Coffee & Tea', priceRange: [9, 38], season: [0.15, 15], products: ['Single-Origin Beans 1kg', 'Cold Brew Concentrate', 'Matcha Ceremonial 30g', 'Earl Grey Loose Leaf', 'Decaf Swiss Water Roast', 'Chai Spice Blend'] },
      { name: 'Snacks', priceRange: [5, 18], season: [0.08, 200], products: ['Sea Salt Dark Chocolate', 'Roasted Almond Mix', 'Olive Oil Crackers', 'Dried Mango Slices', 'Protein Bar 12pk'] },
      { name: 'Pantry', priceRange: [7, 32], season: [0.12, 330], products: ['Extra Virgin Olive Oil', 'Aged Balsamic Vinegar', 'Wildflower Honey', 'Bronze-Cut Pasta 6pk', 'Chili Crisp Oil', 'Maldon-Style Sea Salt'] },
    ],
  },
];
