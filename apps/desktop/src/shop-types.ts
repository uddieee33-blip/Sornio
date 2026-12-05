import type { ProductTax, ProductTaxInput } from './finance-types';

export type RetailCategory =
  | 'kirana_grocery'
  | 'pharmacy_chemist'
  | 'electronics_mobile'
  | 'apparel_footwear'
  | 'hardware_electrical'
  | 'stationery_books'
  | 'cosmetics_general'
  | 'general';

export type OnboardingStep =
  | 'shop_profile'
  | 'staff_setup'
  | 'workstation_printer'
  | 'backup_safety'
  | 'catalog_ready'
  | 'completed';

export type ShopProfile = {
  businessName: string;
  businessType: string;
  retailCategory: RetailCategory;
  ownerDisplayName: string;
  ownerPhone: string;
  ownerEmail: string;
  addressLine: string;
  city: string;
  stateName: string;
  stateCode: string;
  postalCode: string;
  gstRegistered: boolean;
  gstin: string;
  currencyCode: 'INR';
  timezone: 'Asia/Kolkata';
  defaultTaxBps: number;
  onboardingStep: OnboardingStep;
  onboardingCompleted: boolean;
  revision: number;
  updatedAt: string;
};

export type SaveShopProfile = {
  expectedRevision: number;
  businessName: string;
  retailCategory: RetailCategory;
  ownerPhone: string;
  ownerEmail: string;
  addressLine: string;
  city: string;
  stateName: string;
  postalCode: string;
  gstRegistered: boolean;
  gstin: string;
  defaultTaxBps: number;
  onboardingStep: OnboardingStep;
  onboardingCompleted: boolean;
};

export type ProductDetails = {
  productId: string;
  category: string;
  purchasePricePaise: number | null;
  updatedAt: string;
};

export type SaveProductDetails = {
  productId: string;
  category: string;
  purchasePricePaise: number | null;
};

export type ImportCatalogItem = {
  itemId: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  purchasePricePaise: number | null;
  unitPricePaise: number;
  openingStockMilli: number;
  /** Absent means inherit shop defaults; a present object is an explicit override. */
  tax?: ProductTaxInput;
};

export type ImportCatalogRequest = {
  operationId: string;
  items: ImportCatalogItem[];
};

export type ImportCatalogReceipt = {
  operationId: string;
  importedCount: number;
  createdAt: string;
  /** Persisted tax rows from this atomic import; absent/empty for tax-free imports. */
  tax?: ProductTax[];
};

export type BackupReminderFrequency = 'daily' | 'shift_close' | 'weekly' | 'manual';

export type BackupConfig = {
  destinationDir: string;
  reminderFrequency: BackupReminderFrequency;
  lastBackupAt: string | null;
  lastBackupPath: string;
  lastBackupId: string;
  lastBackupSha256: string;
  revision: number;
  updatedAt: string;
};

export type SaveBackupConfig = {
  expectedRevision: number;
  destinationDir: string;
  reminderFrequency: BackupReminderFrequency;
};

export const RETAIL_CATEGORY_OPTIONS: ReadonlyArray<{
  value: RetailCategory;
  label: string;
  hint: string;
}> = [
  {
    value: 'kirana_grocery',
    label: 'Kirana, grocery & FMCG',
    hint: 'Loose staples (kg/litre), barcoded FMCG packs, customer udhar, fast counter cash + UPI.',
  },
  {
    value: 'pharmacy_chemist',
    label: 'Medical & chemist store',
    hint: 'Strip/bottle units, GST slabs, exact paise billing, and shift cash accountability.',
  },
  {
    value: 'electronics_mobile',
    label: 'Mobile, electronics & appliances',
    hint: 'High-value GST invoices, split cash/UPI/card tenders, and warranty/invoice lookup.',
  },
  {
    value: 'apparel_footwear',
    label: 'Apparel, boutique & footwear',
    hint: 'SKU/size barcodes, metre fabric or piece stock, returns/exchanges, and card/UPI tenders.',
  },
  {
    value: 'hardware_electrical',
    label: 'Hardware, paint & electricals',
    hint: 'Piece/metre/kg items, contractor credit accounts, and supplier goods receipts.',
  },
  {
    value: 'stationery_books',
    label: 'Stationery, books & toys',
    hint: 'High-SKU barcoded catalog, fast CSV import, and counter thermal receipts.',
  },
  {
    value: 'cosmetics_general',
    label: 'Cosmetics & general store',
    hint: 'Mixed barcoded and loose counter items with daily cash-drawer reconciliation.',
  },
  {
    value: 'general',
    label: 'Other Indian retail shop',
    hint: 'Standard INR / IST retail billing, inventory, customer credit, and daily cash close.',
  },
];

export const GST_TAX_SLAB_OPTIONS: ReadonlyArray<{ bps: number; label: string }> = [
  { bps: 0, label: '0% (Exempt / Unregistered)' },
  { bps: 500, label: '5% GST (500 bps)' },
  { bps: 1200, label: '12% GST (1200 bps)' },
  { bps: 1800, label: '18% GST (1800 bps)' },
  { bps: 2800, label: '28% GST (2800 bps)' },
];

export const INDIAN_STATE_NAMES: ReadonlyArray<string> = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];
