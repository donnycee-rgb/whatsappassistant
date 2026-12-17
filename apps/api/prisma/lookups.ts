import type { PrismaClient } from '@prisma/client';

/**
 * Reference data for the lookup tables. These are Kenya-specific reference
 * lists (counties, industries/occupations, organisation types, report reasons
 * and status presets) that the platform ships with; they live in the database
 * and are only loaded by the seed script - never by production migrations.
 * The seed script refuses to run when NODE_ENV=production.
 */

export const COUNTIES: { code: number; name: string }[] = [
  { code: 1, name: 'Mombasa' },
  { code: 2, name: 'Kwale' },
  { code: 3, name: 'Kilifi' },
  { code: 4, name: 'Tana River' },
  { code: 5, name: 'Lamu' },
  { code: 6, name: 'Taita Taveta' },
  { code: 7, name: 'Garissa' },
  { code: 8, name: 'Wajir' },
  { code: 9, name: 'Mandera' },
  { code: 10, name: 'Marsabit' },
  { code: 11, name: 'Isiolo' },
  { code: 12, name: 'Meru' },
  { code: 13, name: 'Tharaka-Nithi' },
  { code: 14, name: 'Embu' },
  { code: 15, name: 'Kitui' },
  { code: 16, name: 'Machakos' },
  { code: 17, name: 'Makueni' },
  { code: 18, name: 'Nyandarua' },
  { code: 19, name: 'Nyeri' },
  { code: 20, name: 'Kirinyaga' },
  { code: 21, name: "Murang'a" },
  { code: 22, name: 'Kiambu' },
  { code: 23, name: 'Turkana' },
  { code: 24, name: 'West Pokot' },
  { code: 25, name: 'Samburu' },
  { code: 26, name: 'Trans Nzoia' },
  { code: 27, name: 'Uasin Gishu' },
  { code: 28, name: 'Elgeyo-Marakwet' },
  { code: 29, name: 'Nandi' },
  { code: 30, name: 'Baringo' },
  { code: 31, name: 'Laikipia' },
  { code: 32, name: 'Nakuru' },
  { code: 33, name: 'Narok' },
  { code: 34, name: 'Kajiado' },
  { code: 35, name: 'Kericho' },
  { code: 36, name: 'Bomet' },
  { code: 37, name: 'Kakamega' },
  { code: 38, name: 'Vihiga' },
  { code: 39, name: 'Bungoma' },
  { code: 40, name: 'Busia' },
  { code: 41, name: 'Siaya' },
  { code: 42, name: 'Kisumu' },
  { code: 43, name: 'Homa Bay' },
  { code: 44, name: 'Migori' },
  { code: 45, name: 'Kisii' },
  { code: 46, name: 'Nyamira' },
  { code: 47, name: 'Nairobi City' },
];

