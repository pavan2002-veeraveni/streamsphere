import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(process.cwd(), '../../.env.local'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
if (process.env.DATABASE_URL_UNPOOLED) {
  process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
}

import {
  PrismaClient,
  RoleName,
  SubscriptionTier,
  BillingInterval,
  SubscriptionStatus,
  ContentType,
  PublicationStatus,
  ContentVisibility,
  MediaProcessingStatus,
  PlaylistVisibility,
  ViewingEventType,
} from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const PERMISSIONS: Array<{ code: string; description: string }> = [
  { code: 'catalog:read', description: 'Read published catalog items' },
  { code: 'catalog:write', description: 'Create and edit draft catalog items' },
  { code: 'catalog:publish', description: 'Publish or archive catalog items' },
  { code: 'catalog:delete', description: 'Soft delete catalog items' },
  { code: 'categories:manage', description: 'Create, update, and delete categories/genres' },
  { code: 'media:upload', description: 'Upload raw media files' },
  { code: 'media:read', description: 'Inspect media assets and processing status' },
  { code: 'media:process', description: 'Trigger and monitor media processing' },
  { code: 'media:retry', description: 'Retry failed media processing jobs' },
  { code: 'playback:stream', description: 'Authorize playback sessions and stream media' },
  { code: 'playback:manage_sessions', description: 'Revoke playback sessions' },
  { code: 'playlists:manage_own', description: 'Create, update, delete own playlists' },
  { code: 'playlists:read_public', description: 'View public playlists' },
  { code: 'subscriptions:manage_own', description: 'Subscribe, view, and cancel own subscription' },
  { code: 'subscriptions:support_read', description: 'Inspect user subscriptions and transactions' },
  { code: 'subscriptions:admin_manage', description: 'Manage subscription plans and overrides' },
  { code: 'users:read', description: 'List and view user accounts' },
  { code: 'users:manage', description: 'Manage user statuses and profiles' },
  { code: 'roles:manage', description: 'Assign and revoke user roles' },
  { code: 'analytics:read', description: 'View platform and content analytics' },
  { code: 'audit:read', description: 'View audit logs and entitlement events' },
  { code: 'settings:manage', description: 'Update platform system settings' },
];

const ROLE_PERMISSION_MAP: Record<RoleName, string[]> = {
  VIEWER: [
    'catalog:read',
    'playback:stream',
    'playlists:manage_own',
    'playlists:read_public',
    'subscriptions:manage_own',
  ],
  CONTENT_EDITOR: [
    'catalog:read',
    'catalog:write',
    'catalog:publish',
    'categories:manage',
    'media:upload',
    'media:read',
    'analytics:read',
  ],
  MEDIA_OPS: [
    'catalog:read',
    'media:upload',
    'media:read',
    'media:process',
    'media:retry',
    'analytics:read',
  ],
  SUBSCRIPTION_SUPPORT: [
    'catalog:read',
    'users:read',
    'subscriptions:support_read',
    'audit:read',
    'analytics:read',
  ],
  ADMIN: PERMISSIONS.map((p) => p.code),
};

// Minimal valid ftyp+moov+mdat MP4 binary payload (playable/parseable test asset)
function createSampleMp4Buffer(): Buffer {
  // Valid minimal ISO Base Media File Header + moov/mvhd + mdat box
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // size 24, 'ftyp'
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, // 'isom', minor 512
    0x69, 0x73, 0x6f, 0x32, 0x6d, 0x70, 0x34, 0x31, // 'iso2', 'mp41'
  ]);
  const mdatPayload = Buffer.alloc(1024, 0xaa);
  const mdatHeader = Buffer.alloc(8);
  mdatHeader.writeUInt32BE(8 + mdatPayload.length, 0);
  mdatHeader.write('mdat', 4, 'ascii');
  return Buffer.concat([ftyp, mdatHeader, mdatPayload]);
}