export const INDUSTRIES: { code: string; name: string; occupations: string[] }[] = [
  {
    code: 'agriculture',
    name: 'Agriculture and fishing',
    occupations: ['Farmer', 'Agronomist', 'Livestock keeper', 'Fisher', 'Agri-input dealer'],
  },
  {
    code: 'construction',
    name: 'Construction and built environment',
    occupations: ['Mason', 'Electrician', 'Plumber', 'Welder', 'Carpenter', 'Architect', 'Quantity surveyor', 'Civil engineer'],
  },
  {
    code: 'creative_media',
    name: 'Creative arts and media',
    occupations: ['Photographer', 'Graphic designer', 'Video editor', 'Journalist', 'Musician', 'Content writer'],
  },
  {
    code: 'education',
    name: 'Education and training',
    occupations: ['Teacher', 'Tutor', 'Lecturer', 'Early childhood educator', 'Driving instructor'],
  },
  {
    code: 'energy',
    name: 'Energy and utilities',
    occupations: ['Solar installer', 'Electrical technician', 'Renewable energy engineer', 'Gas technician'],
  },
  {
    code: 'finance',
    name: 'Finance and insurance',
    occupations: ['Accountant', 'Bookkeeper', 'Financial advisor', 'Insurance agent', 'Mobile money agent'],
  },
  {
    code: 'food_service',
    name: 'Food and beverage service',
    occupations: ['Chef', 'Baker', 'Caterer', 'Butcher', 'Barista'],
  },
  {
    code: 'healthcare',
    name: 'Health and social work',
    occupations: ['Nurse', 'Clinical officer', 'Pharmacist', 'Doctor', 'Laboratory technologist', 'Community health worker', 'Counsellor'],
  },
  {
    code: 'hospitality_tourism',
    name: 'Hospitality and tourism',
    occupations: ['Tour guide', 'Hotel manager', 'Event planner', 'Travel agent', 'Housekeeper', 'Safari cook'],
  },
  {
    code: 'ict',
    name: 'Information and communication technology',
    occupations: ['Software developer', 'IT support technician', 'Data analyst', 'Network administrator', 'Cybersecurity analyst'],
  },
  {
    code: 'legal',
    name: 'Legal services',
    occupations: ['Advocate', 'Paralegal', 'Legal clerk'],
  },
  {
    code: 'logistics_transport',
    name: 'Transport and logistics',
    occupations: ['Driver', 'Boda boda rider', 'Logistics coordinator', 'Clearing agent', 'Warehouse operator', 'Taxi operator'],
  },
  {
    code: 'manufacturing',
    name: 'Manufacturing and processing',
    occupations: ['Tailor', 'Machine operator', 'Quality controller', 'Upholsterer', 'Furniture maker'],
  },
  {
    code: 'personal_services',
    name: 'Personal care and services',
    occupations: ['Barber', 'Hairdresser', 'Beautician', 'Cleaner', 'Laundry operator', 'Masseuse'],
  },
  {
    code: 'public_service',
    name: 'Public administration and community',
    occupations: ['Civil servant', 'Social worker', 'Community mobiliser'],
  },
  {
    code: 'real_estate',
    name: 'Real estate and property',
    occupations: ['Property manager', 'Estate agent', 'Land surveyor', 'Valuer'],
  },
  {
    code: 'retail',
    name: 'Retail and wholesale trade',
    occupations: ['Shopkeeper', 'Market vendor', 'Cashier', 'Salesperson', 'Supermarket attendant', 'Hardware dealer'],
  },
  {
    code: 'trades',
    name: 'Repair and technical trades',
    occupations: ['Motor vehicle mechanic', 'Fundi', 'Painter', 'Appliance repair technician', 'Phone repair technician', 'Refrigeration technician'],
  },
  {
    code: 'other',
    name: 'Other',
    occupations: ['Freelancer', 'Consultant', 'Student', 'Retired', 'Homemaker'],
  },
];

export const ORGANISATION_TYPES: string[] = [
  'Sole proprietor',
  'Partnership',
  'Limited company',
  'Cooperative',
  'Non-profit or NGO',
  'Faith-based organisation',
  'Community-based organisation',
  'Government agency',
  'Informal group or chama',
  'Educational institution',
];

export const REPORT_REASONS: { code: string; name: string }[] = [
  { code: 'impersonation', name: 'Impersonation or fake identity' },
  { code: 'fraud_scam', name: 'Fraud or scam' },
  { code: 'harassment', name: 'Harassment or threats' },
  { code: 'explicit_content', name: 'Explicit or unsafe content' },
  { code: 'hate_speech', name: 'Hate speech or discrimination' },
  { code: 'wrong_information', name: 'Misleading information' },
  { code: 'stolen_photo', name: 'Stolen photo or work' },
  { code: 'spam', name: 'Spam or duplicate profile' },
  { code: 'other', name: 'Something else' },
];

export const STATUS_PRESETS: { code: string; name: string }[] = [
  { code: 'available', name: 'Available today' },
  { code: 'open_to_work', name: 'Open to work' },
  { code: 'taking_orders', name: 'Taking orders' },
  { code: 'at_shop', name: 'At the shop or workshop' },
  { code: 'on_site', name: 'On site' },
  { code: 'by_appointment', name: 'By appointment only' },
  { code: 'away', name: 'Away until later' },
  { code: 'closed', name: 'Closed for today' },
];

/** Idempotently loads every lookup table. Uses natural keys only. */
export async function seedLookups(prisma: PrismaClient): Promise<void> {
  for (const county of COUNTIES) {
    await prisma.county.upsert({
      where: { code: county.code },
      create: county,
      update: { name: county.name },
    });
  }
  for (const industry of INDUSTRIES) {
    const saved = await prisma.industry.upsert({
      where: { code: industry.code },
      create: { code: industry.code, name: industry.name },
      update: { name: industry.name },
    });
    for (const occupationName of industry.occupations) {
      await prisma.occupation.upsert({
        where: { name: occupationName },
        create: { name: occupationName, industryId: saved.id },
        update: { industryId: saved.id },
      });
    }
  }
  for (const name of ORGANISATION_TYPES) {
    await prisma.organisationType.upsert({ where: { name }, create: { name }, update: {} });
  }
  for (const reason of REPORT_REASONS) {
    await prisma.reportReason.upsert({
      where: { code: reason.code },
      create: reason,
      update: { name: reason.name },
    });
  }
  for (const preset of STATUS_PRESETS) {
    await prisma.statusPreset.upsert({
      where: { code: preset.code },
      create: preset,
      update: { name: preset.name },
    });
  }
}