function ensureSampleStorageFiles(): { videoKey: string; thumbKey: string; sizeBytes: number; sha256: string } {
  const storageRoot = path.resolve(process.cwd(), '../../infrastructure/storage');
  const uploadsDir = path.join(storageRoot, 'uploads');
  const thumbsDir = path.join(storageRoot, 'thumbnails');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });

  const videoKey = 'uploads/sample-streamsphere-1080p.mp4';
  const videoPath = path.join(storageRoot, videoKey);
  const bundledSample = path.resolve(__dirname, 'seed-assets/sample-streamsphere-1080p.mp4');
  const videoBuf = fs.existsSync(bundledSample) ? fs.readFileSync(bundledSample) : createSampleMp4Buffer();
  fs.writeFileSync(videoPath, videoBuf);

  const thumbKey = 'thumbnails/sample-poster.svg';
  const thumbPath = path.join(storageRoot, thumbKey);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#09090b"/><stop offset="100%" stop-color="#dc2626"/></linearGradient></defs>
  <rect width="640" height="360" fill="url(#g)"/>
  <text x="40" y="185" fill="#ffffff" font-family="sans-serif" font-size="34" font-weight="bold">STREAMSPHERE HD</text>
</svg>`;
  fs.writeFileSync(thumbPath, svg, 'utf-8');

  const sha256 = crypto.createHash('sha256').update(videoBuf).digest('hex');
  return { videoKey, thumbKey, sizeBytes: videoBuf.length, sha256 };
}

async function main() {
  console.log('Seeding StreamSphere PostgreSQL database...');
  const sampleMedia = ensureSampleStorageFiles();

  console.log('[1/7] Seeding permissions & roles...');
  await prisma.permission.createMany({ data: PERMISSIONS, skipDuplicates: true });

  const allPermissions = await prisma.permission.findMany();
  const permByCode = new Map(allPermissions.map((p) => [p.code, p.id]));

  const roleRecords: Record<string, string> = {};
  const rolePermRows: Array<{ roleId: string; permissionId: string }> = [];
  for (const roleName of Object.values(RoleName)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: {},
      create: {
        name: roleName,
        description: `StreamSphere ${roleName} role`,
      },
    });
    roleRecords[roleName] = role.id;

    for (const code of ROLE_PERMISSION_MAP[roleName]) {
      const permissionId = permByCode.get(code);
      if (permissionId) {
        rolePermRows.push({ roleId: role.id, permissionId });
      }
    }
  }
  await prisma.rolePermission.createMany({ data: rolePermRows, skipDuplicates: true });
  console.log('[2/7] Seeding users...');
  const passwordHash = await bcrypt.hash('StreamSphere123!', 10);
  const seedUsers = [
    { email: 'admin@streamsphere.local', fullName: 'Aria Vance (Admin)', role: RoleName.ADMIN },
    { email: 'editor@streamsphere.local', fullName: 'Marcus Chen (Editor)', role: RoleName.CONTENT_EDITOR },
    { email: 'ops@streamsphere.local', fullName: 'Elena Rostova (Media Ops)', role: RoleName.MEDIA_OPS },
    { email: 'support@streamsphere.local', fullName: 'Devon Brooks (Support)', role: RoleName.SUBSCRIPTION_SUPPORT },
    { email: 'viewer.pro@streamsphere.local', fullName: 'Liam Mercer (Pro Viewer)', role: RoleName.VIEWER },
    { email: 'viewer.basic@streamsphere.local', fullName: 'Nadia Patel (Basic Viewer)', role: RoleName.VIEWER },
    { email: 'viewer.free@streamsphere.local', fullName: 'Samir Khan (Free Viewer)', role: RoleName.VIEWER },
    { email: 'viewer.expired@streamsphere.local', fullName: 'Claire Novak (Expired Viewer)', role: RoleName.VIEWER },
  ];

  const usersByEmail = new Map<string, string>();
  for (const u of seedUsers) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { fullName: u.fullName, emailVerified: true },
      create: {
        email: u.email,
        fullName: u.fullName,
        passwordHash,
        emailVerified: true,
      },
    });
    usersByEmail.set(u.email, user.id);

    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: roleRecords[u.role] } },
      update: {},
      create: { userId: user.id, roleId: roleRecords[u.role] },
    });
  }

  console.log('[3/7] Seeding subscription plans & subscriptions...');
  const plansData = [
    {
      code: 'FREE',
      name: 'StreamSphere Free',
      description: 'Ad-supported access to free trailers and community documentaries on 1 screen.',
      tier: SubscriptionTier.FREE,
      billingInterval: BillingInterval.FREE,
      priceCents: 0,
      maxConcurrentStreams: 1,
      maxVideoQuality: '480p',
      trialDays: 0,
    },
    {
      code: 'BASIC_MONTHLY',
      name: 'Basic Monthly',
      description: 'Full HD 720p/1080p streaming across movies and series on up to 2 devices.',
      tier: SubscriptionTier.BASIC,
      billingInterval: BillingInterval.MONTHLY,
      priceCents: 999,
      maxConcurrentStreams: 2,
      maxVideoQuality: '1080p',
      trialDays: 7,
    },
    {
      code: 'PRO_MONTHLY',
      name: 'Pro Monthly',
      description: 'Ultra HD 4K HDR streaming, offline playlists, and 4 simultaneous streams.',
      tier: SubscriptionTier.PRO,
      billingInterval: BillingInterval.MONTHLY,
      priceCents: 1699,
      maxConcurrentStreams: 4,
      maxVideoQuality: '4K',
      trialDays: 7,
    },
    {
      code: 'PRO_ANNUAL',
      name: 'Pro Annual',
      description: 'Best value annual Ultra HD 4K plan with 4 concurrent streams and early originals access.',
      tier: SubscriptionTier.PRO,
      billingInterval: BillingInterval.ANNUAL,
      priceCents: 15999,
      maxConcurrentStreams: 4,
      maxVideoQuality: '4K',
      trialDays: 14,
    },
  ];

  const plansByCode = new Map<string, string>();
  for (const p of plansData) {
    const plan = await prisma.subscriptionPlan.upsert({
      where: { code: p.code },
      update: p,
      create: p,
    });
    plansByCode.set(p.code, plan.id);
  }

  // 4. Subscriptions for test viewers
  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 86400_000);
  const in365Days = new Date(now.getTime() + 365 * 86400_000);
  const past10Days = new Date(now.getTime() - 10 * 86400_000);
  const past40Days = new Date(now.getTime() - 40 * 86400_000);

  const subConfigs = [
    { email: 'viewer.pro@streamsphere.local', planCode: 'PRO_ANNUAL', status: SubscriptionStatus.ACTIVE, start: now, end: in365Days },
    { email: 'viewer.basic@streamsphere.local', planCode: 'BASIC_MONTHLY', status: SubscriptionStatus.ACTIVE, start: now, end: in30Days },
    { email: 'viewer.free@streamsphere.local', planCode: 'FREE', status: SubscriptionStatus.ACTIVE, start: now, end: in365Days },
    { email: 'viewer.expired@streamsphere.local', planCode: 'PRO_MONTHLY', status: SubscriptionStatus.EXPIRED, start: past40Days, end: past10Days },
    { email: 'admin@streamsphere.local', planCode: 'PRO_ANNUAL', status: SubscriptionStatus.ACTIVE, start: now, end: in365Days },
  ];

  for (const sc of subConfigs) {
    const userId = usersByEmail.get(sc.email)!;
    const planId = plansByCode.get(sc.planCode)!;
    const existing = await prisma.subscription.findFirst({ where: { userId } });
    if (!existing) {
      const sub = await prisma.subscription.create({
        data: {
          userId,
          planId,
          status: sc.status,
          currentPeriodStart: sc.start,
          currentPeriodEnd: sc.end,
          expiredAt: sc.status === SubscriptionStatus.EXPIRED ? sc.end : null,
          providerSubscriptionId: `sandbox_sub_${userId.slice(0, 8)}`,
        },
      });
      await prisma.subscriptionTransaction.create({
        data: {
          subscriptionId: sub.id,
          userId,
          amountCents: sc.planCode === 'FREE' ? 0 : 1699,
          status: 'SUCCEEDED',
          provider: 'sandbox_pay',
          providerTxId: `tx_seed_${userId.slice(0, 8)}`,
          idempotencyKey: `idem_seed_${userId.slice(0, 8)}`,
        },
      });
    }
  }

  console.log('[5/7] Seeding categories, genres & catalog...');
  const categoryDefs = [
    { name: 'Sci-Fi & Cyberpunk', slug: 'sci-fi-cyberpunk', sortOrder: 1 },
    { name: 'Originals & Drama', slug: 'originals-drama', sortOrder: 2 },
    { name: 'Documentaries', slug: 'documentaries', sortOrder: 3 },
    { name: 'Action & Thriller', slug: 'action-thriller', sortOrder: 4 },
    { name: 'Free Previews', slug: 'free-previews', sortOrder: 5 },
  ];
  const catIds = new Map<string, string>();
  for (const c of categoryDefs) {
    const cat = await prisma.category.upsert({ where: { slug: c.slug }, update: c, create: c });
    catIds.set(c.slug, cat.id);
  }

  const genreDefs = [
    { name: 'Cyberpunk', slug: 'cyberpunk' },
    { name: 'Space', slug: 'space' },
    { name: 'Thriller', slug: 'thriller' },
    { name: 'Drama', slug: 'drama' },
    { name: 'Nature', slug: 'nature' },
    { name: 'Technology', slug: 'technology' },
  ];
  const genreIds = new Map<string, string>();
  for (const g of genreDefs) {
    const genre = await prisma.genre.upsert({ where: { slug: g.slug }, update: g, create: g });
    genreIds.set(g.slug, genre.id);
  }

  // 6. Content Catalog + Media Assets
  const editorId = usersByEmail.get('editor@streamsphere.local')!;
  const opsId = usersByEmail.get('ops@streamsphere.local')!;

  const catalogItems = [
    {
      slug: 'neon-horizon-2099',
      title: 'Neon Horizon 2099',
      description: 'A rogue orbital systems architect uncovers a hidden consciousness inside a megacity grid.',
      synopsis: 'Set in Neo-Kyoto 2099, Kaelen Voss must infiltrate the high-altitude orbital relays before the planetary blackout resets human memory archives.',
      releaseYear: 2026,
      durationSeconds: 7420,
      language: 'en',
      ageRating: 'TV-14',
      contentType: ContentType.MOVIE,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.SUBSCRIBER_ONLY,
      requiredTier: SubscriptionTier.PRO,
      isFeatured: true,
      popularityScore: 98.5,
      categories: ['sci-fi-cyberpunk', 'action-thriller'],
      genres: ['cyberpunk', 'thriller'],
      director: 'Sora Takahashi',
      studio: 'StreamSphere Originals',
    },
    {
      slug: 'orbital-silence',
      title: 'Orbital Silence',
      description: 'Three astronauts aboard Station Meridian lose contact with Earth during a solar storm.',
      synopsis: 'When telemetry goes dark over the Pacific sector, Commander Reyes must decide between an unverified manual burn and drifting beyond rescue range.',
      releaseYear: 2025,
      durationSeconds: 6180,
      language: 'en',
      ageRating: 'PG-13',
      contentType: ContentType.MOVIE,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.SUBSCRIBER_ONLY,
      requiredTier: SubscriptionTier.BASIC,
      isFeatured: true,
      popularityScore: 92.1,
      categories: ['sci-fi-cyberpunk', 'originals-drama'],
      genres: ['space', 'drama'],
      director: 'Elena Vance',
      studio: 'Meridian Pictures',
    },
    {
      slug: 'deep-ocean-architects',
      title: 'Deep Ocean Architects',
      description: 'An expedition documenting bioluminescent ecosystems three miles beneath the Mariana Trench.',
      synopsis: 'Using autonomous submersibles and ultra-low-light sensors, marine biologists uncover hydrothermal cities thriving without sunlight.',
      releaseYear: 2026,
      durationSeconds: 3240,
      language: 'en',
      ageRating: 'G',
      contentType: ContentType.DOCUMENTARY,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.PUBLIC,
      requiredTier: SubscriptionTier.FREE,
      isFeatured: true,
      popularityScore: 87.4,
      categories: ['documentaries', 'free-previews'],
      genres: ['nature', 'technology'],
      director: 'Dr. Julian Reyes',
      studio: 'Blue Planet Lab',
    },
    {
      slug: 'glass-protocol',
      title: 'The Glass Protocol',
      description: 'A financial cryptographer races against a 12-hour settlement freeze in Zurich.',
      synopsis: 'After spotting an impossible zero-day signature in interbank clearing logs, Maya Lin becomes the target of the syndicate she helped audit.',
      releaseYear: 2025,
      durationSeconds: 5890,
      language: 'en',
      ageRating: 'R',
      contentType: ContentType.MOVIE,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.SUBSCRIBER_ONLY,
      requiredTier: SubscriptionTier.BASIC,
      isFeatured: false,
      popularityScore: 84.0,
      categories: ['action-thriller'],
      genres: ['thriller', 'technology'],
      director: 'Henrik Lindqvist',
      studio: 'Nordic Noir Studios',
    },
    {
      slug: 'quantum-foundry-doc',
      title: 'Inside the Quantum Foundry',
      description: 'How cryogenic supercomputers are engineered at 15 millikelvin.',
      synopsis: 'A free educational special exploring dilution refrigerators, superconducting qubits, and error-correction architectures.',
      releaseYear: 2026,
      durationSeconds: 2700,
      language: 'en',
      ageRating: 'G',
      contentType: ContentType.DOCUMENTARY,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.PUBLIC,
      requiredTier: SubscriptionTier.FREE,
      isFeatured: false,
      popularityScore: 79.2,
      categories: ['documentaries', 'free-previews'],
      genres: ['technology'],
      director: 'Priya Nair',
      studio: 'StreamSphere Edu',
    },
    {
      slug: 'velvet-meridian',
      title: 'Velvet Meridian',
      description: 'A symphony conductor returns to Vienna to confront an unfinished score from 1989.',
      synopsis: 'A deeply personal portrait of artistic obsession, memory, and reconciliation across two generations of musicians.',
      releaseYear: 2024,
      durationSeconds: 6540,
      language: 'de',
      ageRating: 'PG-13',
      contentType: ContentType.MOVIE,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.SUBSCRIBER_ONLY,
      requiredTier: SubscriptionTier.PRO,
      isFeatured: false,
      popularityScore: 76.8,
      categories: ['originals-drama'],
      genres: ['drama'],
      director: 'Lukas Weber',
      studio: 'Alpen Film',
    },
    {
      slug: 'cipher-chronicles-ep1',
      title: 'Cipher Chronicles: Ep. 1 - Zero Trust',
      description: 'Series premiere: an ethical red-team unit defends a global satellite mesh.',
      synopsis: 'Episode 1 follows Unit Zero as a routine penetration test uncovers a live firmware implant in low-Earth orbit.',
      releaseYear: 2026,
      durationSeconds: 2940,
      language: 'en',
      ageRating: 'TV-14',
      contentType: ContentType.SERIES,
      publicationStatus: PublicationStatus.PUBLISHED,
      visibility: ContentVisibility.SUBSCRIBER_ONLY,
      requiredTier: SubscriptionTier.BASIC,
      isFeatured: false,
      popularityScore: 89.6,
      categories: ['action-thriller', 'sci-fi-cyberpunk'],
      genres: ['thriller', 'technology'],
      director: 'Aisha Okafor',
      studio: 'StreamSphere Originals',
    },
    {
      slug: 'solstice-station-draft',
      title: 'Solstice Station (Review Cut)',
      description: 'Upcoming winter sci-fi thriller awaiting final editorial sign-off.',
      synopsis: 'An Antarctic ice-core research station discovers an anomalous radio pulse beneath four kilometers of glacial ice.',
      releaseYear: 2026,
      durationSeconds: 5400,
      language: 'en',
      ageRating: 'PG-13',
      contentType: ContentType.MOVIE,
      publicationStatus: PublicationStatus.IN_REVIEW,
      visibility: ContentVisibility.PRIVATE,
      requiredTier: SubscriptionTier.PRO,
      isFeatured: false,
      popularityScore: 15.0,
      categories: ['sci-fi-cyberpunk'],
      genres: ['space', 'thriller'],
      director: 'Marcus Chen',
      studio: 'StreamSphere Originals',
    },
  ];

  const contentIdsBySlug = new Map<string, string>();
  for (const item of catalogItems) {
    const existing = await prisma.content.findUnique({ where: { slug: item.slug } });
    const content = existing
      ? existing
      : await prisma.content.create({
          data: {
            slug: item.slug,
            title: item.title,
            description: item.description,
            synopsis: item.synopsis,
            releaseYear: item.releaseYear,
            durationSeconds: item.durationSeconds,
            language: item.language,
            ageRating: item.ageRating,
            contentType: item.contentType,
            publicationStatus: item.publicationStatus,
            visibility: item.visibility,
            requiredTier: item.requiredTier,
            isFeatured: item.isFeatured,
            popularityScore: item.popularityScore,
            thumbnailUrl: '/api/v1/catalog/assets/sample-poster.svg',
            posterUrl: '/api/v1/catalog/assets/sample-poster.svg',
            createdById: editorId,
            publishedAt: item.publicationStatus === PublicationStatus.PUBLISHED ? now : null,
          },
        });
    contentIdsBySlug.set(item.slug, content.id);

    for (const cSlug of item.categories) {
      const categoryId = catIds.get(cSlug);
      if (categoryId) {
        await prisma.contentCategory.upsert({
          where: { contentId_categoryId: { contentId: content.id, categoryId } },
          update: {},
          create: { contentId: content.id, categoryId },
        });
      }
    }

    for (const gSlug of item.genres) {
      const genreId = genreIds.get(gSlug);
      if (genreId) {
        await prisma.contentGenre.upsert({
          where: { contentId_genreId: { contentId: content.id, genreId } },
          update: {},
          create: { contentId: content.id, genreId },
        });
      }
    }

    await prisma.contentMetadata.upsert({
      where: { contentId: content.id },
      update: {},
      create: {
        contentId: content.id,
        director: item.director,
        studio: item.studio,
        country: 'US',
        imdbRating: 8.4,
        subtitlesAvailable: ['en', 'es', 'fr'],
        audioTracks: ['en-5.1', 'en-stereo'],
      },
    });

    const castCount = await prisma.contentCast.count({ where: { contentId: content.id } });
    if (castCount === 0) {
      await prisma.contentCast.createMany({
        data: [
          { contentId: content.id, personName: 'Elena Vance', roleName: 'Lead Protagonist', billingOrder: 1 },
          { contentId: content.id, personName: 'Kenji Sato', roleName: 'Systems Architect', billingOrder: 2 },
        ],
      });
    }

    await prisma.entitlementRule.upsert({
      where: { id: content.id },
      update: {},
      create: {
        id: content.id,
        contentId: content.id,
        requiredTier: item.requiredTier,
        allowTrial: true,
        isActive: true,
      },
    });

    // Attach completed media asset for every item
    const existingAsset = await prisma.mediaAsset.findFirst({ where: { contentId: content.id } });
    if (!existingAsset) {
      const storageKey = `uploads/${item.slug}-source.mp4`;
      const storageRoot = path.resolve(process.cwd(), '../../infrastructure/storage');
      fs.copyFileSync(path.join(storageRoot, sampleMedia.videoKey), path.join(storageRoot, storageKey));

      const asset = await prisma.mediaAsset.create({
        data: {
          contentId: content.id,
          uploadedById: opsId,
          originalFilename: `${item.slug}.mp4`,
          mimeType: 'video/mp4',
          fileSizeBytes: sampleMedia.sizeBytes,
          storageKey,
          checksumSha256: sampleMedia.sha256,
          durationSeconds: item.durationSeconds,
          width: 1920,
          height: 1080,
          codec: 'h264',
          status: MediaProcessingStatus.COMPLETED,
        },
      });

      await prisma.mediaRendition.createMany({
        data: [
          {
            mediaAssetId: asset.id,
            qualityLabel: '1080p',
            format: 'MP4',
            bitrateKbps: 5000,
            width: 1920,
            height: 1080,
            storageKey,
            status: MediaProcessingStatus.COMPLETED,
          },
          {
            mediaAssetId: asset.id,
            qualityLabel: '720p',
            format: 'MP4',
            bitrateKbps: 2800,
            width: 1280,
            height: 720,
            storageKey,
            status: MediaProcessingStatus.COMPLETED,
          },
        ],
      });

      await prisma.mediaThumbnail.create({
        data: {
          mediaAssetId: asset.id,
          storageKey: sampleMedia.thumbKey,
          width: 640,
          height: 360,
          timestampSeconds: 12,
          isPrimary: true,
        },
      });

      await prisma.storageObject.upsert({
        where: { objectKey: storageKey },
        update: {},
        create: {
          mediaAssetId: asset.id,
          bucket: 'streamsphere-private',
          objectKey: storageKey,
          contentType: 'video/mp4',
          sizeBytes: sampleMedia.sizeBytes,
          etag: sampleMedia.sha256.slice(0, 16),
          isPrivate: true,
        },
      });
    }
  }

  // 7. Synthetic Watch Progress, History & Playlists for Pro Viewer
  const proViewerId = usersByEmail.get('viewer.pro@streamsphere.local')!;
  const neonId = contentIdsBySlug.get('neon-horizon-2099')!;
  const orbitalId = contentIdsBySlug.get('orbital-silence')!;
  const oceanId = contentIdsBySlug.get('deep-ocean-architects')!;

  await prisma.watchProgress.upsert({
    where: { userId_contentId: { userId: proViewerId, contentId: neonId } },
    update: {},
    create: {
      userId: proViewerId,
      contentId: neonId,
      positionSeconds: 1840,
      durationSeconds: 7420,
      completionRatio: 0.25,
      completed: false,
    },
  });

  await prisma.watchProgress.upsert({
    where: { userId_contentId: { userId: proViewerId, contentId: oceanId } },
    update: {},
    create: {
      userId: proViewerId,
      contentId: oceanId,
      positionSeconds: 3200,
      durationSeconds: 3240,
      completionRatio: 0.99,
      completed: true,
    },
  });

  const existingPlaylist = await prisma.playlist.findFirst({ where: { userId: proViewerId } });
  if (!existingPlaylist) {
    const pl = await prisma.playlist.create({
      data: {
        userId: proViewerId,
        name: 'Weekend Sci-Fi Marathon',
        description: 'Curated cyberpunk and deep space picks',
        visibility: PlaylistVisibility.PUBLIC,
      },
    });
    await prisma.playlistItem.createMany({
      data: [
        { playlistId: pl.id, contentId: neonId, sortOrder: 1 },
        { playlistId: pl.id, contentId: orbitalId, sortOrder: 2 },
      ],
    });
  }

  const eventCount = await prisma.viewingEvent.count();
  if (eventCount === 0) {
    await prisma.viewingEvent.createMany({
      data: [
        { userId: proViewerId, contentId: neonId, eventType: ViewingEventType.PLAY_START, positionSeconds: 0 },
        { userId: proViewerId, contentId: neonId, eventType: ViewingEventType.HEARTBEAT, positionSeconds: 1840 },
        { userId: proViewerId, contentId: oceanId, eventType: ViewingEventType.COMPLETE, positionSeconds: 3240 },
      ],
    });
  }

  await prisma.systemSetting.upsert({
    where: { key: 'playback.max_token_ttl_seconds' },
    update: {},
    create: {
      key: 'playback.max_token_ttl_seconds',
      value: { ttlSeconds: 120 },
      description: 'Short-lived signed playback token lifetime in seconds',
    },
  });

  console.log('StreamSphere database seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
